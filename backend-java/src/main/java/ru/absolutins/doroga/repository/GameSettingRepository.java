package ru.absolutins.doroga.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import ru.absolutins.doroga.model.GameSettingEntity;

public interface GameSettingRepository extends JpaRepository<GameSettingEntity, Short> {}
