package ru.absolutins.doroga.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "game_settings")
public class GameSettingEntity {
    @Id
    private Short id = 1;

    @Column(name = "osago_start_price", nullable = false)
    private Integer osagoStartPrice = 10;

    @Column(name = "kasko_start_price", nullable = false)
    private Integer kaskoStartPrice = 40;

    @Column(name = "fine_no_osago", nullable = false)
    private Integer fineNoOsago = 8;

    @Column(name = "fine_chase_first", nullable = false)
    private Integer fineChaseFirst = 10;

    @Column(name = "fine_chase_second", nullable = false)
    private Integer fineChaseSecond = 18;

    @Column(name = "repair_price_base", nullable = false)
    private Integer repairPriceBase = 2;

    @Column(name = "charge_price", nullable = false)
    private Integer chargePrice = 1;

    @Column(name = "tow_price", nullable = false)
    private Integer towPrice = 25;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt = Instant.now();

    public Short getId() { return id; }
    public Integer getOsagoStartPrice() { return osagoStartPrice; }
    public void setOsagoStartPrice(Integer v) { this.osagoStartPrice = v; }
    public Integer getKaskoStartPrice() { return kaskoStartPrice; }
    public void setKaskoStartPrice(Integer v) { this.kaskoStartPrice = v; }
    public Integer getFineNoOsago() { return fineNoOsago; }
    public void setFineNoOsago(Integer v) { this.fineNoOsago = v; }
    public Integer getFineChaseFirst() { return fineChaseFirst; }
    public void setFineChaseFirst(Integer v) { this.fineChaseFirst = v; }
    public Integer getFineChaseSecond() { return fineChaseSecond; }
    public void setFineChaseSecond(Integer v) { this.fineChaseSecond = v; }
    public Integer getRepairPriceBase() { return repairPriceBase; }
    public void setRepairPriceBase(Integer v) { this.repairPriceBase = v; }
    public Integer getChargePrice() { return chargePrice; }
    public void setChargePrice(Integer v) { this.chargePrice = v; }
    public Integer getTowPrice() { return towPrice; }
    public void setTowPrice(Integer v) { this.towPrice = v; }
    public Instant getUpdatedAt() { return updatedAt; }
    public void setUpdatedAt(Instant updatedAt) { this.updatedAt = updatedAt; }
}
