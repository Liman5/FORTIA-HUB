-- ============================================================
-- FORTIA HUB — Chat universel : conversations formation OU produit
-- + présence (en ligne / vu à ...)
-- Migration NON DESTRUCTIVE : aucune donnée supprimée ni réinitialisée.
-- ============================================================

-- 1. Une conversation peut désormais porter sur un PRODUIT numérique :
--    course_id devient facultatif et product_id est ajouté.
ALTER TABLE "public"."conversations" ALTER COLUMN "course_id" DROP NOT NULL;

ALTER TABLE "public"."conversations" ADD COLUMN IF NOT EXISTS "product_id" UUID;

DO $$ BEGIN
  ALTER TABLE "public"."conversations"
    ADD CONSTRAINT "conversations_product_id_fkey"
    FOREIGN KEY ("product_id") REFERENCES "public"."products"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Une seule conversation par (produit, apprenant, vendeur) : aucun doublon.
CREATE UNIQUE INDEX IF NOT EXISTS "conversations_product_id_learner_id_instructor_id_key"
  ON "public"."conversations"("product_id", "learner_id", "instructor_id");

CREATE INDEX IF NOT EXISTS "conversations_product_id_idx"
  ON "public"."conversations"("product_id");

-- 2. Présence : dernière activité de l'utilisateur (en ligne / vu à ...).
ALTER TABLE "public"."users" ADD COLUMN IF NOT EXISTS "last_active_at" TIMESTAMP(3);

CREATE INDEX IF NOT EXISTS "users_last_active_at_idx"
  ON "public"."users"("last_active_at");
