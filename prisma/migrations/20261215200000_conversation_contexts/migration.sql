-- ============================================================
-- FORTIA HUB — Un seul chat par binôme (client ↔ professionnel)
-- Plusieurs formations / produits peuvent être rattachés au même chat.
-- Migration NON DESTRUCTIVE (rétro-remplissage inclus).
-- ============================================================

CREATE TABLE IF NOT EXISTS "public"."conversation_contexts" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "conversation_contexts_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "public"."conversation_contexts"
    ADD CONSTRAINT "conversation_contexts_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "conversation_contexts_conversation_id_kind_target_id_key"
  ON "public"."conversation_contexts"("conversation_id", "kind", "target_id");

CREATE INDEX IF NOT EXISTS "conversation_contexts_conversation_id_idx"
  ON "public"."conversation_contexts"("conversation_id");

-- Rétro-remplissage : chaque conversation existante reçoit son sujet.
INSERT INTO "public"."conversation_contexts" ("conversation_id", "kind", "target_id", "title")
SELECT c."id",
       CASE WHEN c."course_id" IS NOT NULL THEN 'course' ELSE 'product' END,
       COALESCE(c."course_id", c."product_id"),
       COALESCE(co."title", p."title", '')
FROM "public"."conversations" c
LEFT JOIN "public"."courses" co ON co."id" = c."course_id"
LEFT JOIN "public"."products" p ON p."id" = c."product_id"
WHERE COALESCE(c."course_id", c."product_id") IS NOT NULL
ON CONFLICT ("conversation_id", "kind", "target_id") DO NOTHING;
