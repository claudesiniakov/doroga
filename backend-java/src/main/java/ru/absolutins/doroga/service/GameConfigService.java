package ru.absolutins.doroga.service;

import org.springframework.cache.annotation.CacheEvict;
import org.springframework.cache.annotation.Cacheable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import ru.absolutins.doroga.config.CacheConfig;
import ru.absolutins.doroga.dto.ApiDtos.GameConfigDto;
import ru.absolutins.doroga.model.GameSettingEntity;
import ru.absolutins.doroga.repository.GameSettingRepository;

@Service
public class GameConfigService {
    private final GameSettingRepository repository;

    public GameConfigService(GameSettingRepository repository) {
        this.repository = repository;
    }

    @Cacheable(value = CacheConfig.CACHE_GAME_CONFIG, key = "'singleton'")
    @Transactional(readOnly = true)
    public GameConfigDto getCurrentConfig() {
        GameSettingEntity e = repository.findById((short) 1).orElseGet(GameSettingEntity::new);
        return new GameConfigDto(
                e.getOsagoStartPrice(),
                e.getKaskoStartPrice(),
                e.getFineNoOsago(),
                e.getFineChaseFirst(),
                e.getFineChaseSecond(),
                e.getRepairPriceBase(),
                e.getChargePrice(),
                e.getTowPrice(),
                e.getUpdatedAt()
        );
    }

    @CacheEvict(value = CacheConfig.CACHE_GAME_CONFIG, allEntries = true)
    public void evictCache() {
        // Вызывается из Orchid после сохранения настроек в БД
    }
}
