-- Staff choose their own public alias. Never expose account names or e-mails.
-- A message snapshots that alias; subsequent changes do not rewrite history.
CREATE TABLE IF NOT EXISTS fortia_assistance_staff_profiles (
    admin_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL CHECK (char_length(display_name) BETWEEN 2 AND 40),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE fortia_assistance_staff_profiles ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fortia_assistance_staff_profiles FROM PUBLIC;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON fortia_assistance_staff_profiles FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON fortia_assistance_staff_profiles FROM authenticated';
  END IF;
END $$;

ALTER TABLE fortia_assistance_entries ADD COLUMN IF NOT EXISTS staff_display_name TEXT;
DO $$ BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'fortia_assistance_staff_display_name_check'
        AND conrelid = 'fortia_assistance_entries'::regclass
    ) THEN
        ALTER TABLE fortia_assistance_entries ADD CONSTRAINT fortia_assistance_staff_display_name_check
        CHECK (staff_display_name IS NULL OR (actor_role = 'staff' AND kind <> 'system'
            AND char_length(staff_display_name) BETWEEN 2 AND 40));
    END IF;
END $$;
