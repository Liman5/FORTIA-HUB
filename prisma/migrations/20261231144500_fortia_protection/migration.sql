-- Additive, gated Fortia Protection pilot. Sandbox records are deliberately
-- disconnected from live payments, entitlement ledger and withdrawable funds.
CREATE TABLE IF NOT EXISTS fortia_protection_offers (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('live','hybrid')),
  version INTEGER NOT NULL CHECK (version > 0),
  active BOOLEAN NOT NULL,
  details JSONB NOT NULL CHECK (jsonb_typeof(details) = 'object'),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (course_id, mode)
);
CREATE INDEX IF NOT EXISTS protection_offers_course_idx ON fortia_protection_offers(course_id);
CREATE TABLE IF NOT EXISTS fortia_protection_enrollments (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  learner_id TEXT NOT NULL,
  teacher_id TEXT NOT NULL,
  offer_id TEXT NOT NULL REFERENCES fortia_protection_offers(id) ON DELETE RESTRICT,
  offer_version INTEGER NOT NULL CHECK (offer_version > 0),
  snapshot JSONB NOT NULL CHECK (jsonb_typeof(snapshot) = 'object'),
  sessions JSONB NOT NULL CHECK (jsonb_typeof(sessions) = 'array' AND jsonb_array_length(sessions) BETWEEN 2 AND 100),
  installments JSONB NOT NULL CHECK (jsonb_typeof(installments) = 'array' AND jsonb_array_length(installments) = 2),
  status TEXT NOT NULL CHECK (status IN ('awaiting_payment','active','completed','disputed','cancelled','reassignment_pending')),
  dispute JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (teacher_id <> learner_id),
  CHECK (dispute IS NULL OR jsonb_typeof(dispute) = 'object')
);
-- One active or completed protected enrollment per learner/course; cancelled
-- orders remain independently auditable (and permit a future purchase).
CREATE UNIQUE INDEX IF NOT EXISTS protection_enrollments_active_unique
  ON fortia_protection_enrollments(learner_id,course_id) WHERE status <> 'cancelled';
