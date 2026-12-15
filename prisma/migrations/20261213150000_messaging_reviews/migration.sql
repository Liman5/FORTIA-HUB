-- ============================================================
-- MESSAGERIE PÉDAGOGIQUE PRIVÉE + AVIS VÉRIFIÉS
-- Migration NON DESTRUCTIVE : ajout de colonnes avec valeurs par
-- défaut, création de nouvelles tables uniquement.
-- ============================================================

-- ---------- Avis formations : réponse + modération ----------
ALTER TABLE "public"."course_reviews"
  ADD COLUMN IF NOT EXISTS "reply" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "replied_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "replied_by" UUID,
  ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "course_reviews_course_id_hidden_idx"
  ON "public"."course_reviews"("course_id", "hidden");

-- ---------- Avis produits : réponse + modération ----------
ALTER TABLE "public"."product_reviews"
  ADD COLUMN IF NOT EXISTS "reply" TEXT NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS "replied_at" TIMESTAMPTZ(6),
  ADD COLUMN IF NOT EXISTS "replied_by" UUID,
  ADD COLUMN IF NOT EXISTS "hidden" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP;

CREATE INDEX IF NOT EXISTS "product_reviews_product_id_hidden_idx"
  ON "public"."product_reviews"("product_id", "hidden");

-- ---------- Conversations pédagogiques ----------
CREATE TABLE IF NOT EXISTS "public"."conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "course_id" UUID NOT NULL,
    "learner_id" UUID NOT NULL,
    "instructor_id" UUID NOT NULL,
    "last_message_at" TIMESTAMPTZ(6),
    "last_message_preview" TEXT NOT NULL DEFAULT '',
    "learner_last_read_at" TIMESTAMPTZ(6),
    "instructor_last_read_at" TIMESTAMPTZ(6),
    "archived_by_learner" BOOLEAN NOT NULL DEFAULT false,
    "archived_by_instructor" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "conversations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "conversations_course_id_learner_id_instructor_id_key"
  ON "public"."conversations"("course_id", "learner_id", "instructor_id");
CREATE INDEX IF NOT EXISTS "conversations_learner_id_last_message_at_idx"
  ON "public"."conversations"("learner_id", "last_message_at");
CREATE INDEX IF NOT EXISTS "conversations_instructor_id_last_message_at_idx"
  ON "public"."conversations"("instructor_id", "last_message_at");

ALTER TABLE "public"."conversations"
  ADD CONSTRAINT "conversations_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "public"."conversations"
  ADD CONSTRAINT "conversations_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "public"."conversations"
  ADD CONSTRAINT "conversations_instructor_id_fkey" FOREIGN KEY ("instructor_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- ---------- Messages ----------
CREATE TABLE IF NOT EXISTS "public"."messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "sender_id" UUID NOT NULL,
    "body" TEXT NOT NULL DEFAULT '',
    "read_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "messages_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "messages_conversation_id_created_at_idx"
  ON "public"."messages"("conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "messages_sender_id_idx"
  ON "public"."messages"("sender_id");

ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_conversation_id_fkey" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
ALTER TABLE "public"."messages"
  ADD CONSTRAINT "messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

-- ---------- Signalements (avis + messages) ----------
CREATE TABLE IF NOT EXISTS "public"."content_reports" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "reporter_id" UUID NOT NULL,
    "reason" TEXT NOT NULL DEFAULT '',
    "details" TEXT NOT NULL DEFAULT '',
    "excerpt" TEXT NOT NULL DEFAULT '',
    "status" TEXT NOT NULL DEFAULT 'open',
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "resolution_note" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "content_reports_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "content_reports_status_created_at_idx"
  ON "public"."content_reports"("status", "created_at");
CREATE INDEX IF NOT EXISTS "content_reports_target_type_target_id_idx"
  ON "public"."content_reports"("target_type", "target_id");
CREATE INDEX IF NOT EXISTS "content_reports_reporter_id_idx"
  ON "public"."content_reports"("reporter_id");

ALTER TABLE "public"."content_reports"
  ADD CONSTRAINT "content_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "public"."users"("id") ON DELETE CASCADE ON UPDATE NO ACTION;
