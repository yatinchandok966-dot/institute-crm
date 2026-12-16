import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import cookieParser from 'cookie-parser';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import {
  sendWhatsAppMessage,
  sendInquiryWelcome,
  sendAdmissionWelcome,
  sendPendingFeeReminder,
  getWhatsAppState,
  logoutWhatsApp
} from './Whatsapp.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const LOCAL_DB_PATH = path.join(__dirname, 'local-db.json');

const { Pool } = pg;
const app = express();
const PORT = process.env.PORT || 5000;
const JWT_SECRET = process.env.JWT_SECRET || 'progressive_careers_super_secret_jwt_key_2026';

let useLocalJson = false;
const pool = new Pool({
  connectionString:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/edupulse_crm',
  connectionTimeoutMillis: 3000
});

// Local JSON Storage Helpers (Offline Backup when Cloud DB is unreachable)
function readLocalDb() {
  try {
    if (fs.existsSync(LOCAL_DB_PATH)) {
      return JSON.parse(fs.readFileSync(LOCAL_DB_PATH, 'utf8'));
    }
  } catch {
    // fallback below
  }
  return {
    courses: [
      { id: 1, name: 'Full Stack Web Development (MERN)', code: 'FSW-101', duration: '4 Months', fee: 18000, mode: 'Offline', description: 'Complete MERN Stack training' },
      { id: 2, name: 'Data Analytics & Power BI', code: 'DA-102', duration: '3 Months', fee: 15000, mode: 'Offline', description: 'Excel, SQL, Power BI & Python' }
    ],
    trainers: [],
    batches: [
      { id: 1, name: 'Morning Batch A', course: 'Full Stack Web Development (MERN)', trainer: 'Faculty', timing: '10:00 AM - 12:00 PM', startDate: '2026-12-01', capacity: 30, status: 'Active' }
    ],
    leads: [],
    admissions: [],
    students: [],
    feeTransactions: [],
    attendance: []
  };
}

function writeLocalDb(data) {
  fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(data, null, 2), 'utf8');
}

// Middleware
app.use(helmet({ contentSecurityPolicy: false }));
app.use(
  cors({
    origin: ['http://localhost:3000', 'http://127.0.0.1:3000'],
    credentials: true
  })
);
app.use(express.json({ limit: '5mb' }));
app.use(cookieParser());

const apiLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  standardHeaders: true,
  legacyHeaders: false
});
app.use('/api/', apiLimiter);

