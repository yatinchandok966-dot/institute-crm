-- 012_student_requests.sql
-- Student Requests & Responses table

CREATE TABLE IF NOT EXISTS student_requests (
  id SERIAL PRIMARY KEY,
  request_code VARCHAR(50) NOT NULL UNIQUE,
  student_id INT NOT NULL REFERENCES students(id) ON DELETE CASCADE,
  category VARCHAR(80) NOT NULL CHECK (
    category IN (
      'Batch Change',
      'Course Change',
      'Dropout',
      'Timetable Rescheduling',
      'Profile Correction',
      'Fee-related Query',
      'General Query'
    )
  ),
  subject VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  attachments JSONB NOT NULL DEFAULT '[]'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'Pending' CHECK (
    status IN ('Pending', 'Under Review', 'Approved', 'Rejected', 'Resolved')
  ),
  admin_response TEXT,
  admin_remarks TEXT,
  reviewed_by INT REFERENCES crm_users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  resolved_at TIMESTAMPTZ,
  status_history JSONB NOT NULL DEFAULT '[]'::jsonb,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_requests_student
  ON student_requests(student_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_requests_status
  ON student_requests(status, created_at DESC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT, UPDATE ON student_requests TO crm_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
  END IF;
END
$$;
