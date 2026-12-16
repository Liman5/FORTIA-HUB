-- ============================================================
-- FORTIA HUB — Jetons Firebase Cloud Messaging (FCM)
-- Migration NON DESTRUCTIVE.
-- ============================================================

CREATE TABLE IF NOT EXISTS "public"."fcm_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token" TEXT NOT NULL,
    "platform" TEXT NOT NULL DEFAULT 'web',
    "user_agent" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    CONSTRAINT "fcm_tokens_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "public"."fcm_tokens"
    ADD CONSTRAINT "fcm_tokens_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "fcm_tokens_token_key" ON "public"."fcm_tokens"("token");
CREATE INDEX IF NOT EXISTS "fcm_tokens_user_id_idx" ON "public"."fcm_tokens"("user_id");
