import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, isConnected, withDbContext } from './db.js';
import { requireAuth, requireCsrf, requireRole } from './middleware/auth.js';
import { createRateLimiter } from './middleware/rateLimit.js';
import { authRouter, adminRouter } from './routes/auth.js';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DATA_FILE = path.join(__dirname, 'data_store.json');

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1);
app.use(helmet({ contentSecurityPolicy: false }));

const allowedOrigins = (
  process.env.CORS_ALLOWED_ORIGINS ||
  'https://institute-crm-eight.vercel.app,http://localhost:3000,http://localhost:5173'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(
  cors({
    origin(origin, callback) {
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin not allowed by CORS'));
    },
    credentials: true,
  })
);
app.use(cookieParser());
app.use(express.json({ limit: '100kb' }));

// Helper to run queries with RLS context when authenticated
const dbQuery = (req, sql, params = []) =>
  req?.user ? withDbContext(req.user, (client) => client.query(sql, params)) : pool.query(sql, params);

// Auth & Director admin routes
app.use('/api/auth', authRouter);
app.use('/api/admin', adminRouter);

// Public course catalog (approved public fields only)
const publicReadLimiter = createRateLimiter({
  keyPrefix: 'public_courses_ip',
  windowMs: 5 * 60 * 1000,
  maxHits: 120,
  failClosed: false,
});

app.get('/api/public/courses', publicReadLimiter, async (req, res) => {
  try {
    const result = await dbQuery(req, 
      `SELECT id, name, duration_weeks AS "durationWeeks"
       FROM courses
       WHERE COALESCE(is_active, TRUE) = TRUE
         AND deleted_at IS NULL
       ORDER BY id ASC`
    );
    return res.json(result.rows);
  } catch (err) {
    console.error('Public courses error:', err.message);
    return res.status(500).json({ error: 'Failed to load courses' });
  }
});

// Rate limiter for public inquiry submission
const publicLeadLimiter = createRateLimiter({
  keyPrefix: 'public_lead_ip',
  windowMs: 15 * 60 * 1000,
  maxHits: 15,
  failClosed: true,
});

// Rate limiter for general authenticated API traffic
const apiLimiter = createRateLimiter({
  keyPrefix: 'api_general',
  windowMs: 5 * 60 * 1000,
  maxHits: 600,
  failClosed: false,
});

// Global API security gate: protects every private endpoint with Auth + CSRF + RBAC
app.use('/api', (req, res, next) => {
  const reqPath = req.path;
  const method = req.method.toUpperCase();

  if (reqPath === '/health' && method === 'GET') return next();
  if (reqPath === '/public/courses' && method === 'GET') return next();
  if (reqPath === '/leads' && method === 'POST') return publicLeadLimiter(req, res, next);
  if (reqPath.startsWith('/auth/') || reqPath === '/auth') return next();
  if (reqPath.startsWith('/admin/') || reqPath === '/admin') return next();

  return requireAuth(req, res, () =>
    apiLimiter(req, res, () =>
      requireCsrf(req, res, () => {
        // Role-based access control matrix
        if (method === 'DELETE') {
          return requireRole('director')(req, res, next);
        }
        if (reqPath.startsWith('/fees') || reqPath.startsWith('/leads') || reqPath.startsWith('/admissions')) {
          return requireRole('director', 'counselor')(req, res, next);
        }
        if (reqPath.startsWith('/trainers') && method !== 'GET') {
          return requireRole('director')(req, res, next);
        }
        if (method !== 'GET') {
          return requireRole('director', 'counselor')(req, res, next);
        }
        return requireRole('director', 'counselor', 'trainer')(req, res, next);
      })
    )
  );
});

// Health and DB status
app.get('/api/health', async (req, res) => {
  let dbConnected = isConnected;
  try {
    await dbQuery(req, 'SELECT 1');
    dbConnected = true;
  } catch (err) {
    dbConnected = false;
  }

  res.json({
    status: 'online',
    timestamp: new Date().toISOString(),
    database: {
      engine: 'PostgreSQL',
      connected: dbConnected,
      mode: dbConnected ? 'PostgreSQL Live' : 'Disconnected'
    }
  });
});

// ===================================