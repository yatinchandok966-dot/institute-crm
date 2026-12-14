/**
 * One-time administrative bootstrap script to create the first Director account.
 * Run with DATABASE_URL_ADMIN only (never expose as an HTTP endpoint).
 *
 * Usage:
 *   DIRECTOR_EMAIL=admin@example.com DIRECTOR_NAME="Director" DIRECTOR_PASSWORD="..." node server/scripts/bootstrap-director.js
 */
import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { hashPassword } from '../utils/crypto.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const adminUrl = process.env.DATABASE_URL_ADMIN;
const email = (process.env.DIRECTOR_EMAIL || '').trim().toLowerCase();
const name = (process.env.DIRECTOR_NAME || 'Institute Director').trim();
const password = process.env.DIRECTOR_PASSWORD || '';

if (!adminUrl) {
  console.error('❌ DATABASE_URL_ADMIN environment variable is required.');
  process.exit(1);
}
if (!email || !password || password.length < 12) {
  console.error('❌ DIRECTOR_EMAIL and DIRECTOR_PASSWORD (>= 12 chars) are required.');
  process.exit(1);
}

const pool = new Pool({
  connectionString: adminUrl,
  ssl: { rejectUnauthorized: true },
});

try {
  const existingDirectors = await pool.query(
    "SELECT COUNT(*)::int AS cnt FROM crm_users WHERE role = 'director' AND is_active = TRUE"
  );
  if (existingDirectors.rows[0].cnt > 0 && process.env.FORCE_BOOTSTRAP !== 'true') {
    console.error('❌ An active Director account already exists. Aborting bootstrap.');
    process.exit(1);
  }

  const passwordHash = await hashPassword(password);
  const res = await pool.query(
    `INSERT INTO crm_users (email, name, password_hash, role, is_active, mfa_enabled)
     VALUES ($1, $2, $3, 'director', TRUE, FALSE)
     RETURNING id, email, name, role`,
    [email, name, passwordHash]
  );

  console.log('✅ First Director provisioned:', res.rows[0]);
  console.log('ℹ️ MFA enrollment will be enforced automatically on first login.');
} catch (err) {
  console.error('❌ Bootstrap failed:', err.message);
  process.exit(1);
} finally {
  await pool.end();
}
