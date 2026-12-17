package ru.absolutins.doroga.controller;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import ru.absolutins.doroga.model.LeaderboardSnapshotEntity;
import ru.absolutins.doroga.service.GameConfigService;
import ru.absolutins.doroga.service.LeaderboardSnapshotService;

/** Внутренние эндпоинты для вызова из админки Laravel Orchid (сброс кэша и пересчёт Топ-50). */
@RestController
@RequestMapping("/internal")
public class InternalAdminController {
    private final GameConfigService configService;
    private final LeaderboardSnapshotService leaderboardService;
    private final String internalToken;

    public InternalAdminController(
            GameConfigService configService,
            LeaderboardSnapshotService leaderboardService,
            @Value("${doroga.internal-token}") String internalToken
    ) {
        this.configService = configService;
        this.leaderboardService = leaderboardService;
        this.internalToken = internalToken;
    }

    @PostMapping("/cache/invalidate")
    public Map<String, Object> invalidateCache(@RequestHeader(value = "X-Internal-Token", required = false) String token) {
        verifyToken(token);
        configService.evictCache();
        leaderboardService.evictCache();
        return Map.of("ok", true);
    }

    @PostMapping("/leaderboard/rebuild")
    public Map<String, Object> rebuildLeaderboard(
            @RequestHeader(value = "X-Internal-Token", required = false) String token,
            @RequestParam(name = "applyDelay", defaultValue = "true") boolean applyDelay
    ) {
        verifyToken(token);
        LeaderboardSnapshotEntity snap = leaderboardService.rebuildNow(applyDelay);
        return Map.of(
                "ok", true,
                "snapshotId", snap.getId(),
                "entries", snap.getTotalEntries(),
                "cutoffAt", snap.getCutoffAt()
        );
    }

    private void verifyToken(String provided) {
        if (provided == null || internalToken == null || !MessageDigest.isEqual(
                provided.getBytes(StandardCharsets.UTF_8),
                internalToken.getBytes(StandardCharsets.UTF_8)
        )) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "invalid_internal_token");
        }
    }
}
