package ru.absolutins.doroga.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.math.BigDecimal;
import java.time.Instant;

@Entity
@Table(name = "cbr_rate_cache")
public class CbrRateCacheEntity {
    @Id
    private Short id = 1;

    @Column(name = "rate_pct", nullable = false, precision = 6, scale = 2)
    private BigDecimal ratePct;

    @Column(name = "fetched_at", nullable = false)
    private Instant fetchedAt = Instant.now();

    public Short getId() { return id; }
    public BigDecimal getRatePct() { return ratePct; }
    public void setRatePct(BigDecimal ratePct) { this.ratePct = ratePct; }
    public Instant getFetchedAt() { return fetchedAt; }
    public void setFetchedAt(Instant fetchedAt) { this.fetchedAt = fetchedAt; }
}
