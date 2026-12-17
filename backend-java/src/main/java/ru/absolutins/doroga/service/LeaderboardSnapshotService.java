package ru.absolutins.doroga.service;

import java.time.Clock;
import java.time.Instant;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.absolutins.doroga.config.CacheConfig;
import ru.absolutins.doroga.dto.ApiDtos.LeaderboardEntryDto;
import ru.absolutins.doroga.dto.ApiDtos.LeaderboardResponseDto;
import ru.absolutins.doroga.model.GameRunEntity;
import ru.absolutins.doroga.model.LeaderboardSnapshotEntity;
import ru.absolutins.doroga.model.LeaderboardSnapshotEntryEntity;
import ru.absolutins.doroga.repository.GameRunRepository;
import ru.absolutins.doroga.repository.LeaderboardSnapshotRepository;
import ru.absolutins.doroga.util.EmailMasker;

@Service
public class LeaderboardSnapshotService {
    private static final Logger log = LoggerFactory.getLogger(LeaderboardSnapshotService.class);

    private final GameRunRepository runRepository;
    private final LeaderboardSnapshotRepository snapshotRepository;
    private final Clock clock;
    private final int limit;
    private final int delayDays;
    private final ZoneId zone;

    @Autowired
    public LeaderboardSnapshotService(
            GameRunRepository runRepository,
            LeaderboardSnapshotRepository snapshotRepository,
            @Value("${doroga.leaderboard.limit:50}") int limit,
            @Value("${doroga.leaderboard.delay-days:1}") int delayDays,
            @Value("${doroga.leaderboard.timezone:Europe/Moscow}") String timezone
    ) {
        this(runRepository, snapshotRepository, Clock.systemUTC(), limit, delayDays, ZoneId.of(timezone));
    }

    public LeaderboardSnapshotService(
            GameRunRepository runRepository,
            LeaderboardSnapshotRepository snapshotRepository,
            Clock clock,
            int limit,
            int delayDays,
            ZoneId zone
    ) {
        this.runRepository = runRepository;
        this.snapshotRepository = snapshotRepository;
        this.clock = clock;
        this.limit = limit;
        this.delayDays = delayDays;
        this.zone = zone;
    }

    /** Ежедневная публикация Топ-50 ровно в 12:00 МСК с отсрочкой 1 день. */
    @Scheduled(cron = "${doroga.leaderboard.cron:0 0 12 * * *}", zone = "${doroga.leaderboard.timezone:Europe/Moscow}")
    @Transactional
    @CacheEvict(value = CacheConfig.CACHE_LEADERBOARD, allEntries = true)
    public LeaderboardSnapshotEntity rebuildDailySnapshot() {
        Instant now = Instant.now(clock);
        ZonedDateTime todayNoon = ZonedDateTime.ofInstant(now, zone)
                .with(LocalTime.NOON);
        Instant cutoff = todayNoon.minusDays(delayDays).toInstant();
        return buildSnapshot(now, cutoff);
    }

    /** Ручной пересчёт из админки Orchid (с соблюдением или без отсрочки). */
    @Transactional
    @CacheEvict(value = CacheConfig.CACHE_LEADERBOARD, allEntries = true)
    public LeaderboardSnapshotEntity rebuildNow(boolean applyDelay) {
        Instant now = Instant.now(clock);
        Instant cutoff = applyDelay ? now.minusSeconds(delayDays * 86_400L) : now;
        return buildSnapshot(now, cutoff);
    }

    private LeaderboardSnapshotEntity buildSnapshot(Instant generatedAt, Instant cutoff) {
        List<GameRunEntity> candidates = runRepository.findEligibleForSnapshot(cutoff);
        // Склейка и дедупликация по игроку (email_normalized -> session_cookie): берём лучший заезд на игрока
        Map<String, GameRunEntity> bestByPlayer = new LinkedHashMap<>();
        for (GameRunEntity run : candidates) {
            String key = (run.getEmailNormalized() != null && !run.getEmailNormalized().isBlank())
                    ? "email:" + run.getEmailNormalized()
                    : "sid:" + run.getSessionCookie();
            bestByPlayer.putIfAbsent(key, run);
            if (bestByPlayer.size() >= limit) break;
        }

        LeaderboardSnapshotEntity snapshot = new LeaderboardSnapshotEntity();
        snapshot.setGeneratedAt(generatedAt);
        snapshot.setCutoffAt(cutoff);
        int rank = 1;
        for (Map.Entry<String, GameRunEntity> e : bestByPlayer.entrySet()) {
            GameRunEntity r = e.getValue();
            LeaderboardSnapshotEntryEntity row = new LeaderboardSnapshotEntryEntity();
            row.setSnapshot(snapshot);
            row.setRank(rank++);
            row.setRunId(r.getId());
            row.setPlayerKey(e.getKey());
            String display = (r.getCensoredLabel() != null && !r.getCensoredLabel().isBlank())
                    ? r.getCensoredLabel().trim()
                    : EmailMasker.mask(r.getEmailRaw());
            row.setMaskedDisplay(display);
            row.setDurationMs(r.getDurationMs());
            row.setDaysInRoute(r.getDurationMs() / 1000);
            snapshot.getEntries().add(row);
        }
        snapshot.setTotalEntries(snapshot.getEntries().size());
        LeaderboardSnapshotEntity saved = snapshotRepository.save(snapshot);
        log.info("Rebuilt leaderboard snapshot id={} cutoff={} entries={}", saved.getId(), cutoff, saved.getTotalEntries());
        return saved;
    }

    @Cacheable(value = CacheConfig.CACHE_LEADERBOARD, key = "'top50'")
    @Transactional(readOnly = true)
    public LeaderboardResponseDto getPublishedTop50() {
        ZonedDateTime nowZoned = ZonedDateTime.ofInstant(Instant.now(clock), zone);
        ZonedDateTime nextNoon = nowZoned.toLocalTime().isBefore(LocalTime.NOON)
                ? nowZoned.with(LocalTime.NOON)
                : nowZoned.plusDays(1).with(LocalTime.NOON);

        return snapshotRepository.findTopByOrderByGeneratedAtDescIdDesc()
                .map(snap -> {
                    List<LeaderboardEntryDto> list = new ArrayList<>(snap.getEntries().size());
                    for (LeaderboardSnapshotEntryEntity e : snap.getEntries()) {
                        list.add(new LeaderboardEntryDto(
                                e.getRank(),
                                e.getRunId(),
                                e.getMaskedDisplay(),
                                e.getDurationMs(),
                                e.getDaysInRoute()
                        ));
                    }
                    return new LeaderboardResponseDto(snap.getGeneratedAt(), nextNoon.toInstant(), list);
                })
                .orElseGet(() -> new LeaderboardResponseDto(null, nextNoon.toInstant(), List.of()));
    }

    @CacheEvict(value = CacheConfig.CACHE_LEADERBOARD, allEntries = true)
    public void evictCache() {}
}
