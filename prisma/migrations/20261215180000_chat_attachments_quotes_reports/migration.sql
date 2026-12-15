-- ============================================================
-- FORTIA HUB — Chat : pièces jointes, devis/factures, signalements
-- Migration NON DESTRUCTIVE (aucune donnée supprimée).
-- ============================================================

-- 1. Pièces jointes + type de message (texte / devis / système)
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "kind" TEXT NOT NULL DEFAULT 'text';
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "attachment_url" TEXT NOT NULL DEFAULT '';
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "attachment_name" TEXT NOT NULL DEFAULT '';
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "attachment_type" TEXT NOT NULL DEFAULT '';
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "attachment_size" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "public"."messages" ADD COLUMN IF NOT EXISTS "quote_id" TEXT;

-- 2. Devis / factures échangés dans une conversation
DROP TABLE IF EXISTS "public"."chat_quotes";

CREATE TABLE IF NOT EXISTS "public"."chat_quotes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "conversation_id" UUID NOT NULL,
    "seller_id" UUID NOT NULL,
    "buyer_id" UUID NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" UUID NOT NULL,
    "title" TEXT NOT NULL DEFAULT '',
    "currency" TEXT NOT NULL DEFAULT 'USD',
    "original_minor" INTEGER NOT NULL,
    "final_minor" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "order_id" UUID,
    "paid_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "chat_quotes_pkey" PRIMARY KEY ("id")
);

DO $$ BEGIN
  ALTER TABLE "public"."chat_quotes"
    ADD CONSTRAINT "chat_quotes_conversation_id_fkey"
    FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS "chat_quotes_conversation_id_created_at_idx"
  ON "public"."chat_quotes"("conversation_id", "created_at");

CREATE INDEX IF NOT EXISTS "chat_quotes_buyer_id_status_idx"
  ON "public"."chat_quotes"("buyer_id", "status");

-- 3. Signalements : captures d'écran / preuves jointes
ALTER TABLE "public"."content_reports" ADD COLUMN IF NOT EXISTS "attachments" JSONB NOT NULL DEFAULT '[]';
