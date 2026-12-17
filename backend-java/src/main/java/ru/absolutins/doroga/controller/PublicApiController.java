package ru.absolutins.doroga.controller;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseCookie;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import ru.absolutins.doroga.dto.ApiDtos.CbrRateDto;
import ru.absolutins.doroga.dto.ApiDtos.GameConfigDto;
import ru.absolutins.doroga.dto.ApiDtos.LeaderboardResponseDto;
import ru.absolutins.doroga.dto.ApiDtos.RunActionRequest;
import ru.absolutins.doroga.service.CbrRateService;
import ru.absolutins.doroga.service.GameConfigService;
import ru.absolutins.doroga.service.LeaderboardSnapshotService;
import ru.absolutins.doroga.service.RunService;

@RestController
@RequestMapping("/api")
public class PublicApiController {
    private static final String SID_COOKIE = "doroga_sid";

    private final GameConfigService configService;
    private final RunService runService;
    private final LeaderboardSnapshotService leaderboardService;
    private final CbrRateService cbrRateService;
    private final boolean cookieSecure;

    public PublicApiController(
            GameConfigService configService,
            RunService runService,
            LeaderboardSnapshotService leaderboardService,
            CbrRateService cbrRateService,
            @Value("${doroga.cookie-secure:true}") boolean cookieSecure
    ) {
        this.configService = configService;
        this.runService = runService;
        this.leaderboardService = leaderboardService;
        this.cbrRateService = cbrRateService;
        this.cookieSecure = cookieSecure;
    }

    @GetMapping("/config")
    public GameConfigDto getConfig() {
        return configService.getCurrentConfig();
    }

    @GetMapping("/cbr-rate")
    public CbrRateDto getCbrRate() {
        return cbrRateService.getRate();
    }

    @GetMapping("/leaderboard")
    public LeaderboardResponseDto getLeaderboard() {
        return leaderboardService.getPublishedTop50();
    }

    @GetMapping("/records")
    public LeaderboardResponseDto getRecordsCompat() {
        return leaderboardService.getPublishedTop50();
    }

    @PostMapping("/records")
    public ResponseEntity<Map<String, Object>> postRecords(
            @RequestBody RunActionRequest req,
            HttpServletRequest httpReq,
            HttpServletResponse httpRes
    ) {
        String sid = resolveOrCreateSessionCookie(httpReq, httpRes);
        String ip = extractClientIp(httpReq);
        Map<String, Object> body = runService.handleAction(req, sid, ip);
        HttpStatus status = "start".equals(req.action()) || "submit".equals(req.action())
                ? HttpStatus.CREATED
                : HttpStatus.OK;
        return ResponseEntity.status(status).body(body);
    }

    @PostMapping("/runs/start")
    public ResponseEntity<Map<String, Object>> startRun(HttpServletRequest req, HttpServletResponse res) {
        String sid = resolveOrCreateSessionCookie(req, res);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(Map.of("run", runService.startRun(sid, extractClientIp(req))));
    }

    @PostMapping("/runs/finish")
    public ResponseEntity<Map<String, Object>> finishRun(@RequestBody RunActionRequest req) {
        runService.finishRun(req.run(), req.durationMs(), req.telemetry());
        return ResponseEntity.ok(Map.of());
    }

    @PostMapping("/runs/submit")
    public ResponseEntity<Map<String, Object>> submitRun(
            @RequestBody RunActionRequest req,
            HttpServletRequest httpReq,
            HttpServletResponse httpRes
    ) {
        String sid = resolveOrCreateSessionCookie(httpReq, httpRes);
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(runService.submitRun(req.run(), req.email(), req.telemetry(), sid));
    }

    private String resolveOrCreateSessionCookie(HttpServletRequest req, HttpServletResponse res) {
        if (req.getCookies() != null) {
            for (Cookie c : req.getCookies()) {
                if (SID_COOKIE.equals(c.getName()) && c.getValue() != null && c.getValue().matches("^[a-fA-F0-9-]{16,64}$")) {
                    return c.getValue();
                }
            }
        }
        String fresh = UUID.randomUUID().toString();
        ResponseCookie cookie = ResponseCookie.from(SID_COOKIE, fresh)
                .path("/")
                .httpOnly(true)
                .secure(cookieSecure)
                .sameSite("Lax")
                .maxAge(Duration.ofDays(365))
                .build();
        res.addHeader(HttpHeaders.SET_COOKIE, cookie.toString());
        return fresh;
    }

    private static String extractClientIp(HttpServletRequest req) {
        String xff = req.getHeader("X-Forwarded-For");
        if (xff != null && !xff.isBlank()) {
            return xff.split(",")[0].trim();
        }
        return req.getRemoteAddr();
    }
}
