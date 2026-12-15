import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import tls from 'node:tls';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Load .env from server directory first, fallback to root .env / .env.local
dotenv.config({ path: path.resolve(__dirname, '.env') });
dotenv.config({ path: path.resolve(__dirname, '../.env.local') });
dotenv.config({ path: path.resolve(__dirname, '../.env') });

const databaseUrl = process.env.DATABASE_URL || process.env.DATABASE_URL_UNPOOLED;
if (!databaseUrl) {
  throw new Error('DATABASE_URL environment variable is required');
}

// Resolve Neon hostname via DoH only when explicitly enabled (handles ISP DNS issues)
async function resolveNeonHost(hostname) {
  try {
    const res = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(hostname)}&type=A`, {
      signal: AbortSignal.timeout(3000)
    });
    const data = await res.json();
    if (data.Answer && data.Answer.length > 0) {
      const aRecords = data.Answer.filter((ans) => ans.type === 1);
      if (aRecords.length > 0) {
        return aRecords[0].data;
      }
    }
  } catch {
    // fallback if Google DNS fails
  }

  try {
    const res = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(hostname)}&type=A`, {
      headers: { accept: 'application/dns-json' },
      signal: AbortSignal.timeout(3000)
    });
    const data = await res.json();
    if (data.Answer && data.Answer.length > 0) {
      const aRecords = data.Answer.filter((ans) => ans.type === 1);
      if (aRecords.length > 0) {
        return aRecords[0].data;
      }
    }
  } catch {
    // fallback if Cloudflare DNS fails
  }

  return hostname;
}

const parsed = new URL(databaseUrl);
const originalHostname = parsed.hostname;
let connectHost = originalHostname;

if (process.env.ENABLE_DOH_FALLBACK === 'true' && originalHostname.includes('neon.tech')) {
  const resolvedIp = await resolveNeonHost(originalHostname);
  if (resolvedIp) {
    connectHost = resolvedIp;
  }
}

const poolConfig = {
  host: connectHost,
  port: parseInt(parsed.port || '5432', 10),
  database: parsed.pathname.replace(/^\//, '') || 'neondb',
  user: decodeURIComponent(parsed.username || ''),
  password: decodeURIComponent(parsed.password || ''),
  ssl: {
    rejectUnauthorized: true,
    servername: originalHostname,
    checkServerIdentity: (_host, cert) => tls.checkServerIdentity(originalHostname, cert),
  },
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 20000,
  keepAlive: true,
};

const pool = new Pool(poolConfig);

pool.on('error', (err) => {
  console.warn('⚠️ PostgreSQL idle pool client error (auto-recovered):', err.message);
});

let isConnected = false;

/**
 * Executes a callback within a PostgreSQL transaction that sets
 * transaction-local RLS context variables (`SET LOCAL` / `set_config(..., true)`).
 * Safe with connection pooling because state is cleared on COMMIT/ROLLBACK.
 */
async function withDbContext(user, fn) {
  const client = await pool.connect();
  const onClientError = (err) => {
    console.warn('⚠️ PostgreSQL client error during query:', err.message);
  };
  client.on('error', onClientError);
  try {
    await client.query('BEGIN');
    await client.query(
      "SELECT set_config('app.user_id', $1, true), set_config('app.user_role', $2, true), set_config('app.trainer_id', $3, true)",
      [
        user?.id != null ? String(user.id) : '',
        user?.role ? String(user.role) : '',
        user?.trainer_id != null ? String(user.trainer_id) : '',
      ]
    );
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  } finally {
    client.off('error', onClientError);
    client.release();
  }
}

// Test connection on load (no runtime DDL; schema is managed via migrations)
pool.connect()
  .then((client) => {
    isConnected = true;
    console.log('✅ Connected to PostgreSQL database successfully.');
    client.release();
  })
  .catch((err) => {
    isConnected = false;
    console.error('❌ PostgreSQL connection error:', err.message);
  });

export { pool, isConnected, withDbContext };
