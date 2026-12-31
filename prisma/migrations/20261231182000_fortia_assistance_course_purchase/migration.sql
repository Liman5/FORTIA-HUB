-- A paid self-paced course complaint is a private assistance case, not a Protection
-- dispute or a financial instruction. Preserve the verified purchase reference even
-- after entitlement revocation; creation verifies exact ownership server-side.
ALTER TABLE fortia_assistance_cases
  ADD COLUMN IF NOT EXISTS purchase_course_id TEXT,
  ADD COLUMN IF NOT EXISTS purchase_order_id TEXT;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='fortia_assistance_cases'::regclass AND conname='fortia_assistance_purchase_pair_check') THEN
    ALTER TABLE fortia_assistance_cases ADD CONSTRAINT fortia_assistance_purchase_pair_check CHECK (
      (purchase_course_id IS NULL AND purchase_order_id IS NULL) OR
      (purchase_course_id IS NOT NULL AND purchase_order_id IS NOT NULL AND category='training' AND enrollment_id IS NULL)
    );
  END IF;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS fortia_assistance_open_purchase_issue_idx
  ON fortia_assistance_cases(owner_id,purchase_course_id,purchase_order_id)
  WHERE purchase_course_id IS NOT NULL AND status='open';
