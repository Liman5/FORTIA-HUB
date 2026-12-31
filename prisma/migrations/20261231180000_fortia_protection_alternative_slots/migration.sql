-- One course can present multiple alternative recurring programs of the same
-- delivery mode. Stable offer IDs, versions, FK references, snapshots and
-- enrollment/ledger immutability remain unchanged. No existing row modified.
ALTER TABLE public.fortia_protection_offers
  DROP CONSTRAINT IF EXISTS fortia_protection_offers_course_id_mode_key;
CREATE INDEX IF NOT EXISTS protection_offers_course_mode_idx
  ON public.fortia_protection_offers(course_id,mode,id);
