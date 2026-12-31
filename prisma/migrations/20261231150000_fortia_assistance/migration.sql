-- Fortia Assistance: independent private customer-support cases and immutable entries.
-- Deliberately additive; no writes to payments, wallet, or existing peer messaging.
-- Principal IDs are stored as text to support legacy UUID/text installations.
CREATE TABLE IF NOT EXISTS fortia_assistance_cases (
    id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('account','purchase','training','dispute','other')),
    subject TEXT NOT NULL CHECK (char_length(subject) BETWEEN 1 AND 120),
    enrollment_id TEXT REFERENCES fortia_protection_enrollments(id) ON DELETE RESTRICT,
    instructor_id TEXT,
    invited_by TEXT,
    invited_at TIMESTAMPTZ,
    status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
    last_sender_role TEXT NOT NULL DEFAULT 'learner' CHECK (last_sender_role IN ('learner','instructor','staff')),
    closed_by TEXT,
    closed_at TIMESTAMPTZ,
    closure_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(owner_id, request_id),
    CHECK (category <> 'dispute' OR enrollment_id IS NOT NULL),
    CHECK (instructor_id IS NULL OR (category = 'dispute' AND enrollment_id IS NOT NULL AND invited_by IS NOT NULL AND invited_at IS NOT NULL AND instructor_id <> owner_id)),
    CHECK ((status = 'closed') = (closed_by IS NOT NULL AND closed_at IS NOT NULL AND closure_reason IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS fortia_assistance_open_dispute_idx
    ON fortia_assistance_cases(enrollment_id)
    WHERE category = 'dispute' AND status = 'open';
CREATE INDEX IF NOT EXISTS fortia_assistance_owner_idx ON fortia_assistance_cases(owner_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS fortia_assistance_instructor_idx ON fortia_assistance_cases(instructor_id, updated_at DESC)
    WHERE instructor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS fortia_assistance_queue_idx ON fortia_assistance_cases(status, updated_at DESC);

CREATE TABLE IF NOT EXISTS fortia_assistance_entries (
    id TEXT PRIMARY KEY,
    case_id TEXT NOT NULL REFERENCES fortia_assistance_cases(id) ON DELETE CASCADE,
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL CHECK (actor_role IN ('learner','instructor','staff')),
    request_id TEXT NOT NULL,
    body TEXT NOT NULL DEFAULT '' CHECK (char_length(body) <= 4000),
    kind TEXT NOT NULL CHECK (kind IN ('message','evidence','system')),
    shared_with_id TEXT,
    attachment_key TEXT,
    attachment_name TEXT,
    attachment_mime TEXT,
    attachment_size INTEGER,
    attachment_sha256 TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE(case_id, actor_id, actor_role, request_id),
    CHECK (actor_role <> 'instructor' OR (shared_with_id IS NOT NULL AND shared_with_id = actor_id)),
    CHECK (char_length(body) > 0 OR attachment_key IS NOT NULL),
    CHECK ((attachment_key IS NULL AND attachment_name IS NULL AND attachment_mime IS NULL AND attachment_size IS NULL AND attachment_sha256 IS NULL)
       OR (kind = 'evidence' AND attachment_key IS NOT NULL AND attachment_name IS NOT NULL
         AND attachment_mime IS NOT NULL AND attachment_size IS NOT NULL AND attachment_sha256 IS NOT NULL AND attachment_sha256 ~ '^[a-f0-9]{64}$'
         AND attachment_mime IN ('image/jpeg','image/png','image/webp','application/pdf')
         AND attachment_size BETWEEN 1 AND 2097152)),
    CHECK (attachment_key IS NULL OR attachment_key LIKE 'support-evidence/' || case_id || '/%')
);
CREATE INDEX IF NOT EXISTS fortia_assistance_entries_idx ON fortia_assistance_entries(case_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS fortia_assistance_shared_idx ON fortia_assistance_entries(case_id, shared_with_id, created_at DESC)
    WHERE shared_with_id IS NOT NULL;

-- No direct REST/browser access even if a hosting provider grants public schema access.
ALTER TABLE fortia_assistance_cases ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_assistance_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fortia_assistance_cases, fortia_assistance_entries FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON fortia_assistance_cases, fortia_assistance_entries FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON fortia_assistance_cases, fortia_assistance_entries FROM authenticated';
  END IF;
END $$;


-- Preserve exact message/evidence history; any future authorized retention
-- erasure must use a dedicated deletion process, never silently edit a proof.
CREATE OR REPLACE FUNCTION fortia_assistance_entry_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Fortia Assistance entry is immutable';
END $$;
DROP TRIGGER IF EXISTS fortia_assistance_entry_immutable ON fortia_assistance_entries;
CREATE TRIGGER fortia_assistance_entry_immutable
  BEFORE UPDATE ON fortia_assistance_entries FOR EACH ROW EXECUTE FUNCTION fortia_assistance_entry_immutable();
