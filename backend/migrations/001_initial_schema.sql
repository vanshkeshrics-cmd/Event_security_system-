-- ============================================================================
-- SPORTIKA — Initial PostgreSQL Schema (Neon PostgreSQL)
-- Migration: 001_initial_schema.sql
-- Storage: Private Google Drive (OAuth 2.0) — DB stores Drive IDs & metadata
-- QR Rule: Constant opaque token generated ONLY after all docs are VERIFIED
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Auto-update updated_at helper
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Sequence for human-readable Drive folder codes (TEAM_001, TEAM_002, ...)
CREATE SEQUENCE IF NOT EXISTS team_code_seq START WITH 1 INCREMENT BY 1;

-- ----------------------------------------------------------------------------
-- 1. profiles (linked to Neon Auth user UUID)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS profiles (
  id          UUID PRIMARY KEY,
  full_name   TEXT NOT NULL,
  email       TEXT NOT NULL,
  role        TEXT NOT NULL CHECK (role IN ('ADMIN', 'TEAM_LEADER', 'VERIFICATION_LEAD')),
  phone       TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT profiles_email_lowercase CHECK (email = LOWER(email))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_profiles_email ON profiles (email);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON profiles (role);

CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON profiles
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 2. games
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS games (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  game_name   TEXT NOT NULL,
  description TEXT,
  is_active   BOOLEAN NOT NULL DEFAULT TRUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT games_name_unique UNIQUE (game_name)
);

CREATE TRIGGER trg_games_updated_at
  BEFORE UPDATE ON games
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 3. teams
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS teams (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_code       TEXT NOT NULL UNIQUE DEFAULT ('TEAM_' || LPAD(nextval('team_code_seq')::TEXT, 3, '0')),
  game_id         UUID NOT NULL REFERENCES games(id) ON DELETE RESTRICT,
  team_leader_id  UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  college_name    TEXT NOT NULL,
  team_name       TEXT,
  contact_number  TEXT NOT NULL,
  team_status     TEXT NOT NULL DEFAULT 'DRAFT'
                  CHECK (team_status IN ('DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'ACTION_REQUIRED', 'COMPLETED')),
  drive_folder_id TEXT UNIQUE,
  submitted_at    TIMESTAMPTZ,
  completed_at    TIMESTAMPTZ,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_teams_leader ON teams (team_leader_id);
CREATE INDEX IF NOT EXISTS idx_teams_game ON teams (game_id);
CREATE INDEX IF NOT EXISTS idx_teams_status ON teams (team_status);

CREATE TRIGGER trg_teams_updated_at
  BEFORE UPDATE ON teams
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 4. players
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS players (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id         UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_code     TEXT NOT NULL, -- e.g. PLAYER_001 (unique within team)
  player_name     TEXT NOT NULL,
  extra_details   JSONB NOT NULL DEFAULT '{}'::JSONB,
  drive_folder_id TEXT UNIQUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT players_team_code_unique UNIQUE (team_id, player_code)
);

CREATE INDEX IF NOT EXISTS idx_players_team ON players (team_id);

-- ----------------------------------------------------------------------------
-- 5. documents (Google Drive file IDs + verification status)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS documents (
  id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  player_id           UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  document_type       TEXT NOT NULL CHECK (document_type IN ('NOC', 'STUDENT_ID')),
  storage_provider    TEXT NOT NULL DEFAULT 'GOOGLE_DRIVE' CHECK (storage_provider IN ('GOOGLE_DRIVE')),
  drive_file_id       TEXT NOT NULL UNIQUE,
  original_file_name  TEXT NOT NULL,
  mime_type           TEXT NOT NULL CHECK (mime_type IN ('application/pdf', 'image/jpeg', 'image/png')),
  file_size           BIGINT NOT NULL CHECK (file_size > 0),
  verification_status TEXT NOT NULL DEFAULT 'PENDING'
                      CHECK (verification_status IN ('PENDING', 'VERIFIED', 'REJECTED')),
  verified_by         UUID REFERENCES profiles(id) ON DELETE SET NULL,
  verified_at         TIMESTAMPTZ,
  rejection_reason    TEXT,
  uploaded_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT documents_player_type_unique UNIQUE (player_id, document_type),
  CONSTRAINT documents_rejection_reason_check CHECK (
    verification_status <> 'REJECTED' OR (rejection_reason IS NOT NULL AND LENGTH(TRIM(rejection_reason)) > 0)
  )
);

CREATE INDEX IF NOT EXISTS idx_documents_player ON documents (player_id);
CREATE INDEX IF NOT EXISTS idx_documents_status ON documents (verification_status);

CREATE TRIGGER trg_documents_updated_at
  BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 6. team_assignments (Admin assigns Verification Lead to a team)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS team_assignments (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id              UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  verification_lead_id UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  assigned_by          UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  is_active            BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at          TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_team_assignments_active_unique
  ON team_assignments (team_id) WHERE is_active = TRUE;
CREATE INDEX IF NOT EXISTS idx_team_assignments_lead
  ON team_assignments (verification_lead_id) WHERE is_active = TRUE;

-- ----------------------------------------------------------------------------
-- 7. qr_tokens (Constant QR token generated after full team verification)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS qr_tokens (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id     UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  token_hash  TEXT NOT NULL UNIQUE, -- HMAC/SHA-256 hash; never store raw token
  revoked_at  TIMESTAMPTZ,          -- NULL = active (constant); Admin override only
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_qr_tokens_active_team
  ON qr_tokens (team_id) WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 8. attendance (Event-day attendance inside Verification Lead portal)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS attendance (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id           UUID NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
  player_id         UUID NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  event_session_id  TEXT NOT NULL DEFAULT 'MAIN',
  attendance_status TEXT NOT NULL CHECK (attendance_status IN ('PRESENT', 'ABSENT')),
  marked_by         UUID NOT NULL REFERENCES profiles(id) ON DELETE RESTRICT,
  marked_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT attendance_player_session_unique UNIQUE (player_id, event_session_id)
);

CREATE INDEX IF NOT EXISTS idx_attendance_team ON attendance (team_id);

CREATE TRIGGER trg_attendance_updated_at
  BEFORE UPDATE ON attendance
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ----------------------------------------------------------------------------
-- 9. activity_logs (Non-sensitive audit records only)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS activity_logs (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action        TEXT NOT NULL,
  target_type   TEXT NOT NULL,
  target_id     UUID,
  details       JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_logs_created ON activity_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_logs_actor ON activity_logs (actor_user_id);

-- ----------------------------------------------------------------------------
-- Helper: Database-level enforcement of the Team Completion Rule
-- Returns TRUE only if team has >= 1 player AND every player has BOTH
-- NOC and STUDENT_ID documents marked VERIFIED.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION is_team_verification_complete(p_team_id UUID)
RETURNS BOOLEAN AS $$
DECLARE
  v_player_count INTEGER;
  v_verified_doc_count INTEGER;
BEGIN
  SELECT COUNT(*) INTO v_player_count
  FROM players
  WHERE team_id = p_team_id;

  IF v_player_count = 0 THEN
    RETURN FALSE;
  END IF;

  SELECT COUNT(*) INTO v_verified_doc_count
  FROM documents d
  JOIN players p ON p.id = d.player_id
  WHERE p.team_id = p_team_id
    AND d.document_type IN ('NOC', 'STUDENT_ID')
    AND d.verification_status = 'VERIFIED';

  RETURN v_verified_doc_count = (v_player_count * 2);
END;
$$ LANGUAGE plpgsql STABLE;
