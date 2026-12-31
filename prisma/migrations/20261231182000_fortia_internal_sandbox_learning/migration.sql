-- Internal test learning never creates production progression or certificates.
CREATE TABLE IF NOT EXISTS fortia_sandbox_lesson_progress (
 payment_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
 lesson_id uuid NOT NULL REFERENCES course_lessons(id) ON DELETE CASCADE,
 completed_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(payment_id,lesson_id)
);
CREATE TABLE IF NOT EXISTS fortia_sandbox_quiz_attempts (
 id text PRIMARY KEY,
 course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 payment_id uuid NOT NULL REFERENCES payment_transactions(id) ON DELETE CASCADE,
 score integer NOT NULL,
 total integer NOT NULL,
 passed boolean NOT NULL,
 answers jsonb NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(score >= 0 AND total > 0 AND score <= total)
);
CREATE INDEX IF NOT EXISTS fortia_sandbox_quiz_payment_idx ON fortia_sandbox_quiz_attempts(payment_id);
ALTER TABLE fortia_sandbox_lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE fortia_sandbox_quiz_attempts ENABLE ROW LEVEL SECURITY;
DO $$ BEGIN
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='anon') THEN
   REVOKE ALL ON fortia_sandbox_lesson_progress,fortia_sandbox_quiz_attempts FROM anon;
 END IF;
 IF EXISTS (SELECT FROM pg_roles WHERE rolname='authenticated') THEN
   REVOKE ALL ON fortia_sandbox_lesson_progress,fortia_sandbox_quiz_attempts FROM authenticated;
 END IF;
END $$;
REVOKE ALL ON fortia_sandbox_lesson_progress,fortia_sandbox_quiz_attempts FROM PUBLIC;
