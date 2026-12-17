package ru.absolutins.doroga.model;

import jakarta.persistence.*;
import java.math.BigDecimal;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "game_runs")
public class GameRunEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "run_token", nullable = false, unique = true, length = 32)
    private String runToken;

    @Column(name = "session_cookie", nullable = false, length = 64)
    private String sessionCookie;

    @Column(name = "email_raw", length = 120)
    private String emailRaw;

    @Column(name = "email_normalized", length = 120)
    private String emailNormalized;

    @Column(name = "nickname_legacy", length = 64)
    private String nicknameLegacy;

    @Column(name = "censored_label", length = 120)
    private String censoredLabel;

    @Column(name = "is_hidden", nullable = false)
    private boolean hidden = false;

    @Column(name = "started_at", nullable = false)
    private Instant startedAt = Instant.now();

    @Column(name = "finished_at")
    private Instant finishedAt;

    @Column(name = "submitted_at")
    private Instant submittedAt;

    @Column(name = "duration_ms")
    private Integer durationMs;

    @Column(name = "days_in_route", nullable = false)
    private Integer daysInRoute = 0;

    @Column(name = "end_reason", length = 24)
    private String endReason;

    @Column(name = "crashes_total", nullable = false)
    private Integer crashesTotal = 0;

    @Column(name = "at_fault_crashes", nullable = false)
    private Integer atFaultCrashes = 0;

    @Column(name = "avg_speed_kmh", nullable = false, precision = 6, scale = 1)
    private BigDecimal avgSpeedKmh = BigDecimal.ZERO;

    @Column(name = "coins_collected", nullable = false)
    private Integer coinsCollected = 0;

    @Column(name = "kbm_start_class", length = 8)
    private String kbmStartClass;

    @Column(name = "kbm_end_class", length = 8)
    private String kbmEndClass;

    @Column(name = "years_completed", nullable = false)
    private Integer yearsCompleted = 0;

    @Column(name = "client_ip_hash", length = 64)
    private String clientIpHash;

    @OneToMany(mappedBy = "run", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("yearNo ASC")
    private List<GameRunYearEntity> years = new ArrayList<>();

    public Long getId() { return id; }
    public String getRunToken() { return runToken; }
    public void setRunToken(String runToken) { this.runToken = runToken; }
    public String getSessionCookie() { return sessionCookie; }
    public void setSessionCookie(String sessionCookie) { this.sessionCookie = sessionCookie; }
    public String getEmailRaw() { return emailRaw; }
    public void setEmailRaw(String emailRaw) { this.emailRaw = emailRaw; }
    public String getEmailNormalized() { return emailNormalized; }
    public void setEmailNormalized(String emailNormalized) { this.emailNormalized = emailNormalized; }
    public String getNicknameLegacy() { return nicknameLegacy; }
    public void setNicknameLegacy(String nicknameLegacy) { this.nicknameLegacy = nicknameLegacy; }
    public String getCensoredLabel() { return censoredLabel; }
    public void setCensoredLabel(String censoredLabel) { this.censoredLabel = censoredLabel; }
    public boolean isHidden() { return hidden; }
    public void setHidden(boolean hidden) { this.hidden = hidden; }
    public Instant getStartedAt() { return startedAt; }
    public void setStartedAt(Instant startedAt) { this.startedAt = startedAt; }
    public Instant getFinishedAt() { return finishedAt; }
    public void setFinishedAt(Instant finishedAt) { this.finishedAt = finishedAt; }
    public Instant getSubmittedAt() { return submittedAt; }
    public void setSubmittedAt(Instant submittedAt) { this.submittedAt = submittedAt; }
    public Integer getDurationMs() { return durationMs; }
    public void setDurationMs(Integer durationMs) { this.durationMs = durationMs; }
    public Integer getDaysInRoute() { return daysInRoute; }
    public void setDaysInRoute(Integer daysInRoute) { this.daysInRoute = daysInRoute; }
    public String getEndReason() { return endReason; }
    public void setEndReason(String endReason) { this.endReason = endReason; }
    public Integer getCrashesTotal() { return crashesTotal; }
    public void setCrashesTotal(Integer crashesTotal) { this.crashesTotal = crashesTotal; }
    public Integer getAtFaultCrashes() { return atFaultCrashes; }
    public void setAtFaultCrashes(Integer atFaultCrashes) { this.atFaultCrashes = atFaultCrashes; }
    public BigDecimal getAvgSpeedKmh() { return avgSpeedKmh; }
    public void setAvgSpeedKmh(BigDecimal avgSpeedKmh) { this.avgSpeedKmh = avgSpeedKmh; }
    public Integer getCoinsCollected() { return coinsCollected; }
    public void setCoinsCollected(Integer coinsCollected) { this.coinsCollected = coinsCollected; }
    public String getKbmStartClass() { return kbmStartClass; }
    public void setKbmStartClass(String kbmStartClass) { this.kbmStartClass = kbmStartClass; }
    public String getKbmEndClass() { return kbmEndClass; }
    public void setKbmEndClass(String kbmEndClass) { this.kbmEndClass = kbmEndClass; }
    public Integer getYearsCompleted() { return yearsCompleted; }
    public void setYearsCompleted(Integer yearsCompleted) { this.yearsCompleted = yearsCompleted; }
    public String getClientIpHash() { return clientIpHash; }
    public void setClientIpHash(String clientIpHash) { this.clientIpHash = clientIpHash; }
    public List<GameRunYearEntity> getYears() { return years; }
}
