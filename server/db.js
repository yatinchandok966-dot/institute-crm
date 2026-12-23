import pkg from 'pg';
const { Pool } = pkg;
import dotenv from 'dotenv';
import path from 'path';
import tls from 'node:tls';
import { Duplex } from 'node:stream';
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

const isNeonHost = /\.neon\.tech$/i.test(originalHostname);
const useNeonWebSocket = isNeonHost && process.env.NEON_USE_WEBSOCKET !== 'false';

let WsImpl = null;
if (useNeonWebSocket) {
  try {
    const wsMod = await import('ws');
    WsImpl = wsMod.default || wsMod.WebSocket;
  } catch {
    if (typeof globalThis.WebSocket === 'function') {
      WsImpl = globalThis.WebSocket;
    }
  }
}

function createNeonWebSocketStream(hostname) {
  const wsUrl = `wss://${hostname}/v2`;
  const ws = new WsImpl(wsUrl);
  const isNodeWs = typeof ws.on === 'function';
  let closed = false;

  const isOpen = () => ws.readyState === 1;
  const sendChunk = (chunk, cb) => {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    try {
      if (isNodeWs) {
        ws.send(buf, cb);
      } else {
        ws.send(buf);
        cb();
      }
    } catch (err) {
      cb(err);
    }
  };

  const stream = new Duplex({
    read() {},
    write(chunk, _enc, cb) {
      if (closed) return cb(new Error('WebSocket connection closed'));
      if (isOpen()) {
        return sendChunk(chunk, cb);
      }
      const onOpen = () => {
        cleanup();
        sendChunk(chunk, cb);
      };
      const onErr = (err) => {
        cleanup();
        cb(err instanceof Error ? err : new Error('WebSocket connection error'));
      };
      const cleanup = () => {
        if (isNodeWs) {
          ws.off('open', onOpen);
          ws.off('error', onErr);
        } else {
          ws.removeEventListener('open', onOpen);
          ws.removeEventListener('error', onErr);
        }
      };
      if (isNodeWs) {
        ws.once('open', onOpen);
        ws.once('error', onErr);
      } else {
        ws.addEventListener('open', onOpen, { once: true });
        ws.addEventListener('error', onErr, { once: true });
      }
    },
    destroy(err, cb) {
      closed = true;
      try {
        if (ws.readyState === 0 || ws.readyState === 1) ws.close();
      } catch {
        // ignore close errors
      }
      cb(err);
    },
  });

  // Implement minimal net.Socket interface expected by pg.Connection
  stream.setNoDelay = () => stream;
  stream.setKeepAlive = () => stream;
  stream.ref = () => stream;
  stream.unref = () => stream;
  stream.connect = () => {
    if (isOpen()) {
      process.nextTick(() => stream.emit('connect'));
    } else if (isNodeWs) {
      ws.once('open', () => stream.emit('connect'));
    } else {
      ws.addEventListener('open', () => stream.emit('connect'), { once: true });
    }
    return stream;
  };

  const handleMessage = (data) => {
    if (closed) return;
    if (Buffer.isBuffer(data)) {
      stream.push(data);
    } else if (data instanceof ArrayBuffer) {
      stream.push(Buffer.from(data));
    } else if (ArrayBuffer.isView(data)) {
      stream.push(Buffer.from(data.buffer, data.byteOffset, data.byteLength));
    } else if (data && typeof data.arrayBuffer === 'function') {
      data.arrayBuffer().then((ab) => {
        if (!closed) stream.push(Buffer.from(ab));
      }).catch(() => {});
    } else if (data != null) {
      stream.push(Buffer.from(data));
    }
  };

  const handleClose = () => {
    if (closed) return;
    closed = true;
    stream.push(null);
    stream.emit('close');
  };

  const handleError = (err) => {
    const normalized = err instanceof Error ? err : new Error(err?.message || 'WebSocket connection failed');
    stream.emit('error', normalized);
  };

  if (isNodeWs) {
    ws.on('message', handleMessage);
    ws.on('close', handleClose);
    ws.on('error', handleError);
  } else {
    ws.binaryType = 'arraybuffer';
    ws.addEventListener('message', (ev) => handleMessage(ev.data));
    ws.addEventListener('close', handleClose);
    ws.addEventListener('error', (ev) => handleError(ev?.error || ev));
  }

  return stream;
}

const poolConfig = useNeonWebSocket && WsImpl
  ? {
      host: originalHostname,
      port: 443,
      database: parsed.pathname.replace(/^\//, '') || 'neondb',
      user: decodeURIComponent(parsed.username || ''),
      password: decodeURIComponent(parsed.password || ''),
      ssl: false,
      stream: () => createNeonWebSocketStream(originalHostname),
      connectionTimeoutMillis: 20000,
      idleTimeoutMillis: 20000,
      keepAlive: true,
    }
  : {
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
      connectionTimeoutMillis: 20000,
      idleTimeoutMillis: 20000,
      keepAlive: true,
    };

const pool = new Pool(poolConfig);

// const poolConfig = {
//   host: process.env.PGHOST || 'localhost',
//   port: parseInt(process.env.PGPORT || '5432', 10),
//   database: process.env.PGDATABASE || 'institute_crm',
//   user: process.env.PGUSER || 'postgres',
//   password: process.env.PGPASSWORD,
//   ssl: false,
//   connectionTimeoutMillis: 10000,
//   idleTimeoutMillis: 20000,
//   keepAlive: true,
// };

// const pool = new Pool(poolConfig);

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