CREATE INDEX IF NOT EXISTS protection_enrollments_teacher_idx ON fortia_protection_enrollments(teacher_id,updated_at DESC);
CREATE INDEX IF NOT EXISTS protection_enrollments_status_idx ON fortia_protection_enrollments(status,updated_at DESC);
CREATE TABLE IF NOT EXISTS fortia_protection_events (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES fortia_protection_enrollments(id) ON DELETE RESTRICT,
  actor TEXT NOT NULL,
  action TEXT NOT NULL,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS protection_events_enrollment_idx ON fortia_protection_events(enrollment_id,created_at);
CREATE TABLE IF NOT EXISTS fortia_protection_ledger (
  id TEXT PRIMARY KEY,
  enrollment_id TEXT NOT NULL REFERENCES fortia_protection_enrollments(id) ON DELETE RESTRICT,
  installment INTEGER NOT NULL CHECK (installment IN (1,2)),
  kind TEXT NOT NULL CHECK (kind IN ('reserve','release','refund')),
  amount_fcfa INTEGER NOT NULL CHECK (amount_fcfa > 0),
  fee_fcfa INTEGER NOT NULL DEFAULT 0 CHECK (fee_fcfa >= 0 AND fee_fcfa <= amount_fcfa),
  beneficiary TEXT,
  sandbox BOOLEAN NOT NULL DEFAULT true CHECK (sandbox),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((kind = 'release' AND beneficiary IS NOT NULL) OR (kind <> 'release' AND beneficiary IS NULL AND fee_fcfa = 0))
);
CREATE INDEX IF NOT EXISTS protection_ledger_enrollment_idx ON fortia_protection_ledger(enrollment_id,installment);
CREATE OR REPLACE FUNCTION fortia_protection_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Fortia Protection history is immutable'; END IF;
  IF TG_TABLE_NAME = 'fortia_protection_enrollments' THEN
    IF NEW.id <> OLD.id OR NEW.learner_id <> OLD.learner_id OR NEW.course_id <> OLD.course_id
       OR NEW.offer_id <> OLD.offer_id OR NEW.offer_version <> OLD.offer_version OR NEW.snapshot <> OLD.snapshot
       OR NEW.created_at <> OLD.created_at
       OR NEW.installments->0->>'amountFcfa' IS DISTINCT FROM OLD.installments->0->>'amountFcfa'
       OR NEW.installments->1->>'amountFcfa' IS DISTINCT FROM OLD.installments->1->>'amountFcfa' THEN RAISE EXCEPTION 'Fortia Protection purchase terms are immutable'; END IF;
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'Fortia Protection history is immutable';
END $$;
DROP TRIGGER IF EXISTS protection_enrollment_immutable ON fortia_protection_enrollments;
CREATE TRIGGER protection_enrollment_immutable BEFORE UPDATE OR DELETE ON fortia_protection_enrollments
  FOR EACH ROW EXECUTE FUNCTION fortia_protection_immutable();
DROP TRIGGER IF EXISTS protection_ledger_immutable ON fortia_protection_ledger;
CREATE TRIGGER protection_ledger_immutable BEFORE UPDATE OR DELETE ON fortia_protection_ledger
  FOR EACH ROW EXECUTE FUNCTION fortia_protection_immutable();
DROP TRIGGER IF EXISTS protection_events_immutable ON fortia_protection_events;
CREATE TRIGGER protection_events_immutable BEFORE UPDATE OR DELETE ON fortia_protection_events
  FOR EACH ROW EXECUTE FUNCTION fortia_protection_immutable();
-- Enforce conservation even if a future caller writes ledger rows directly.
CREATE OR REPLACE FUNCTION fortia_protection_ledger_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE held BIGINT; disposed BIGINT; price INTEGER; target JSONB;
BEGIN
  SELECT installments -> (NEW.installment-1) INTO target
    FROM fortia_protection_enrollments WHERE id = NEW.enrollment_id FOR UPDATE;
  price := (target->>'amountFcfa')::INTEGER;
  SELECT COALESCE(sum(amount_fcfa) FILTER (WHERE kind='reserve'),0),
         COALESCE(sum(amount_fcfa) FILTER (WHERE kind<>'reserve'),0)
    INTO held,disposed FROM fortia_protection_ledger WHERE enrollment_id=NEW.enrollment_id AND installment=NEW.installment;
  IF NEW.kind='reserve' THEN
    IF held<>0 OR NEW.amount_fcfa<>price THEN RAISE EXCEPTION 'Invalid duplicate or incorrect reserve'; END IF;
  ELSE
    IF held<>price OR disposed+NEW.amount_fcfa>held THEN RAISE EXCEPTION 'Fortia Protection funds exceeded'; END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protection_ledger_limit ON fortia_protection_ledger;
CREATE TRIGGER protection_ledger_limit BEFORE INSERT ON fortia_protection_ledger
  FOR EACH ROW EXECUTE FUNCTION fortia_protection_ledger_limit();
ALTER TABLE fortia_protection_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_protection_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_protection_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_protection_ledger ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fortia_protection_offers,fortia_protection_enrollments,fortia_protection_events,fortia_protection_ledger FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
  FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
      EXECUTE format('REVOKE ALL ON fortia_protection_offers,fortia_protection_enrollments,fortia_protection_events,fortia_protection_ledger FROM %I',r);
    END IF;
  END LOOP;
END $$;

-- Aggregate accounting is checked against the append-only ledger on every save.
CREATE OR REPLACE FUNCTION fortia_protection_validate_aggregate() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE total INTEGER; i INTEGER; x JSONB; price INTEGER; held BIGINT; released BIGINT; refunded BIGINT; fees BIGINT; st TEXT;
BEGIN
  total := (NEW.snapshot->>'priceFcfa')::INTEGER;
  IF total IS NULL OR total<2 OR total>100000000 THEN RAISE EXCEPTION 'Invalid immutable total'; END IF;
  FOR i IN 1..2 LOOP
    x := NEW.installments -> (i-1);
    price := (x->>'amountFcfa')::INTEGER;
    st := x->>'status';
    IF price IS DISTINCT FROM (CASE WHEN i=1 THEN (total+1)/2 ELSE total/2 END) OR (x->>'number')::INTEGER IS DISTINCT FROM i
      THEN RAISE EXCEPTION 'Incorrect immutable installment'; END IF;
    SELECT COALESCE(sum(amount_fcfa) FILTER (WHERE kind='reserve'),0),
      COALESCE(sum(amount_fcfa) FILTER (WHERE kind='release'),0),
      COALESCE(sum(amount_fcfa) FILTER (WHERE kind='refund'),0),COALESCE(sum(fee_fcfa),0)
      INTO held,released,refunded,fees FROM fortia_protection_ledger WHERE enrollment_id=NEW.id AND installment=i;
    IF released IS DISTINCT FROM (x->>'releasedFcfa')::BIGINT OR refunded IS DISTINCT FROM (x->>'refundedFcfa')::BIGINT OR fees IS DISTINCT FROM (x->>'feeFcfa')::BIGINT OR fees>released
      THEN RAISE EXCEPTION 'Ledger and aggregate do not reconcile'; END IF;
    IF NOT (CASE st WHEN 'unpaid' THEN held=0 AND released=0 AND refunded=0
       WHEN 'reserved' THEN held=price AND released=0 AND refunded=0
       WHEN 'released' THEN held=price AND released=price AND refunded=0
       WHEN 'refunded' THEN held=price AND refunded=price AND released=0
       WHEN 'settled' THEN held=price AND released>0 AND refunded>0 AND released+refunded=price
       ELSE false END) THEN RAISE EXCEPTION 'Installment in inconsistent state'; END IF;
  END LOOP;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS protection_enrollment_validate ON fortia_protection_enrollments;
CREATE TRIGGER protection_enrollment_validate BEFORE INSERT OR UPDATE ON fortia_protection_enrollments
  FOR EACH ROW EXECUTE FUNCTION fortia_protection_validate_aggregate();

-- Hybrid sandbox progress is scoped by enrollment, never by the user's legacy
-- course enrollment or actual entitlement. It must not produce real diplomas.
CREATE TABLE IF NOT EXISTS fortia_protection_lesson_progress (
 enrollment_id TEXT NOT NULL REFERENCES fortia_protection_enrollments(id) ON DELETE RESTRICT,
 lesson_id TEXT NOT NULL,
 completed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
 PRIMARY KEY(enrollment_id,lesson_id)
);
CREATE TABLE IF NOT EXISTS fortia_protection_quiz_attempts (
 id TEXT PRIMARY KEY,
 enrollment_id TEXT NOT NULL REFERENCES fortia_protection_enrollments(id) ON DELETE RESTRICT,
 score INTEGER NOT NULL CHECK (score>=0),
 total INTEGER NOT NULL CHECK (total>0 AND score<=total),
 passed BOOLEAN NOT NULL,
 answers JSONB NOT NULL CHECK (jsonb_typeof(answers)='object'),
 created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS protection_quiz_attempts_idx ON fortia_protection_quiz_attempts(enrollment_id,created_at DESC);
ALTER TABLE fortia_protection_lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_protection_quiz_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON fortia_protection_lesson_progress,fortia_protection_quiz_attempts FROM PUBLIC;
DO $$ DECLARE r TEXT; BEGIN
 FOREACH r IN ARRAY ARRAY['anon','authenticated'] LOOP
   IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname=r) THEN
     EXECUTE format('REVOKE ALL ON fortia_protection_lesson_progress,fortia_protection_quiz_attempts FROM %I',r);
   END IF;
 END LOOP;
END $$;

