package ru.absolutins.doroga.model;

import jakarta.persistence.*;

@Entity
@Table(name = "leaderboard_snapshot_entries")
public class LeaderboardSnapshotEntryEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "snapshot_id", nullable = false)
    private LeaderboardSnapshotEntity snapshot;

    @Column(name = "rank", nullable = false)
    private Integer rank;

    @Column(name = "run_id", nullable = false)
    private Long runId;

    @Column(name = "player_key", nullable = false, length = 160)
    private String playerKey;

    @Column(name = "masked_display", nullable = false, length = 160)
    private String maskedDisplay;

    @Column(name = "duration_ms", nullable = false)
    private Integer durationMs;

    @Column(name = "days_in_route", nullable = false)
    private Integer daysInRoute;

    public Long getId() { return id; }
    public LeaderboardSnapshotEntity getSnapshot() { return snapshot; }
    public void setSnapshot(LeaderboardSnapshotEntity snapshot) { this.snapshot = snapshot; }
    public Integer getRank() { return rank; }
    public void setRank(Integer rank) { this.rank = rank; }
    public Long getRunId() { return runId; }
    public void setRunId(Long runId) { this.runId = runId; }
    public String getPlayerKey() { return playerKey; }
    public void setPlayerKey(String playerKey) { this.playerKey = playerKey; }
    public String getMaskedDisplay() { return maskedDisplay; }
    public void setMaskedDisplay(String maskedDisplay) { this.maskedDisplay = maskedDisplay; }
    public Integer getDurationMs() { return durationMs; }
    public void setDurationMs(Integer durationMs) { this.durationMs = durationMs; }
    public Integer getDaysInRoute() { return daysInRoute; }
    public void setDaysInRoute(Integer daysInRoute) { this.daysInRoute = daysInRoute; }
}
