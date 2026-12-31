-- Private test accounting only: no changes to any real payment, wallet or payout table.
CREATE TABLE IF NOT EXISTS fortia_sandbox_payment_attestations (
  payment_id TEXT PRIMARY KEY,
  order_id TEXT NOT NULL,
  proof_hash TEXT NOT NULL CHECK(length(proof_hash)=64),
  admin_id TEXT NOT NULL,
  reason TEXT NOT NULL CHECK(length(reason) BETWEEN 10 AND 500),
  sandbox BOOLEAN NOT NULL DEFAULT true CHECK(sandbox),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS fortia_sandbox_payouts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  currency TEXT NOT NULL CHECK(currency IN ('USD','XOF')),
  amount_minor BIGINT NOT NULL CHECK(amount_minor>0 AND amount_minor<=100000000),
  destination TEXT NOT NULL CHECK(length(destination) BETWEEN 2 AND 80),
  sandbox BOOLEAN NOT NULL DEFAULT true CHECK(sandbox),
  status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','simulated_paid','rejected')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_at TIMESTAMPTZ,
  reviewed_by TEXT,
  review_reason TEXT,
  UNIQUE(user_id,request_id),
  CHECK((status='pending' AND reviewed_at IS NULL AND reviewed_by IS NULL AND review_reason IS NULL) OR
        (status<>'pending' AND reviewed_at IS NOT NULL AND reviewed_by IS NOT NULL AND review_reason IS NOT NULL AND length(review_reason) BETWEEN 3 AND 500))
);
CREATE INDEX IF NOT EXISTS fortia_sandbox_payout_owner_idx ON fortia_sandbox_payouts(user_id,currency);
CREATE INDEX IF NOT EXISTS fortia_sandbox_payout_status_idx ON fortia_sandbox_payouts(status,requested_at);
ALTER TABLE fortia_sandbox_payment_attestations ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_sandbox_payouts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fortia_sandbox_payment_attestations,fortia_sandbox_payouts FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname=r) THEN
  EXECUTE format('REVOKE ALL ON fortia_sandbox_payment_attestations,fortia_sandbox_payouts FROM %I',r);
 END IF;
END LOOP; END $$;

CREATE OR REPLACE FUNCTION fortia_sandbox_wallet_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Sandbox audit is immutable'; END IF;
 IF TG_TABLE_NAME='fortia_sandbox_payment_attestations' THEN RAISE EXCEPTION 'Sandbox attestation is immutable'; END IF;
 IF OLD.status<>'pending' OR NEW.status='pending' OR NEW.id<>OLD.id OR NEW.user_id<>OLD.user_id
   OR NEW.request_id<>OLD.request_id OR NEW.currency<>OLD.currency OR NEW.amount_minor<>OLD.amount_minor
   OR NEW.destination<>OLD.destination OR NEW.requested_at<>OLD.requested_at OR NEW.sandbox<>OLD.sandbox
 THEN RAISE EXCEPTION 'Invalid sandbox payout transition'; END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS fortia_sandbox_attestation_immutable ON fortia_sandbox_payment_attestations;
CREATE TRIGGER fortia_sandbox_attestation_immutable BEFORE UPDATE OR DELETE ON fortia_sandbox_payment_attestations
FOR EACH ROW EXECUTE FUNCTION fortia_sandbox_wallet_immutable();
DROP TRIGGER IF EXISTS fortia_sandbox_payout_immutable ON fortia_sandbox_payouts;
CREATE TRIGGER fortia_sandbox_payout_immutable BEFORE UPDATE OR DELETE ON fortia_sandbox_payouts
FOR EACH ROW EXECUTE FUNCTION fortia_sandbox_wallet_immutable();
