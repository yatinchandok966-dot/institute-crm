-- =========================================================
-- PostgreSQL Schema for Institute CRM (Courses & Academy)
-- =========================================================

-- Enable UUID extension if needed
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. Users / Staff Table
CREATE TABLE IF NOT EXISTS users (
    id SERIAL PRIMARY KEY,
    name VARCHAR(100) NOT NULL,
    email VARCHAR(150) UNIQUE NOT NULL,
    role VARCHAR(50) DEFAULT 'counselor', -- 'admin', 'counselor', 'instructor', 'accountant'
    phone VARCHAR(20),
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 2. Courses Table
CREATE TABLE IF NOT EXISTS courses (
    id SERIAL PRIMARY KEY,
    name VARCHAR(150) NOT NULL,
    code VARCHAR(30) UNIQUE NOT NULL,
    category VARCHAR(100) NOT NULL, -- e.g. 'Software Dev', 'Data Science', 'Design', 'Marketing'
    duration_weeks INT NOT NULL,
    fee_amount NUMERIC(10, 2) NOT NULL,
    description TEXT,
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 3. Batches Table
CREATE TABLE IF NOT EXISTS batches (
    id SERIAL PRIMARY KEY,
    batch_name VARCHAR(120) NOT NULL,
    course_id INT REFERENCES courses(id) ON DELETE CASCADE,
    instructor_name VARCHAR(120) NOT NULL,
    start_date DATE NOT NULL,
    end_date DATE,
    schedule_time VARCHAR(100) NOT NULL, -- e.g. 'Mon-Fri 10:00 AM - 12:00 PM'
    mode VARCHAR(30) DEFAULT 'hybrid', -- 'offline', 'online', 'hybrid'
    max_capacity INT DEFAULT 30,
    current_enrolled INT DEFAULT 0,
    status VARCHAR(30) DEFAULT 'upcoming', -- 'upcoming', 'ongoing', 'completed'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE batches ADD COLUMN IF NOT EXISTS batch_code VARCHAR(50);
ALTER TABLE batches ADD COLUMN IF NOT EXISTS working_days VARCHAR(100);
ALTER TABLE batches ADD COLUMN IF NOT EXISTS trainer_id INT REFERENCES trainers(id) ON DELETE SET NULL;
ALTER TABLE batches ADD COLUMN IF NOT EXISTS room VARCHAR(100);
ALTER TABLE batches ADD COLUMN IF NOT EXISTS rescheduled_sessions JSONB DEFAULT '[]'::jsonb;

-- 4. Leads / Inquiries Table
CREATE TABLE IF NOT EXISTS leads (
    id SERIAL PRIMARY KEY,
    full_name VARCHAR(120) NOT NULL,
    phone VARCHAR(25) NOT NULL,
    email VARCHAR(150),
    city VARCHAR(100),
    qualification VARCHAR(100),
    college_university VARCHAR(150),
    interested_course VARCHAR(150),
    lead_source VARCHAR(50) DEFAULT 'Website', -- 'Website', 'Facebook', 'Instagram', 'LinkedIn', 'Google Ads', 'Referral', 'Walk-in', 'Phone Call'
    assigned_counsellor VARCHAR(100) DEFAULT 'Pooja Verma',
    lead_status VARCHAR(50) DEFAULT 'New', -- 'New', 'Contacted', 'Counselling Scheduled', 'Interested', 'Follow-up Required', 'Converted / Lost'
    priority VARCHAR(20) DEFAULT 'Warm', -- 'Hot', 'Warm', 'Cold'
    next_follow_up_date TIMESTAMP WITH TIME ZONE,
    notes TEXT,
    priority_updated_at TIMESTAMP WITH TIME ZONE,
    created_date DATE DEFAULT CURRENT_DATE,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Lead Notes History
CREATE TABLE IF NOT EXISTS lead_notes (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    note_text TEXT NOT NULL,
    author VARCHAR(100) NOT NULL,
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- Lead Call Logs & Telephonic History
CREATE TABLE IF NOT EXISTS lead_call_history (
    id SERIAL PRIMARY KEY,
    lead_id INT REFERENCES leads(id) ON DELETE CASCADE,
    call_outcome VARCHAR(80) NOT NULL, -- e.g. 'Connected - Interested', 'Counselling Scheduled', etc.
    duration VARCHAR(30) DEFAULT '2m 00s',
    remarks TEXT,
    counselor VARCHAR(100) NOT NULL,
    call_time TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 5. Students Table
CREATE TABLE IF NOT EXISTS students (
    id SERIAL PRIMARY KEY,
    student_id_code VARCHAR(50) UNIQUE NOT NULL,
    first_name VARCHAR(80) NOT NULL,
    last_name VARCHAR(80),
    email VARCHAR(150) UNIQUE NOT NULL,
    phone VARCHAR(25) NOT NULL,
    guardian_name VARCHAR(100),
    guardian_phone VARCHAR(25),
    address TEXT,
    date_of_birth DATE,
    gender VARCHAR(20),
    qualification VARCHAR(100),
    college VARCHAR(150),
    passing_year VARCHAR(10),
    admission_no VARCHAR(50),
    enrollment_status VARCHAR(30) DEFAULT 'Active', -- 'Active', 'Completed', 'Dropped'
    created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
);

-- 6. Enrollments Table
CREATE TABLE IF NOT EXISTS enrollments (
    id SERIAL PRIMARY KEY,
    student_id INT REFERENCES students(id) ON DELETE CASCADE,
    course_id INT REFERENCES courses(id) ON DELETE RESTRICT,
    batch_id INT REFERENCES batches(id) ON DELETE SET NULL,
    total_fee NUMERIC(10, 2) NOT NULL,
    discount NUMERIC(10, 2) DEFAULT 0.00,
    paid_fee NUMERIC(10, 2) DEFAULT 0.00,
    due_fee NUMERIC(10, 2) GENERATED ALWAYS AS (total_fee - discount - paid_fee) STORED,
    enrollment_date DATE DEFAULT CURRENT_DATE,
    status VARCHAR(30) DEFAULT 'Enrolled' -- 'Enrolled', 'Fee Pending', 'Completed'
);

-- 7. Fee Payments Table
CREATE TABLE IF NOT EXISTS fee_payments (
    id SERIAL PRIMARY KEY,
    enrollment_id INT REFERENCES enrollments(id) ON DELETE CASCADE,
    receipt_no VARCHAR(50) UNIQUE NOT NULL,
    amount NUMERIC(10, 2) NOT NULL,
    payment_mode VARCHAR(40) NOT NULL, -- 'UPI', 'Cash', 'Credit Card', 'Bank Transfer'
    payment_date TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP,
    received_by VARCHAR(100),
    notes TEXT
);

-- 8. Dedicated Lead Timeline Profiles & Messages
CREATE TABLE IF NOT EXISTS lead_timeline_profiles (
    lead_id INT PRIMARY KEY REFERENCES leads(id) ON DELETE CASCADE,
    lead_name VARCHAR(120),
    urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
    category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
    communication_channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
    last_subject VARCHAR(255),
    last_message TEXT,
    mail_sender_key VARCHAR(80),
    mail_from_name VARCHAR(120),
    mail_from_email VARCHAR(150),
    mail_to_name VARCHAR(120),
    mail_to_email VARCHAR(150),
    mail_template_id VARCHAR(40) DEFAULT 'demo',
    updated_by VARCHAR(100),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lead_timeline_messages (
    id SERIAL PRIMARY KEY,
    lead_id INT NOT NULL REFERENCES leads(id) ON DELETE CASCADE,
    direction VARCHAR(20) NOT NULL DEFAULT 'sent',
    channel VARCHAR(50) NOT NULL DEFAULT 'WhatsApp',
    subject VARCHAR(255),
    message TEXT NOT NULL,
    category VARCHAR(80) NOT NULL DEFAULT 'Course Inquiry',
    urgency VARCHAR(40) NOT NULL DEFAULT 'Medium',
    sender_name VARCHAR(120),
    sender_email VARCHAR(150),
    recipient_name VARCHAR(120),
    recipient_email VARCHAR(150),
    template_id VARCHAR(40),
    email_delivered BOOLEAN NOT NULL DEFAULT FALSE,
    delivery_provider VARCHAR(40),
    delivery_message_id VARCHAR(255),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_lead_timeline_messages_lead_id
    ON lead_timeline_messages(lead_id, created_at DESC, id DESC);

-- 9. Superadmin Social Media Integrations
CREATE TABLE IF NOT EXISTS social_integrations (
    id SERIAL PRIMARY KEY,
    platform VARCHAR(30) UNIQUE NOT NULL,
    display_name VARCHAR(100) NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT FALSE,
    account_name VARCHAR(160),
    account_id VARCHAR(120),
    business_id VARCHAR(120),
    phone_or_handle VARCHAR(120),
    access_token_enc TEXT,
    webhook_verify_token_enc TEXT,
    app_secret_enc TEXT,
    auto_create_lead BOOLEAN NOT NULL DEFAULT TRUE,
    default_course VARCHAR(150),
    default_assignee VARCHAR(120) NOT NULL DEFAULT 'Admissions Desk',
    default_priority VARCHAR(20) NOT NULL DEFAULT 'Warm',
    sync_messages_to_timeline BOOLEAN NOT NULL DEFAULT TRUE,
    settings_json JSONB NOT NULL DEFAULT '{}'::jsonb,
    connection_status VARCHAR(40) NOT NULL DEFAULT 'Not Configured',
    last_tested_at TIMESTAMPTZ,
    last_webhook_at TIMESTAMPTZ,
    last_error TEXT,
    updated_by INT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS social_integration_logs (
    id SERIAL PRIMARY KEY,
    platform VARCHAR(30) NOT NULL,
    event_type VARCHAR(50) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'success',
    summary TEXT NOT NULL,
    lead_id INT REFERENCES leads(id) ON DELETE SET NULL,
    payload_preview JSONB,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_social_integration_logs_platform_created
    ON social_integration_logs(platform, created_at DESC, id DESC);

-- 10. Partner Colleges & College Visits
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

-- 11. Email History & Password Reset Tokens
CREATE TABLE IF NOT EXISTS email_history (
    id BIGSERIAL PRIMARY KEY,
    email_type VARCHAR(50) NOT NULL DEFAULT 'transactional',
    recipient_email VARCHAR(150) NOT NULL,
    recipient_name VARCHAR(150),
    subject VARCHAR(255) NOT NULL,
    status VARCHAR(30) NOT NULL,
    provider VARCHAR(40) NOT NULL DEFAULT 'brevo',
    message_id VARCHAR(255),
    error_details TEXT,
    related_entity_type VARCHAR(50),
    related_entity_id VARCHAR(80),
    event_key VARCHAR(180),
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_email_history_recipient_created
    ON email_history(recipient_email, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_history_created_at
    ON email_history(created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_email_history_event_key
    ON email_history(event_key)
    WHERE event_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS password_reset_tokens (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id INT NOT NULL REFERENCES crm_users(id) ON DELETE CASCADE,
    token_hash TEXT UNIQUE NOT NULL,
    expires_at TIMESTAMPTZ NOT NULL,
    used_at TIMESTAMPTZ,
    requested_ip INET,
    created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_user_id
    ON password_reset_tokens(user_id, expires_at DESC);

-- =========================================================
-- Sample Seed Data
-- =========================================================

INSERT INTO courses (name, code, category, duration_weeks, fee_amount, description)
VALUES 
    ('Full Stack Web Development (MERN)', 'FSWD-101', 'Software Development', 16, 45000.00, 'Master modern full-stack web applications with React, Node.js, and MongoDB/PostgreSQL.'),
    ('Data Science & Machine Learning with Python', 'DSML-201', 'Data & AI', 20, 55000.00, 'Python, Pandas, Scikit-learn, PyTorch, and hands-on LLM engineering.'),
    ('UI/UX Design Masterclass', 'UIUX-301', 'Design', 12, 35000.00, 'Figma, wireframing, design systems, usability testing, and portfolio creation.'),
    ('Digital Marketing & Growth Hacking', 'DM-401', 'Marketing', 10, 28000.00, 'SEO, Meta & Google Ads, analytics, content strategy, and performance marketing.'),
    ('Cyber Security & Ethical Hacking', 'SEC-501', 'Cyber Security', 18, 50000.00, 'Network security, penetration testing, CEH syllabus, and vulnerability assessment.')
ON CONFLICT (code) DO NOTHING;

INSERT INTO batches (batch_name, course_id, instructor_name, start_date, end_date, schedule_time, mode, max_capacity, current_enrolled, status)
VALUES
    ('FSWD Morning Batch (M26)', 1, 'Prof. Alex Rivera', CURRENT_DATE + INTERVAL '5 days', CURRENT_DATE + INTERVAL '120 days', 'Mon-Fri 09:00 AM - 11:30 AM', 'hybrid', 25, 19, 'upcoming'),
    ('Data Science Weekend Batch', 2, 'Dr. Sunita Sharma', CURRENT_DATE + INTERVAL '12 days', CURRENT_DATE + INTERVAL '150 days', 'Sat-Sun 10:00 AM - 02:00 PM', 'online', 30, 24, 'upcoming'),
    ('UI/UX Evening Cohort (U4)', 3, 'Vikram Mehta', CURRENT_DATE - INTERVAL '15 days', CURRENT_DATE + INTERVAL '75 days', 'Mon-Wed-Fri 06:30 PM - 08:30 PM', 'offline', 20, 18, 'ongoing'),
    ('Cyber Security Sprint Batch', 5, 'Rohan Kapoor', CURRENT_DATE + INTERVAL '20 days', CURRENT_DATE + INTERVAL '140 days', 'Tue-Thu-Sat 03:00 PM - 05:30 PM', 'hybrid', 20, 11, 'upcoming');

INSERT INTO leads (first_name, last_name, phone, email, interested_course_id, source, status, assigned_counselor, next_follow_up, notes)
VALUES
    ('Riya', 'Kapoor', '+91 98765 43210', 'riya.k@example.com', 1, 'Website', 'Demo Booked', 'Pooja Verma', CURRENT_DATE + INTERVAL '1 day', 'Attending Saturday demo class for MERN.'),
    ('Aman', 'Verma', '+91 98111 22334', 'aman.v@example.com', 2, 'Instagram', 'Follow-up', 'Pooja Verma', CURRENT_DATE, 'Interested in weekend Python batch; waiting for fee discount approval.'),
    ('Neha', 'Deshmukh', '+91 97234 56789', 'neha.d@example.com', 3, 'Walk-in', 'New', 'Karan Singhania', CURRENT_DATE + INTERVAL '2 days', 'Walked into the campus today. Inquired about portfolio support.'),
    ('Dev', 'Patel', '+91 99887 76655', 'dev.p@example.com', 1, 'Referral', 'Converted', 'Karan Singhania', NULL, 'Enrolled into FSWD Morning Batch.'),
    ('Siddharth', 'Joshi', '+91 91234 09876', 'sid.j@example.com', 5, 'Google Ad', 'Contacted', 'Pooja Verma', CURRENT_DATE + INTERVAL '3 days', 'Engineering 3rd year student exploring Ethical Hacking certification.');
