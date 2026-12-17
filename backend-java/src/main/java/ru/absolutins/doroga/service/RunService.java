package ru.absolutins.doroga.service;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import ru.absolutins.doroga.dto.ApiDtos.RunActionRequest;
import ru.absolutins.doroga.dto.ApiDtos.RunTelemetryDto;
import ru.absolutins.doroga.dto.ApiDtos.YearPolicyStatDto;
import ru.absolutins.doroga.model.GameRunEntity;
import ru.absolutins.doroga.model.GameRunYearEntity;
import ru.absolutins.doroga.repository.GameRunRepository;
import ru.absolutins.doroga.util.EmailMasker;

@Service
public class RunService {
    private static final int DAYS_PER_SECOND = 2;
    private static final Duration RUN_TTL = Duration.ofDays(7);

    private final GameRunRepository runRepository;

    public RunService(GameRunRepository runRepository) {
        this.runRepository = runRepository;
    }

    @Transactional
    public String startRun(String sessionCookie, String clientIp) {
        String token = UUID.randomUUID().toString().replace("-", "");
        GameRunEntity run = new GameRunEntity();
        run.setRunToken(token);
        run.setSessionCookie(sessionCookie);
        run.setStartedAt(Instant.now());
        run.setClientIpHash(hashIp(clientIp));
        runRepository.save(run);
        return token;
    }

