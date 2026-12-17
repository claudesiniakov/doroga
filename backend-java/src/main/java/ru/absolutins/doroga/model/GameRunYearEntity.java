package ru.absolutins.doroga.model;

import jakarta.persistence.*;
import java.math.BigDecimal;

@Entity
@Table(name = "game_run_years")
public class GameRunYearEntity {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @ManyToOne(fetch = FetchType.LAZY, optional = false)
    @JoinColumn(name = "run_id", nullable = false)
    private GameRunEntity run;

    @Column(name = "year_no", nullable = false)
    private Integer yearNo;

    @Column(name = "had_osago", nullable = false)
    private boolean hadOsago;

    @Column(name = "had_kasko", nullable = false)
    private boolean hadKasko;

    @Column(name = "kasko_aggregate_limit", nullable = false)
    private boolean kaskoAggregateLimit;

    @Column(name = "kasko_limit_coins", nullable = false)
    private Integer kaskoLimitCoins = 0;

    @Column(name = "osago_price", nullable = false)
    private Integer osagoPrice = 0;

    @Column(name = "kasko_price", nullable = false)
    private Integer kaskoPrice = 0;

    @Column(name = "crashes", nullable = false)
    private Integer crashes = 0;

    @Column(name = "at_fault_crashes", nullable = false)
    private Integer atFaultCrashes = 0;

    @Column(name = "kbm_class_start", length = 8)
    private String kbmClassStart;

    @Column(name = "kbm_class_end", length = 8)
    private String kbmClassEnd;

    @Column(name = "avg_speed_kmh", nullable = false, precision = 6, scale = 1)
    private BigDecimal avgSpeedKmh = BigDecimal.ZERO;

    @Column(name = "coins_collected", nullable = false)
    private Integer coinsCollected = 0;

    public Long getId() { return id; }
    public GameRunEntity getRun() { return run; }
    public void setRun(GameRunEntity run) { this.run = run; }
    public Integer getYearNo() { return yearNo; }
    public void setYearNo(Integer yearNo) { this.yearNo = yearNo; }
    public boolean isHadOsago() { return hadOsago; }
    public void setHadOsago(boolean hadOsago) { this.hadOsago = hadOsago; }
    public boolean isHadKasko() { return hadKasko; }
    public void setHadKasko(boolean hadKasko) { this.hadKasko = hadKasko; }
    public boolean isKaskoAggregateLimit() { return kaskoAggregateLimit; }
    public void setKaskoAggregateLimit(boolean kaskoAggregateLimit) { this.kaskoAggregateLimit = kaskoAggregateLimit; }
    public Integer getKaskoLimitCoins() { return kaskoLimitCoins; }
    public void setKaskoLimitCoins(Integer kaskoLimitCoins) { this.kaskoLimitCoins = kaskoLimitCoins; }
    public Integer getOsagoPrice() { return osagoPrice; }
    public void setOsagoPrice(Integer osagoPrice) { this.osagoPrice = osagoPrice; }
    public Integer getKaskoPrice() { return kaskoPrice; }
    public void setKaskoPrice(Integer kaskoPrice) { this.kaskoPrice = kaskoPrice; }
    public Integer getCrashes() { return crashes; }
    public void setCrashes(Integer crashes) { this.crashes = crashes; }
    public Integer getAtFaultCrashes() { return atFaultCrashes; }
    public void setAtFaultCrashes(Integer atFaultCrashes) { this.atFaultCrashes = atFaultCrashes; }
    public String getKbmClassStart() { return kbmClassStart; }
    public void setKbmClassStart(String kbmClassStart) { this.kbmClassStart = kbmClassStart; }
    public String getKbmClassEnd() { return kbmClassEnd; }
    public void setKbmClassEnd(String kbmClassEnd) { this.kbmClassEnd = kbmClassEnd; }
    public BigDecimal getAvgSpeedKmh() { return avgSpeedKmh; }
    public void setAvgSpeedKmh(BigDecimal avgSpeedKmh) { this.avgSpeedKmh = avgSpeedKmh; }
    public Integer getCoinsCollected() { return coinsCollected; }
    public void setCoinsCollected(Integer coinsCollected) { this.coinsCollected = coinsCollected; }
}
