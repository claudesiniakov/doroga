package ru.absolutins.doroga.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import ru.absolutins.doroga.model.CbrRateCacheEntity;

public interface CbrRateCacheRepository extends JpaRepository<CbrRateCacheEntity, Short> {}
