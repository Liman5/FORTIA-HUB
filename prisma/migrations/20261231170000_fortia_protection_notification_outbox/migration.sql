-- Additive server-only outbox, containing no course/evidence or meeting content.
CREATE TABLE IF NOT EXISTS "public"."fortia_protection_notification_outbox" (
  id TEXT PRIMARY KEY,event_key TEXT NOT NULL,user_id TEXT NOT NULL,enrollment_id TEXT NOT NULL,kind TEXT NOT NULL,
  scheduled_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,claimed_at TIMESTAMPTZ,inbox_created_at TIMESTAMPTZ,notification_id TEXT,
  push_status TEXT NOT NULL DEFAULT 'pending',email_status TEXT NOT NULL DEFAULT 'pending',
  CONSTRAINT protection_outbox_event_recipient_uniq UNIQUE(enrollment_id,event_key,user_id),
  CONSTRAINT protection_outbox_expiry_valid CHECK(expires_at>=scheduled_at),
  CONSTRAINT protection_outbox_push_state CHECK(push_status IN ('pending','attempted','accepted','failed','skipped')),
  CONSTRAINT protection_outbox_email_state CHECK(email_status IN ('pending','attempted','accepted','failed','skipped'))
);
CREATE INDEX IF NOT EXISTS protection_outbox_pending_idx ON "public"."fortia_protection_notification_outbox" (scheduled_at,id) WHERE claimed_at IS NULL;
CREATE INDEX IF NOT EXISTS protection_outbox_recipient_idx ON "public"."fortia_protection_notification_outbox" (user_id,enrollment_id);
CREATE TABLE IF NOT EXISTS "public"."fortia_protection_notification_scan" (id INTEGER PRIMARY KEY CHECK(id=1),last_id TEXT NOT NULL DEFAULT '');
INSERT INTO "public"."fortia_protection_notification_scan"(id) VALUES(1) ON CONFLICT DO NOTHING;
ALTER TABLE "public"."fortia_protection_notification_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "public"."fortia_protection_notification_scan" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "public"."fortia_protection_notification_outbox","public"."fortia_protection_notification_scan" FROM PUBLIC;
DO $$ DECLARE role_name text; BEGIN
  FOREACH role_name IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=role_name) THEN
      EXECUTE format('REVOKE ALL ON TABLE public.fortia_protection_notification_outbox, public.fortia_protection_notification_scan FROM %I',role_name);
    END IF;
  END LOOP;
END $$;