// Auto-create tables if PostgreSQL is online
async function initDatabase() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(150) UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      role VARCHAR(50) DEFAULT 'director',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS courses (
      id SERIAL PRIMARY KEY,
      name VARCHAR(150) NOT NULL,
      code VARCHAR(50),
      duration VARCHAR(80),
      fee NUMERIC(12,2) DEFAULT 0,
      mode VARCHAR(50) DEFAULT 'Offline',
      description TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS trainers (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      email VARCHAR(150),
      phone VARCHAR(30),
      specialization VARCHAR(150),
      status VARCHAR(40) DEFAULT 'Active',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS batches (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      course VARCHAR(150),
      trainer VARCHAR(120),
      timing VARCHAR(100),
      start_date VARCHAR(50),
      capacity INT DEFAULT 30,
      enrolled INT DEFAULT 0,
      status VARCHAR(40) DEFAULT 'Active',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS leads (
      id SERIAL PRIMARY KEY,
      name VARCHAR(120) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      email VARCHAR(150),
      qualification VARCHAR(100),
      college VARCHAR(150),
      course VARCHAR(150),
      source VARCHAR(80) DEFAULT 'Website',
      counsellor VARCHAR(120) DEFAULT 'Unassigned',
      status VARCHAR(50) DEFAULT 'New',
      priority VARCHAR(30) DEFAULT 'Warm',
      next_followup VARCHAR(80),
      notes TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS admissions (
      id SERIAL PRIMARY KEY,
      admission_no VARCHAR(60) UNIQUE NOT NULL,
      student_name VARCHAR(120) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      email VARCHAR(150),
      course VARCHAR(150),
      batch VARCHAR(120),
      total_fee NUMERIC(12,2) DEFAULT 0,
      paid_fee NUMERIC(12,2) DEFAULT 0,
      due_fee NUMERIC(12,2) DEFAULT 0,
      payment_mode VARCHAR(50) DEFAULT 'UPI',
      admission_date VARCHAR(50),
      status VARCHAR(40) DEFAULT 'Confirmed',
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS students (
      id SERIAL PRIMARY KEY,
      student_id VARCHAR(60) UNIQUE NOT NULL,
      name VARCHAR(120) NOT NULL,
      phone VARCHAR(30) NOT NULL,
      email VARCHAR(150),
      course VARCHAR(150),
      batch VARCHAR(120),
      total_fee NUMERIC(12,2) DEFAULT 0,
      fee_paid NUMERIC(12,2) DEFAULT 0,
      fee_due NUMERIC(12,2) DEFAULT 0,
      status VARCHAR(40) DEFAULT 'Active',
      joined_date VARCHAR(50),
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS fee_payments (
      id SERIAL PRIMARY KEY,
      receipt_no VARCHAR(60) UNIQUE NOT NULL,
      student_id VARCHAR(60),
      student_name VARCHAR(120) NOT NULL,
      phone VARCHAR(30),
      course VARCHAR(150),
      amount NUMERIC(12,2) NOT NULL,
      payment_mode VARCHAR(50) DEFAULT 'UPI',
      payment_date VARCHAR(50),
      remarks TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS attendance (
      id SERIAL PRIMARY KEY,
      date VARCHAR(40) NOT NULL,
      batch VARCHAR(120),
      student_id VARCHAR(60),
      student_name VARCHAR(120),
      status VARCHAR(30) DEFAULT 'Present',
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM users');
  if (rows[0].count === 0) {
    const hash = await bcrypt.hash('admin123', 10);
    await pool.query(
      `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)`,
      ['Progressive Admin', 'admin@progressivecareers.in', hash, 'director']
    );
  }
}

const mapLead = (r) => ({
  id: r.id,
  name: r.name,
  phone: r.phone,
  email: r.email || '',
  qualification: r.qualification || '',
  college: r.college || '',
  course: r.course || '',
  source: r.source || 'Website',
  counsellor: r.counsellor || 'Unassigned',
  status: r.status || 'New',
  priority: r.priority || 'Warm',
  nextFollowUp: r.next_followup || r.nextFollowUp || '',
  notes: r.notes || '',
  createdAt: r.created_at || r.createdAt || new Date().toISOString()
});

const mapStudent = (r) => ({
  id: r.id,
  studentId: r.student_id || r.studentId,
  name: r.name,
  phone: r.phone,
  email: r.email || '',
  course: r.course || '',
  batch: r.batch || '',
  totalFee: Number(r.total_fee ?? r.totalFee ?? 0),
  feePaid: Number(r.fee_paid ?? r.feePaid ?? 0),
  feeDue: Number(r.fee_due ?? r.feeDue ?? 0),
  status: r.status || 'Active',
  joinedDate: r.joined_date || r.joinedDate || ''
});

// ==================== AUTH ROUTES (LOCAL AUTO-LOGIN) ====================
app.get('/api/auth/csrf', (req, res) => {
  const token = crypto.randomBytes(24).toString('hex');
  res.cookie('csrf_token', token, { httpOnly: false, sameSite: 'lax' });
  res.json({ csrfToken: token });
});

app.post('/api/auth/login', async (req, res) => {
  const { email } = req.body || {};
  const token = jwt.sign(
    { id: 1, email: email || 'admin@progressivecareers.in', name: 'Progressive Admin', role: 'director' },
    JWT_SECRET,
    { expiresIn: '7d' }
  );
  res.cookie('auth_token', token, { httpOnly: true, sameSite: 'lax', maxAge: 7 * 86400000 });
  return res.json({
    success: true,
    user: { id: 1, name: 'Progressive Admin', email: email || 'admin@progressivecareers.in', role: 'director' }
  });
});

app.get('/api/auth/me', (req, res) => {
  return res.json({
    authenticated: true,
    user: {
      id: 1,
      name: 'Progressive Admin',
      email: 'admin@progressivecareers.in',
      role: 'director'
    }
  });
});

app.post('/api/auth/logout', (req, res) => {
  res.clearCookie('auth_token');
  res.json({ success: true });
});

// ==================== HEALTH & DASHBOARD STATS ====================
app.get('/api/health', async (req, res) => {
  res.json({
    ok: true,
    database: {
      connected: true,
      engine: useLocalJson ? 'Local JSON Storage' : 'PostgreSQL'
    }
  });
});

app.get('/api/dashboard/stats', async (req, res) => {
  try {
    if (useLocalJson) {
      const db = readLocalDb();
      return res.json({
        success: true,
        courses: db.courses,
        trainers: db.trainers,
        batches: db.batches,
        recentLeads: db.leads,
        admissions: db.admissions,
        students: db.students,
        feeTransactions: db.feeTransactions,
        revenueTimeline: []
      });
    }

    const [coursesRes, trainersRes, batchesRes, leadsRes, admissionsRes, studentsRes, feesRes] = await Promise.all([
      pool.query('SELECT * FROM courses ORDER BY id DESC'),
      pool.query('SELECT * FROM trainers ORDER BY id DESC'),
      pool.query('SELECT * FROM batches ORDER BY id DESC'),
      pool.query('SELECT * FROM leads ORDER BY id DESC'),
      pool.query('SELECT * FROM admissions ORDER BY id DESC'),
      pool.query('SELECT * FROM students ORDER BY id DESC'),
      pool.query('SELECT * FROM fee_payments ORDER BY id DESC')
    ]);

    res.json({
      success: true,
      courses: coursesRes.rows.map((r) => ({ ...r, fee: Number(r.fee || 0) })),
      trainers: trainersRes.rows,
      batches: batchesRes.rows.map((r) => ({ ...r, startDate: r.start_date })),
      recentLeads: leadsRes.rows.map(mapLead),
      admissions: admissionsRes.rows.map((r) => ({
        id: r.id,
        admissionNo: r.admission_no,
        studentName: r.student_name,
        phone: r.phone,
        email: r.email || '',
        course: r.course || '',
        batch: r.batch || '',
        totalFee: Number(r.total_fee || 0),
        paidFee: Number(r.paid_fee || 0),
        dueFee: Number(r.due_fee || 0),
        paymentMode: r.payment_mode || 'UPI',
        admissionDate: r.admission_date || '',
        status: r.status || 'Confirmed'
      })),
      students: studentsRes.rows.map(mapStudent),
      feeTransactions: feesRes.rows.map((r) => ({
        id: r.id,
        receiptNo: r.receipt_no,
        studentId: r.student_id,
        studentName: r.student_name,
        phone: r.phone || '',
        course: r.course || '',
        amount: Number(r.amount || 0),
        paymentMode: r.payment_mode || 'UPI',
        paymentDate: r.payment_date || '',
        remarks: r.remarks || ''
      })),
      revenueTimeline: []
    });
  } catch (err) {
    res.status(500).json({ success: false, error: err.message });
  }
});

// ==================== WHATSAPP ROUTES ====================
app.get('/api/whatsapp/status', (req, res) => {
  res.json(getWhatsAppState());
});

app.post('/api/whatsapp/send', async (req, res) => {
  const { phone, message } = req.body || {};
  if (!phone || !message) {
    return res.status(400).json({ success: false, error: 'Phone and message are required' });
  }
  const result = await sendWhatsAppMessage(phone, message);
  if (!result.success) return res.status(400).json(result);
  return res.json({ success: true, message: 'Message sent via WhatsApp' });
});

app.post('/api/whatsapp/remind-fee', async (req, res) => {
  const { phone, studentName, course, dueFee } = req.body || {};
  if (!phone || !dueFee) {
    return res.status(400).json({ success: false, error: 'Phone and dueFee are required' });
  }
  const result = await sendPendingFeeReminder(
    phone,
    studentName || 'Student',
    course || 'your course',
    dueFee
  );
  if (!result.success) return res.status(400).json(result);
  return res.json({ success: true, message: 'Pending fee reminder sent' });
});

app.post('/api/whatsapp/logout', async (req, res) => {
  const result = await logoutWhatsApp();
  res.json(result);
});

// ==================== COURSES ====================
app.get('/api/courses', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().courses);
  const { rows } = await pool.query('SELECT * FROM courses ORDER BY id DESC');
  res.json(rows.map((r) => ({ ...r, fee: Number(r.fee || 0) })));
});

app.post('/api/courses', async (req, res) => {
  const { name, code, duration, fee, mode, description } = req.body || {};
  if (useLocalJson) {
    const db = readLocalDb();
    const item = { id: Date.now(), name, code: code || '', duration: duration || '3 Months', fee: Number(fee || 0), mode: mode || 'Offline', description: description || '' };
    db.courses.unshift(item);
    writeLocalDb(db);
    return res.status(201).json(item);
  }
  const { rows } = await pool.query(
    `INSERT INTO courses (name, code, duration, fee, mode, description) VALUES ($1, $2, $3, $4, $5, $6) RETURNING *`,
    [name, code || '', duration || '3 Months', Number(fee || 0), mode || 'Offline', description || '']
  );
  res.status(201).json({ ...rows[0], fee: Number(rows[0].fee || 0) });
});

app.delete('/api/courses/:id', async (req, res) => {
  if (useLocalJson) {
    const db = readLocalDb();
    db.courses = db.courses.filter((c) => String(c.id) !== String(req.params.id));
    writeLocalDb(db);
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM courses WHERE id = $1', [req.params.id]);
  res.json({ success: true });
});

// ==================== TRAINERS & BATCHES ====================
app.get('/api/trainers', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().trainers);
  const { rows } = await pool.query('SELECT * FROM trainers ORDER BY id DESC');
  res.json(rows);
});

app.post('/api/trainers', async (req, res) => {
  const { name, email, phone, specialization, status } = req.body || {};
  if (useLocalJson) {
    const db = readLocalDb();
    const item = { id: Date.now(), name, email: email || '', phone: phone || '', specialization: specialization || '', status: status || 'Active' };
    db.trainers.unshift(item);
    writeLocalDb(db);
    return res.status(201).json(item);
  }
  const { rows } = await pool.query(
    `INSERT INTO trainers (name, email, phone, specialization, status) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
    [name, email || '', phone || '', specialization || '', status || 'Active']
  );
  res.status(201).json(rows[0]);
});

app.get('/api/batches', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().batches);
  const { rows } = await pool.query('SELECT * FROM batches ORDER BY id DESC');
  res.json(rows.map((r) => ({ ...r, startDate: r.start_date })));
});

app.post('/api/batches', async (req, res) => {
  const { name, course, trainer, timing, startDate, capacity, status } = req.body || {};
  if (useLocalJson) {
    const db = readLocalDb();
    const item = { id: Date.now(), name, course: course || '', trainer: trainer || '', timing: timing || '', startDate: startDate || '', capacity: Number(capacity || 30), status: status || 'Active' };
    db.batches.unshift(item);
    writeLocalDb(db);
    return res.status(201).json(item);
  }
  const { rows } = await pool.query(
    `INSERT INTO batches (name, course, trainer, timing, start_date, capacity, status) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
    [name, course || '', trainer || '', timing || '', startDate || '', Number(capacity || 30), status || 'Active']
  );
  res.status(201).json({ ...rows[0], startDate: rows[0].start_date });
});

// ==================== LEADS (AUTO WELCOME WHATSAPP) ====================
app.get('/api/leads', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().leads.map(mapLead));
  const { rows } = await pool.query('SELECT * FROM leads ORDER BY id DESC');
  res.json(rows.map(mapLead));
});

app.post('/api/leads', async (req, res) => {
  try {
    const {
      name,
      phone,
      email,
      qualification,
      college,
      course,
      source,
      counsellor,
      status,
      priority,
      nextFollowUp,
      notes
    } = req.body || {};

    if (!name || !phone) {
      return res.status(400).json({ error: 'Name and phone are required' });
    }

    const cleanPhone = String(phone).trim();
    let createdLead;

    if (useLocalJson) {
      const db = readLocalDb();
      createdLead = mapLead({
        id: Date.now(),
        name: name.trim(),
        phone: cleanPhone,
        email: email || '',
        qualification: qualification || '',
        college: college || '',
        course: course || '',
        source: source || 'Website',
        counsellor: counsellor || 'Unassigned',
        status: status || 'New',
        priority: priority || 'Warm',
        nextFollowUp: nextFollowUp || '',
        notes: notes || '',
        createdAt: new Date().toISOString()
      });
      db.leads.unshift(createdLead);
      writeLocalDb(db);
    } else {
      const { rows } = await pool.query(
        `INSERT INTO leads (name, phone, email, qualification, college, course, source, counsellor, status, priority, next_followup, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
        [name.trim(), cleanPhone, email || '', qualification || '', college || '', course || '', source || 'Website', counsellor || 'Unassigned', status || 'New', priority || 'Warm', nextFollowUp || '', notes || '']
      );
      createdLead = mapLead(rows[0]);
    }

    // 1. Auto-send WhatsApp Welcome on EVERY New Inquiry
    if (createdLead.phone) {
      console.log(`📤 Sending Auto Inquiry Welcome to ${createdLead.name} (${createdLead.phone})...`);
      sendInquiryWelcome(createdLead.phone, createdLead.name, createdLead.course)
        .then((r) => console.log('📩 Lead WhatsApp Result:', r))
        .catch((e) => console.error('❌ Lead WhatsApp Error:', e));
    }

    return res.status(201).json({ success: true, lead: createdLead, ...createdLead });
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

app.put('/api/leads/:id', async (req, res) => {
  const { status, priority, counsellor, nextFollowUp, notes } = req.body || {};
  if (useLocalJson) {
    const db = readLocalDb();
    const idx = db.leads.findIndex((l) => String(l.id) === String(req.params.id));
    if (idx === -1) return res.status(404).json({ error: 'Lead not found' });
    db.leads[idx] = {
      ...db.leads[idx],
      ...(status ? { status } : {}),
      ...(priority ? { priority } : {}),
      ...(counsellor ? { counsellor } : {}),
      ...(nextFollowUp !== undefined ? { nextFollowUp } : {}),
      ...(notes !== undefined ? { notes } : {})
    };
    writeLocalDb(db);
    return res.json(db.leads[idx]);
  }
  const { rows } = await pool.query(
    `UPDATE leads
     SET status = COALESCE($1, status),
         priority = COALESCE($2, priority),
         counsellor = COALESCE($3, counsellor),
         next_followup = COALESCE($4, next_followup),
         notes = COALESCE($5, notes)
     WHERE id = $6 RETURNING *`,
    [status, priority, counsellor, nextFollowUp, notes, req.params.id]
  );
  if (!rows[0]) return res.status(404).json({ error: 'Lead not found' });
  res.json(mapLead(rows[0]));
});

app.delete('/api/leads/:id', async (req, res) => {
  if (useLocalJson) {
    const db = readLocalDb();
    db.leads = db.leads.filter((l) => String(l.id) !== String(req.params.id));
    writeLocalDb(db);
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM leads WHERE id = $1', [req.params.id]);
  res.json({ success: true });
});

app.delete('/api/leads/by-phone/:phone', async (req, res) => {
  if (useLocalJson) {
    const db = readLocalDb();
    db.leads = db.leads.filter((l) => String(l.phone).replace(/\D/g, '').slice(-10) !== req.params.phone);
    writeLocalDb(db);
    return res.json({ success: true });
  }
  await pool.query('DELETE FROM leads WHERE RIGHT(REGEXP_REPLACE(phone, \'\\D\', \'\', \'g\'), 10) = $1', [req.params.phone]);
  res.json({ success: true });
});

// ==================== ADMISSIONS (AUTO CONFIRMATION WHATSAPP) ====================
app.get('/api/admissions', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().admissions);
  const { rows } = await pool.query('SELECT * FROM admissions ORDER BY id DESC');
  res.json(
    rows.map((r) => ({
      id: r.id,
      admissionNo: r.admission_no,
      studentName: r.student_name,
      phone: r.phone,
      email: r.email || '',
      course: r.course || '',
      batch: r.batch || '',
      totalFee: Number(r.total_fee || 0),
      paidFee: Number(r.paid_fee || 0),
      dueFee: Number(r.due_fee || 0),
      paymentMode: r.payment_mode || 'UPI',
      admissionDate: r.admission_date || '',
      status: r.status || 'Confirmed'
    }))
  );
});

app.post('/api/admissions', async (req, res) => {
  try {
    const {
      studentName,
      name,
      phone,
      email,
      course,
      batch,
      totalFee,
      totalCourseFee,
      paidFee,
      admissionFeePaid,
      paymentMode,
      admissionDate
    } = req.body || {};

    const finalName = (studentName || name || '').trim();
    if (!finalName || !phone) {
      return res.status(400).json({ error: 'Student name and phone are required' });
    }

    const numTotal = Number(totalFee ?? totalCourseFee ?? 0);
    const numPaid = Number(paidFee ?? admissionFeePaid ?? 0);
    const numDue = Math.max(0, numTotal - numPaid);
    const admNo = `PC-${Date.now().toString().slice(-6)}`;
    const dateStr = admissionDate || new Date().toISOString().split('T')[0];
    const cleanPhone = String(phone).trim();

    let admResponse;

    if (useLocalJson) {
      const db = readLocalDb();
      admResponse = {
        id: Date.now(),
        admissionNo: admNo,
        studentName: finalName,
        phone: cleanPhone,
        email: email || '',
        course: course || '',
        batch: batch || '',
        totalFee: numTotal,
        paidFee: numPaid,
        dueFee: numDue,
        paymentMode: paymentMode || 'UPI',
        admissionDate: dateStr,
        status: 'Confirmed'
      };
      db.admissions.unshift(admResponse);
      db.students.unshift(
        mapStudent({
          id: Date.now() + 1,
          studentId: admNo,
          name: finalName,
          phone: cleanPhone,
          email: email || '',
          course: course || '',
          batch: batch || '',
          totalFee: numTotal,
          feePaid: numPaid,
          feeDue: numDue,
          joinedDate: dateStr
        })
      );
      writeLocalDb(db);
    } else {
      const admResult = await pool.query(
        `INSERT INTO admissions (admission_no, student_name, phone, email, course, batch, total_fee, paid_fee, due_fee, payment_mode, admission_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
        [admNo, finalName, cleanPhone, email || '', course || '', batch || '', numTotal, numPaid, numDue, paymentMode || 'UPI', dateStr]
      );
      const admRow = admResult.rows[0];
      await pool.query(
        `INSERT INTO students (student_id, name, phone, email, course, batch, total_fee, fee_paid, fee_due, joined_date)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [admNo, finalName, cleanPhone, email || '', course || '', batch || '', numTotal, numPaid, numDue, dateStr]
      );
      admResponse = {
        id: admRow.id,
        admissionNo: admRow.admission_no,
        studentName: admRow.student_name,
        phone: admRow.phone,
        email: admRow.email,
        course: admRow.course,
        batch: admRow.batch,
        totalFee: numTotal,
        paidFee: numPaid,
        dueFee: numDue,
        paymentMode: admRow.payment_mode,
        admissionDate: admRow.admission_date,
        status: admRow.status
      };
    }

    // 2. Auto-send Admission Confirmation WhatsApp
    if (cleanPhone) {
      sendAdmissionWelcome(cleanPhone, finalName, admNo, course, batch, numDue).catch(() => null);
    }

    return res.status(201).json(admResponse);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================== STUDENTS ====================
app.get('/api/students', async (req, res) => {
  if (useLocalJson) {
    return res.json({ success: true, data: readLocalDb().students.map(mapStudent) });
  }
  const { rows } = await pool.query('SELECT * FROM students ORDER BY id DESC');
  res.json({ success: true, data: rows.map(mapStudent) });
});

// ==================== FEES (AUTO RECEIPT WHATSAPP) ====================
app.get('/api/fees', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().feeTransactions);
  const { rows } = await pool.query('SELECT * FROM fee_payments ORDER BY id DESC');
  res.json(
    rows.map((r) => ({
      id: r.id,
      receiptNo: r.receipt_no,
      studentId: r.student_id,
      studentName: r.student_name,
      phone: r.phone || '',
      course: r.course || '',
      amount: Number(r.amount || 0),
      paymentMode: r.payment_mode || 'UPI',
      paymentDate: r.payment_date || '',
      remarks: r.remarks || ''
    }))
  );
});

app.post('/api/fees', async (req, res) => {
  try {
    const { studentId, studentName, phone, course, amount, paymentMode, mode, paymentDate, remarks } = req.body || {};
    const numAmount = Number(amount || 0);
    if (!studentName || numAmount <= 0) {
      return res.status(400).json({ error: 'Valid student name and amount required' });
    }

    const receiptNo = `RCP-${Date.now().toString().slice(-6)}`;
    const dateStr = paymentDate || new Date().toISOString().split('T')[0];
    const finalMode = paymentMode || mode || 'UPI';

    let targetPhone = phone || '';
    let remainingDue = 0;
    let receiptResponse;

    if (useLocalJson) {
      const db = readLocalDb();
      const stu = db.students.find(
        (s) =>
          (studentId && s.studentId === studentId) ||
          s.name.toLowerCase() === studentName.toLowerCase()
      );
      if (stu) {
        stu.feePaid = Number(stu.feePaid || 0) + numAmount;
        stu.feeDue = Math.max(0, Number(stu.totalFee || 0) - stu.feePaid);
        targetPhone = targetPhone || stu.phone;
        remainingDue = stu.feeDue;
      }
      receiptResponse = {
        id: Date.now(),
        receiptNo,
        studentId: studentId || stu?.studentId || '',
        studentName,
        phone: targetPhone,
        course: course || stu?.course || '',
        amount: numAmount,
        paymentMode: finalMode,
        paymentDate: dateStr,
        remarks: remarks || ''
      };
      db.feeTransactions.unshift(receiptResponse);
      writeLocalDb(db);
    } else {
      const { rows } = await pool.query(
        `INSERT INTO fee_payments (receipt_no, student_id, student_name, phone, course, amount, payment_mode, payment_date, remarks)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
        [receiptNo, studentId || '', studentName, phone || '', course || '', numAmount, finalMode, dateStr, remarks || '']
      );
      if (studentId) {
        const stuRes = await pool.query(
          `UPDATE students
           SET fee_paid = fee_paid + $1,
               fee_due = GREATEST(0, total_fee - (fee_paid + $1))
           WHERE student_id = $2 RETURNING *`,
          [numAmount, studentId]
        );
        if (stuRes.rows[0]) {
          targetPhone = targetPhone || stuRes.rows[0].phone;
          remainingDue = Number(stuRes.rows[0].fee_due || 0);
        }
      }
      receiptResponse = {
        id: rows[0].id,
        receiptNo,
        studentId: rows[0].student_id,
        studentName: rows[0].student_name,
        phone: targetPhone,
        course: rows[0].course,
        amount: numAmount,
        paymentMode: rows[0].payment_mode,
        paymentDate: dateStr,
        remarks: rows[0].remarks
      };
    }

    // 3. Auto-send Fee Receipt WhatsApp
    if (targetPhone) {
      const receiptMsg =
        `Fee Receipt Confirmed! ✅\n\n` +
        `Dear ${studentName},\n` +
        `We have received your fee payment at *Progressive Careers*.\n` +
        `• Receipt No: *${receiptNo}*\n` +
        `• Course: *${course || 'Course'}*\n` +
        `• Amount Paid: *₹${numAmount.toLocaleString('en-IN')}* (${finalMode})\n` +
        `• Remaining Balance: *₹${remainingDue.toLocaleString('en-IN')}*\n\n` +
        `Thank you!`;
      sendWhatsAppMessage(targetPhone, receiptMsg).catch(() => null);
    }

    return res.status(201).json(receiptResponse);
  } catch (err) {
    return res.status(500).json({ error: err.message });
  }
});

// ==================== ATTENDANCE ====================
app.get('/api/attendance', async (req, res) => {
  if (useLocalJson) return res.json(readLocalDb().attendance);
  const { rows } = await pool.query('SELECT * FROM attendance ORDER BY id DESC');
  res.json(rows);
});

app.post('/api/attendance', async (req, res) => {
  const { date, batch, records } = req.body || {};
  const list = Array.isArray(records) ? records : [req.body];
  if (useLocalJson) {
    const db = readLocalDb();
    for (const item of list) {
      db.attendance.unshift({
        id: Date.now() + Math.random(),
        date: date || item.date,
        batch: batch || item.batch || '',
        studentId: item.studentId || '',
        studentName: item.studentName || '',
        status: item.status || 'Present'
      });
    }
    writeLocalDb(db);
    return res.status(201).json({ success: true });
  }
  for (const item of list) {
    await pool.query(
      `INSERT INTO attendance (date, batch, student_id, student_name, status) VALUES ($1,$2,$3,$4,$5)`,
      [date || item.date, batch || item.batch || '', item.studentId || '', item.studentName || '', item.status || 'Present']
    );
  }
  res.status(201).json({ success: true });
});

// ==================== 100% AUTOMATIC PENDING FEE SCHEDULER ====================
const sentFeeRemindersToday = new Set();

async function runAutomaticFeeReminders() {
  try {
    const wa = getWhatsAppState();
    if (!wa.ready && wa.status !== 'CONNECTED') return;

    let allStudents = [];
    if (useLocalJson) {
      allStudents = readLocalDb().students || [];
    } else {
      const { rows } = await pool.query('SELECT * FROM students WHERE fee_due > 0');
      allStudents = rows.map(mapStudent);
    }

    const todayKey = new Date().toISOString().split('T')[0];

    for (const stu of allStudents) {
      const due = Number(stu.feeDue || 0);
      if (due <= 0 || !stu.phone) continue;

      const uniqueKey = `${todayKey}_${stu.studentId || stu.phone}`;
      if (sentFeeRemindersToday.has(uniqueKey)) continue;

      const res = await sendPendingFeeReminder(
        stu.phone,
        stu.name,
        stu.course || 'your course',
        due
      );

      if (res?.success) {
        sentFeeRemindersToday.add(uniqueKey);
        console.log(`📩 Auto Fee Reminder sent to ${stu.name} (${stu.phone}) - Due ₹${due}`);
      }
    }
  } catch (err) {
    console.error('Auto Fee Reminder Error:', err.message);
  }
}

// Check automatically every 1 minute (sends once per day per student with pending fee)
setInterval(runAutomaticFeeReminders, 60 * 1000);

// Start server (falls back cleanly to local-db.json if cloud DB is offline)
initDatabase()
  .then(() => {
    useLocalJson = false;
    console.log('✅ PostgreSQL Database Connected');
  })
  .catch((err) => {
    useLocalJson = true;
    console.warn('⚠️ Cloud DB offline, switched to Local JSON Storage:', err.message);
  })
  .finally(() => {
    app.listen(PORT, () => {
      console.log(`🚀 Progressive Careers CRM Backend running at http://localhost:${PORT}`);
    });
  });