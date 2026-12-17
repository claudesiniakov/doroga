package ru.absolutins.doroga.dto;

import java.time.Instant;
import java.util.List;

public final class ApiDtos {
    private ApiDtos() {}

    public record GameConfigDto(
            int osagoStartPrice,
            int kaskoStartPrice,
            int fineNoOsago,
            int fineChaseFirst,
            int fineChaseSecond,
            int repairPriceBase,
            int chargePrice,
            int towPrice,
            Instant updatedAt
    ) {}

    public record YearPolicyStatDto(
            int yearNo,
            boolean hadOsago,
            boolean hadKasko,
            boolean kaskoAggregateLimit,
            int kaskoLimitCoins,
            int osagoPrice,
            int kaskoPrice,
            int crashes,
            int atFaultCrashes,
            String kbmClassStart,
            String kbmClassEnd,
            double avgSpeedKmh,
            int coinsCollected
    ) {}

    public record RunTelemetryDto(
            String endReason,
            int crashesTotal,
            int atFaultCrashes,
            double avgSpeedKmh,
            int coinsCollected,
            String kbmStartClass,
            String kbmEndClass,
            int yearsCompleted,
            List<YearPolicyStatDto> years
    ) {}

    public record RunActionRequest(
            String action,
            String run,
            Integer durationMs,
            String email,
            RunTelemetryDto telemetry
    ) {}

    public record LeaderboardEntryDto(
            int rank,
            long id,
            String display,
            int durationMs,
            int days
    ) {}

    public record LeaderboardResponseDto(
            Instant updatedAt,
            Instant nextUpdateAt,
            List<LeaderboardEntryDto> entries
    ) {}

    public record CbrRateDto(
            double rate,
            String source,
            Instant fetchedAt
    ) {}
}
