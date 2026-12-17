package ru.absolutins.doroga.config;

import com.github.benmanes.caffeine.cache.Caffeine;
import java.time.Duration;
import org.springframework.cache.CacheManager;
import org.springframework.cache.caffeine.CaffeineCacheManager;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
public class CacheConfig {
    public static final String CACHE_GAME_CONFIG = "gameConfig";
    public static final String CACHE_LEADERBOARD = "leaderboard";
    public static final String CACHE_CBR_RATE = "cbrRate";

    @Bean
    public CacheManager cacheManager() {
        CaffeineCacheManager manager = new CaffeineCacheManager(
                CACHE_GAME_CONFIG,
                CACHE_LEADERBOARD,
                CACHE_CBR_RATE
        );
        manager.setCaffeine(Caffeine.newBuilder()
                .expireAfterWrite(Duration.ofMinutes(15))
                .maximumSize(100));
        return manager;
    }
}
