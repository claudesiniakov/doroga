package ru.absolutins.doroga.repository;

import java.util.Optional;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import ru.absolutins.doroga.model.LeaderboardSnapshotEntity;

public interface LeaderboardSnapshotRepository extends JpaRepository<LeaderboardSnapshotEntity, Long> {
    @EntityGraph(attributePaths = "entries")
    Optional<LeaderboardSnapshotEntity> findTopByOrderByGeneratedAtDescIdDesc();
}
