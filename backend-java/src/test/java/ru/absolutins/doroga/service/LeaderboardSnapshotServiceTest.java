package ru.absolutins.doroga.service;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.*;

import java.time.Clock;
import java.time.Instant;
import java.time.ZoneId;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import ru.absolutins.doroga.model.GameRunEntity;
import ru.absolutins.doroga.model.LeaderboardSnapshotEntity;
import ru.absolutins.doroga.repository.GameRunRepository;
import ru.absolutins.doroga.repository.LeaderboardSnapshotRepository;

class LeaderboardSnapshotServiceTest {

    @Test
    void dailySnapshotAppliesOneDayDelayDeduplicatesPlayersAndHonorsCensorship() {
        GameRunRepository runRepo = mock(GameRunRepository.class);
        LeaderboardSnapshotRepository snapRepo = mock(LeaderboardSnapshotRepository.class);
        when(snapRepo.save(any())).thenAnswer(inv -> inv.getArgument(0));

        // 2026-12-17 12:00:00 MSK = 09:00:00Z -> cutoff must be 2026-12-16 09:00:00Z
        Clock fixedClock = Clock.fixed(Instant.parse("2026-12-17T09:00:00Z"), ZoneId.of("UTC"));
        LeaderboardSnapshotService svc = new LeaderboardSnapshotService(
                runRepo, snapRepo, fixedClock, 50, 1, ZoneId.of("Europe/Moscow")
        );

        List<GameRunEntity> runs = new ArrayList<>();
        // Player 1 has two runs — best (500_000ms) should win
        runs.add(makeRun(1L, "sid-1", "98541527@KIASREPabsolutins.ru", 500_000, null));
        runs.add(makeRun(2L, "sid-1", "98541527@kiasrepabsolutins.ru", 320_000, null));
        // Player 2 has censored label from Orchid admin
        runs.add(makeRun(3L, "sid-2", "bad@test.ru", 400_000, "Игрок #3"));

        when(runRepo.findEligibleForSnapshot(Instant.parse("2026-12-16T09:00:00Z"))).thenReturn(runs);

        LeaderboardSnapshotEntity snap = svc.rebuildDailySnapshot();
        assertEquals(Instant.parse("2026-12-16T09:00:00Z"), snap.getCutoffAt());
        assertEquals(2, snap.getTotalEntries());
        assertEquals("98\u2219\u2219\u2219\u221927@kiasrepabsolutins.ru", snap.getEntries().get(0).getMaskedDisplay());
        assertEquals(500, snap.getEntries().get(0).getDaysInRoute());
        assertEquals("Игрок #3", snap.getEntries().get(1).getMaskedDisplay());
    }

    private static GameRunEntity makeRun(Long id, String sid, String email, int durationMs, String censored) {
        GameRunEntity r = new GameRunEntity();
        r.setRunToken(String.format("%032x", id));
        r.setSessionCookie(sid);
        r.setEmailRaw(email);
        r.setEmailNormalized(email.toLowerCase());
        r.setDurationMs(durationMs);
        r.setDaysInRoute(durationMs / 1000);
        r.setCensoredLabel(censored);
        r.setFinishedAt(Instant.parse("2026-12-15T12:00:00Z"));
        return r;
    }
}
