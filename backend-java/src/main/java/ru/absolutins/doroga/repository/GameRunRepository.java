package ru.absolutins.doroga.repository;

import java.time.Instant;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import ru.absolutins.doroga.model.GameRunEntity;

public interface GameRunRepository extends JpaRepository<GameRunEntity, Long> {
    Optional<GameRunEntity> findByRunToken(String runToken);

    /**
     * Все кандидаты в лидерборд, завершённые не позже cutoff (отсрочка 1 день),
     * отсортированные от лучшего результата к худшему для склейки по email/куке.
     */
    @Query("""
            SELECT r FROM GameRunEntity r
            WHERE r.hidden = false
              AND r.durationMs IS NOT NULL
              AND r.durationMs > 0
              AND r.emailNormalized IS NOT NULL
              AND r.finishedAt IS NOT NULL
              AND r.finishedAt <= :cutoff
            ORDER BY r.durationMs DESC, r.id ASC
            """)
    List<GameRunEntity> findEligibleForSnapshot(@Param("cutoff") Instant cutoff);

    /** Склеивает более ранние незаполненные заезды той же session_cookie с указанным email. */
    @Modifying(flushAutomatically = true, clearAutomatically = false)
    @Query("""
            UPDATE GameRunEntity r
            SET r.emailRaw = :emailRaw, r.emailNormalized = :emailNorm
            WHERE r.sessionCookie = :sid AND r.emailNormalized IS NULL
            """)
    int backfillEmailBySession(@Param("sid") String sid,
                               @Param("emailRaw") String emailRaw,
                               @Param("emailNorm") String emailNorm);
}
