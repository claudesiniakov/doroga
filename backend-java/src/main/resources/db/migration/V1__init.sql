-- Автогод (doroga) — базовая схема PostgreSQL для Java API и Laravel Orchid

CREATE TABLE IF NOT EXISTS game_settings (
    id                 SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    osago_start_price  INTEGER NOT NULL DEFAULT 10 CHECK (osago_start_price >= 1),
    kasko_start_price  INTEGER NOT NULL DEFAULT 40 CHECK (kasko_start_price >= 1),
    fine_no_osago      INTEGER NOT NULL DEFAULT 8 CHECK (fine_no_osago >= 1),
    fine_chase_first   INTEGER NOT NULL DEFAULT 10 CHECK (fine_chase_first >= 1),
    fine_chase_second  INTEGER NOT NULL DEFAULT 18 CHECK (fine_chase_second >= 1),
    repair_price_base  INTEGER NOT NULL DEFAULT 2 CHECK (repair_price_base >= 1),
    charge_price       INTEGER NOT NULL DEFAULT 1 CHECK (charge_price >= 1),
    tow_price          INTEGER NOT NULL DEFAULT 25 CHECK (tow_price >= 1),
    updated_at         TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO game_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS game_runs (
    id                BIGSERIAL PRIMARY KEY,
    run_token         VARCHAR(32) NOT NULL UNIQUE,
    session_cookie    VARCHAR(64) NOT NULL,
    email_raw         VARCHAR(120),
    email_normalized  VARCHAR(120),
    nickname_legacy   VARCHAR(64),
    censored_label    VARCHAR(120),
    is_hidden         BOOLEAN NOT NULL DEFAULT FALSE,
    started_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    finished_at       TIMESTAMPTZ,
    submitted_at      TIMESTAMPTZ,
    duration_ms       INTEGER CHECK (duration_ms IS NULL OR duration_ms > 0),
    days_in_route     INTEGER NOT NULL DEFAULT 0,
    end_reason        VARCHAR(24),
    crashes_total     INTEGER NOT NULL DEFAULT 0,
    at_fault_crashes  INTEGER NOT NULL DEFAULT 0,
    avg_speed_kmh     NUMERIC(6,1) NOT NULL DEFAULT 0,
    coins_collected   INTEGER NOT NULL DEFAULT 0,
    kbm_start_class   VARCHAR(8),
    kbm_end_class     VARCHAR(8),
    years_completed   INTEGER NOT NULL DEFAULT 0,
    client_ip_hash    VARCHAR(64)
);

CREATE INDEX IF NOT EXISTS idx_game_runs_session ON game_runs (session_cookie, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_game_runs_email ON game_runs (email_normalized, duration_ms DESC);
CREATE INDEX IF NOT EXISTS idx_game_runs_finished ON game_runs (finished_at DESC);
CREATE INDEX IF NOT EXISTS idx_game_runs_ranking ON game_runs (duration_ms DESC, id ASC) WHERE email_normalized IS NOT NULL AND is_hidden = FALSE;

CREATE TABLE IF NOT EXISTS game_run_years (
    id                     BIGSERIAL PRIMARY KEY,
    run_id                 BIGINT NOT NULL REFERENCES game_runs (id) ON DELETE CASCADE,
    year_no                INTEGER NOT NULL,
    had_osago              BOOLEAN NOT NULL DEFAULT FALSE,
    had_kasko              BOOLEAN NOT NULL DEFAULT FALSE,
    kasko_aggregate_limit  BOOLEAN NOT NULL DEFAULT FALSE,
    kasko_limit_coins      INTEGER NOT NULL DEFAULT 0,
    osago_price            INTEGER NOT NULL DEFAULT 0,
    kasko_price            INTEGER NOT NULL DEFAULT 0,
    crashes                INTEGER NOT NULL DEFAULT 0,
    at_fault_crashes       INTEGER NOT NULL DEFAULT 0,
    kbm_class_start        VARCHAR(8),
    kbm_class_end          VARCHAR(8),
    avg_speed_kmh          NUMERIC(6,1) NOT NULL DEFAULT 0,
    coins_collected        INTEGER NOT NULL DEFAULT 0,
    UNIQUE (run_id, year_no)
);

CREATE INDEX IF NOT EXISTS idx_game_run_years_run ON game_run_years (run_id, year_no);

CREATE TABLE IF NOT EXISTS leaderboard_snapshots (
    id            BIGSERIAL PRIMARY KEY,
    generated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    cutoff_at     TIMESTAMPTZ NOT NULL,
    total_entries INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_lb_snapshots_gen ON leaderboard_snapshots (generated_at DESC);

CREATE TABLE IF NOT EXISTS leaderboard_snapshot_entries (
    id             BIGSERIAL PRIMARY KEY,
    snapshot_id    BIGINT NOT NULL REFERENCES leaderboard_snapshots (id) ON DELETE CASCADE,
    rank           INTEGER NOT NULL,
    run_id         BIGINT NOT NULL REFERENCES game_runs (id) ON DELETE CASCADE,
    player_key     VARCHAR(160) NOT NULL,
    masked_display VARCHAR(160) NOT NULL,
    duration_ms    INTEGER NOT NULL,
    days_in_route  INTEGER NOT NULL,
    UNIQUE (snapshot_id, rank)
);

CREATE INDEX IF NOT EXISTS idx_lb_entries_snapshot ON leaderboard_snapshot_entries (snapshot_id, rank);

CREATE TABLE IF NOT EXISTS cbr_rate_cache (
    id          SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    rate_pct    NUMERIC(6,2) NOT NULL,
    fetched_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
