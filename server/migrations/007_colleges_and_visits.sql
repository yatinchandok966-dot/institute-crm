-- Migration 007: Partner Colleges & College Visits Tracking
-- Supports Education & Admissions Management (/colleges) in Admin Panel

BEGIN;

CREATE TABLE IF NOT EXISTS partner_colleges (
  id SERIAL PRIMARY KEY,
  name VARCHAR(180) NOT NULL,
  code VARCHAR(50),
  college_type VARCHAR(60) NOT NULL DEFAULT 'Engineering',
  city VARCHAR(100),
  state VARCHAR(100),
  address TEXT,
  contact_person VARCHAR(120),
  contact_designation VARCHAR(100),
  contact_phone VARCHAR(30),
  contact_email VARCHAR(150),
  website VARCHAR(200),
  partnership_status VARCHAR(40) NOT NULL DEFAULT 'Active',
  mou_signed_date DATE,
  student_strength INT DEFAULT 0,
  assigned_coordinator VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  notes TEXT,
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS college_visits (
  id SERIAL PRIMARY KEY,
  college_id INT NOT NULL REFERENCES partner_colleges(id) ON DELETE CASCADE,
  visit_title VARCHAR(180) NOT NULL,
  visit_type VARCHAR(60) NOT NULL DEFAULT 'Seminar / Workshop',
  visit_date DATE NOT NULL,
  visit_time VARCHAR(40),
  visitor_name VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
  target_course VARCHAR(150),
  status VARCHAR(30) NOT NULL DEFAULT 'Scheduled',
  expected_students INT DEFAULT 0,
  leads_generated INT DEFAULT 0,
  outcome_notes TEXT,
  next_follow_up_date DATE,
  created_by INT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_college_visits_college_date
  ON college_visits(college_id, visit_date DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_college_visits_status_date
  ON college_visits(status, visit_date ASC);

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app_user') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON partner_colleges, college_visits TO crm_app_user;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO crm_app_user;
  END IF;
END
$$;

COMMIT;
