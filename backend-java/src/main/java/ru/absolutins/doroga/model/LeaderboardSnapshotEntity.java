package ru.absolutins.doroga.model;

import jakarta.persistence.*;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;

@Entity
@Table(name = "leaderboard_snapshots")
public class LeaderboardSnapshotEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "generated_at", nullable = false)
    private Instant generatedAt = Instant.now();

    @Column(name = "cutoff_at", nullable = false)
    private Instant cutoffAt;

    @Column(name = "total_entries", nullable = false)
    private Integer totalEntries = 0;

    @OneToMany(mappedBy = "snapshot", cascade = CascadeType.ALL, orphanRemoval = true)
    @OrderBy("rank ASC")
    private List<LeaderboardSnapshotEntryEntity> entries = new ArrayList<>();

    public Long getId() { return id; }
    public Instant getGeneratedAt() { return generatedAt; }
    public void setGeneratedAt(Instant generatedAt) { this.generatedAt = generatedAt; }
    public Instant getCutoffAt() { return cutoffAt; }
    public void setCutoffAt(Instant cutoffAt) { this.cutoffAt = cutoffAt; }
    public Integer getTotalEntries() { return totalEntries; }
    public void setTotalEntries(Integer totalEntries) { this.totalEntries = totalEntries; }
    public List<LeaderboardSnapshotEntryEntity> getEntries() { return entries; }
}