    @Transactional
    public void finishRun(String runToken, Integer durationMs, RunTelemetryDto telemetry) {
        GameRunEntity run = findValidRun(runToken);
        if (durationMs == null || durationMs <= 0) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_duration");
        }
        if (run.getDurationMs() != null) {
            if (!run.getDurationMs().equals(durationMs)) {
                throw new ResponseStatusException(HttpStatus.CONFLICT, "run_already_finished");
            }
            if (telemetry != null) {
                applyTelemetry(run, telemetry);
                runRepository.save(run);
            }
            return;
        }
        long elapsedMs = Math.max(0L, Duration.between(run.getStartedAt(), Instant.now()).toMillis());
        long maxAllowed = elapsedMs * DAYS_PER_SECOND + 8_000L;
        if (durationMs > maxAllowed) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_duration");
        }
        run.setDurationMs(durationMs);
        run.setDaysInRoute(durationMs / 1000);
        run.setFinishedAt(Instant.now());
        if (telemetry != null) {
            applyTelemetry(run, telemetry);
        }
        runRepository.save(run);
    }

    @Transactional
    public Map<String, Object> submitRun(String runToken, String rawEmail, RunTelemetryDto telemetry, String sessionCookie) {
        GameRunEntity run = findValidRun(runToken);
        if (run.getDurationMs() == null) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "run_not_finished");
        }
        if (!EmailMasker.isValid(rawEmail)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_email");
        }
        String trimmedEmail = rawEmail.trim();
        String normalizedEmail = EmailMasker.normalize(trimmedEmail);
        run.setEmailRaw(trimmedEmail);
        run.setEmailNormalized(normalizedEmail);
        run.setSubmittedAt(Instant.now());
        if (telemetry != null) {
            applyTelemetry(run, telemetry);
        }
        runRepository.save(run);

        // Склейка прошлых заездов текущей сессии (cookie) с этим email
        if (sessionCookie != null && !sessionCookie.isBlank()) {
            runRepository.backfillEmailBySession(sessionCookie, trimmedEmail, normalizedEmail);
        }

        String display = (run.getCensoredLabel() != null && !run.getCensoredLabel().isBlank())
                ? run.getCensoredLabel()
                : EmailMasker.mask(trimmedEmail);

        return Map.of(
                "id", run.getId(),
                "display", display,
                "delayed", true
        );
    }

    @Transactional
    public Map<String, Object> handleAction(RunActionRequest req, String sessionCookie, String clientIp) {
        if (req == null || req.action() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_action");
        }
        return switch (req.action()) {
            case "start" -> Map.of("run", startRun(sessionCookie, clientIp));
            case "finish" -> {
                finishRun(req.run(), req.durationMs(), req.telemetry());
                yield Map.of();
            }
            case "submit" -> submitRun(req.run(), req.email(), req.telemetry(), sessionCookie);
            default -> throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "unknown_action");
        };
    }

    private GameRunEntity findValidRun(String runToken) {
        if (runToken == null || !runToken.matches("^[a-f0-9]{32}$")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "invalid_run");
        }
        GameRunEntity run = runRepository.findByRunToken(runToken)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "run_not_found"));
        if (run.getStartedAt().isBefore(Instant.now().minus(RUN_TTL))) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND, "run_not_found");
        }
        return run;
    }

    private void applyTelemetry(GameRunEntity run, RunTelemetryDto t) {
        run.setEndReason(trimTo(t.endReason(), 24));
        run.setCrashesTotal(Math.max(0, t.crashesTotal()));
        run.setAtFaultCrashes(Math.max(0, t.atFaultCrashes()));
        run.setAvgSpeedKmh(toDecimal(t.avgSpeedKmh()));
        run.setCoinsCollected(Math.max(0, t.coinsCollected()));
        run.setKbmStartClass(trimTo(t.kbmStartClass(), 8));
        run.setKbmEndClass(trimTo(t.kbmEndClass(), 8));
        run.setYearsCompleted(Math.max(0, t.yearsCompleted()));
        if (t.years() != null && !t.years().isEmpty()) {
            // Upsert по yearNo на месте, чтобы Hibernate не нарушал UNIQUE (run_id, year_no)
            // при повторном finish/submit (clear + add флашит INSERT раньше DELETE).
            Map<Integer, GameRunYearEntity> existing = new HashMap<>();
            for (GameRunYearEntity e : run.getYears()) {
                existing.put(e.getYearNo(), e);
            }
            Set<Integer> seen = new HashSet<>();
            for (YearPolicyStatDto y : t.years()) {
                if (y.yearNo() < 1 || y.yearNo() > 100 || !seen.add(y.yearNo())) continue;
                GameRunYearEntity entity = existing.get(y.yearNo());
                if (entity == null) {
                    entity = new GameRunYearEntity();
                    entity.setRun(run);
                    entity.setYearNo(y.yearNo());
                    run.getYears().add(entity);
                }
                entity.setHadOsago(y.hadOsago());
                entity.setHadKasko(y.hadKasko());
                entity.setKaskoAggregateLimit(y.kaskoAggregateLimit());
                entity.setKaskoLimitCoins(Math.max(0, y.kaskoLimitCoins()));
                entity.setOsagoPrice(Math.max(0, y.osagoPrice()));
                entity.setKaskoPrice(Math.max(0, y.kaskoPrice()));
                entity.setCrashes(Math.max(0, y.crashes()));
                entity.setAtFaultCrashes(Math.max(0, y.atFaultCrashes()));
                entity.setKbmClassStart(trimTo(y.kbmClassStart(), 8));
                entity.setKbmClassEnd(trimTo(y.kbmClassEnd(), 8));
                entity.setAvgSpeedKmh(toDecimal(y.avgSpeedKmh()));
                entity.setCoinsCollected(Math.max(0, y.coinsCollected()));
            }
            run.getYears().removeIf(e -> !seen.contains(e.getYearNo()));
        }
    }

    private static BigDecimal toDecimal(double val) {
        if (!Double.isFinite(val) || val < 0) return BigDecimal.ZERO;
        return BigDecimal.valueOf(Math.min(val, 400.0)).setScale(1, RoundingMode.HALF_UP);
    }

    private static String trimTo(String s, int max) {
        if (s == null) return null;
        String t = s.trim();
        return t.length() <= max ? t : t.substring(0, max);
    }

    private static String hashIp(String ip) {
        if (ip == null || ip.isBlank()) return null;
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(ip.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception e) {
            return null;
        }
    }
}
