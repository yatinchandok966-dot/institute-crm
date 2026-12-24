import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { EventEmitter } from 'node:events';
import { Duplex } from 'node:stream';
import { generateSync } from 'otplib';
import {
  hashPassword,
  verifyPassword,
  encryptSecret,
  decryptSecret,
  computeCsrfToken,
  verifyCsrfToken,
  generateTotpSecret,
  verifyTotpCode,
  generateRecoveryCodes,
  hashRecoveryCode,
} from '../utils/crypto.js';
import { redactSensitive } from '../utils/audit.js';
import { getProgressiveLockoutMs, createRateLimiter } from '../middleware/rateLimit.js';
import { requireRole, requireCsrf } from '../middleware/auth.js';
import { pickAllowed } from '../middleware/validate.js';

// Prevent server.js from binding port 5000 during test import
process.env.VERCEL = '1';
const { app } = await import('../server.js');

function invokeExpress({ method = 'GET', url = '/', headers = {}, body = null }) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const socket = Object.assign(new Duplex({ read() {}, write(_c, _e, cb) { cb(); } }), {
      remoteAddress: '127.0.0.1',
    });
    const req = new http.IncomingMessage(socket);
    req.method = method;
    req.url = url;
    req.headers = {
      host: 'localhost:5000',
      ...(payload ? { 'content-type': 'application/json', 'content-length': String(Buffer.byteLength(payload)) } : {}),
      ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v])),
    };
    if (payload) req.push(payload);
    req.push(null);

    const resHeaders = {};
    const chunks = [];
    const res = new EventEmitter();
    res.statusCode = 200;
    res.locals = {};
    res.setHeader = (k, v) => { resHeaders[k.toLowerCase()] = v; };
    res.getHeader = (k) => resHeaders[k.toLowerCase()];
    res.removeHeader = (k) => { delete resHeaders[k.toLowerCase()]; };
    res.writeHead = (code, hdrs) => {
      res.statusCode = code;
      if (hdrs) for (const [k, v] of Object.entries(hdrs)) res.setHeader(k, v);
      return res;
    };
    res.write = (chunk) => { chunks.push(Buffer.from(chunk)); return true; };
    res.end = (chunk) => {
      if (chunk) chunks.push(Buffer.from(chunk));
      const text = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-json */ }
      resolve({ status: res.statusCode, headers: resHeaders, text, json });
    };

    app.handle(req, res);
  });
}

test('Argon2id password hashing and verification', async () => {
  const hash = await hashPassword('Director!Pass2026');
  assert.ok(hash.startsWith('$argon2id$'), 'Expected Argon2id hash prefix');
  assert.equal(await verifyPassword(hash, 'Director!Pass2026'), true);
  assert.equal(await verifyPassword(hash, 'WrongPassword!'), false);
});

test('AES-256-GCM TOTP secret encryption round-trip and tamper rejection', () => {
  const secret = generateTotpSecret();
  const encrypted = encryptSecret(secret);
  assert.ok(encrypted.startsWith('v1:'));
  assert.equal(decryptSecret(encrypted), secret);

  const tampered = encrypted.slice(0, -2) + (encrypted.endsWith('AA') ? 'BB' : 'AA');
  assert.throws(() => decryptSecret(tampered));
});

test('TOTP verification and replay protection via lastTotpStep', () => {
  const secret = generateTotpSecret();
  const code = generateSync({ secret });

  const first = verifyTotpCode({ token: code, secret, lastTotpStep: null });
  assert.equal(first.valid, true);
  assert.equal(typeof first.timeStep, 'number');

  const replay = verifyTotpCode({ token: code, secret, lastTotpStep: first.timeStep });
  assert.equal(replay.valid, false);
  assert.equal(replay.replayed, true);
});

test('Recovery code generation and HMAC hashing', () => {
  const codes = generateRecoveryCodes(8);
  assert.equal(codes.length, 8);
  assert.match(codes[0], /^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
  assert.equal(hashRecoveryCode(codes[0]), hashRecoveryCode(codes[0].toLowerCase().replace(/-/g, '')));
});

test('CSRF token is bound to session ID and nonce', () => {
  const tokenA = computeCsrfToken('session-A', 'nonce-1');
  assert.equal(verifyCsrfToken(tokenA, 'session-A', 'nonce-1'), true);
  assert.equal(verifyCsrfToken(tokenA, 'session-B', 'nonce-1'), false);
  assert.equal(verifyCsrfToken('forged-token', 'session-A', 'nonce-1'), false);
  assert.equal(verifyCsrfToken('', 'session-A', 'nonce-1'), false);
});

test('requireCsrf middleware rejects missing/invalid token on POST and allows GET', () => {
  const session = { id: 'sess-123', csrf_nonce: 'nonce-abc' };
  const validToken = computeCsrfToken(session.id, session.csrf_nonce);

  let nextCalled = false;
  requireCsrf({ method: 'GET', session, get: () => '' }, {}, () => { nextCalled = true; });
  assert.equal(nextCalled, true);

  let statusCode = null;
  requireCsrf(
    { method: 'POST', session, get: () => '' },
    { status: (c) => { statusCode = c; return { json: () => {} }; } },
    () => { throw new Error('Should not call next'); }
  );
  assert.equal(statusCode, 403);

  let postNext = false;
  requireCsrf({ method: 'POST', session, get: () => validToken }, {}, () => { postNext = true; });
  assert.equal(postNext, true);
});

test('requireRole enforces RBAC matrix', () => {
  const gate = requireRole('director');
  let status = null;
  gate(
    { user: { id: 2, role: 'counselor' } },
    { status: (c) => { status = c; return { json: () => {} }; } },
    () => { throw new Error('Counselor should be denied'); }
  );
  assert.equal(status, 403);

  let allowed = false;
  gate({ user: { id: 1, role: 'director' } }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
});

test('Progressive lockout escalates without permanent DoS', () => {
  assert.equal(getProgressiveLockoutMs(1), 0);
  assert.equal(getProgressiveLockoutMs(4), 0);
  assert.equal(getProgressiveLockoutMs(5), 60_000);
  assert.equal(getProgressiveLockoutMs(8), 300_000);
  assert.equal(getProgressiveLockoutMs(11), 900_000);
  assert.equal(getProgressiveLockoutMs(50), 900_000);
});

test('Audit redaction strips sensitive keys recursively', () => {
  const redacted = redactSensitive({
    email: 'a@b.com',
    password: 'secret',
    nested: { mfa_secret_enc: 'v1:abc', csrfToken: 'xyz', role: 'counselor' },
  });
  assert.equal(redacted.email, 'a@b.com');
  assert.equal(redacted.password, '[REDACTED]');
  assert.equal(redacted.nested.mfa_secret_enc, '[REDACTED]');
  assert.equal(redacted.nested.csrfToken, '[REDACTED]');
  assert.equal(redacted.nested.role, 'counselor');
});

test('pickAllowed enforces field allowlists against mass assignment', () => {
  const safe = pickAllowed({ name: 'Alice', role: 'director', is_active: true }, ['name']);
  assert.deepEqual(safe, { name: 'Alice' });
});

test('Rate limiter fails closed (503) when DB is unreachable', async () => {
  const limiter = createRateLimiter({ keyPrefix: 'test_fail', windowMs: 60_000, maxHits: 5, failClosed: true });
  let statusCode = null;
  await limiter(
    { ip: '127.0.0.1', get: () => 'test-agent' },
    { status: (c) => { statusCode = c; return { json: () => {} }; }, set: () => {} },
    () => {}
  );
  assert.equal(statusCode, 503);
});

test('Express app rejects unauthenticated private endpoints with 401 and sets Helmet headers', async () => {
  const protectedRes = await invokeExpress({ method: 'GET', url: '/api/students' });
  assert.equal(protectedRes.status, 401);
  assert.equal(protectedRes.headers['x-content-type-options'], 'nosniff');

  const adminRes = await invokeExpress({ method: 'GET', url: '/api/admin/users' });
  assert.equal(adminRes.status, 401);

  const socialAdminGet = await invokeExpress({ method: 'GET', url: '/api/admin/social-integrations' });
  assert.equal(socialAdminGet.status, 401);

  const socialAdminPut = await invokeExpress({
    method: 'PUT',
    url: '/api/admin/social-integrations/whatsapp',
    body: { enabled: true },
  });
  assert.equal(socialAdminPut.status, 401);

  const badWebhook = await invokeExpress({ method: 'GET', url: '/api/webhooks/social/invalid_platform' });
  assert.equal(badWebhook.status, 400);

  const collegesGet = await invokeExpress({ method: 'GET', url: '/api/colleges' });
  assert.equal(collegesGet.status, 401);

  const collegeVisitPost = await invokeExpress({
    method: 'POST',
    url: '/api/colleges/visits',
    body: { collegeId: 1, visitTitle: 'Campus Visit', visitDate: '2026-12-20' },
  });
  assert.equal(collegeVisitPost.status, 401);

  const forgotBadEmail = await invokeExpress({
    method: 'POST',
    url: '/api/auth/forgot-password',
    body: { email: 'not-an-email' },
  });
  assert.ok([400, 503].includes(forgotBadEmail.status));

  const resetBadBody = await invokeExpress({
    method: 'POST',
    url: '/api/auth/reset-password',
    body: { token: 'short', newPassword: '123' },
  });
  assert.ok([400, 503].includes(resetBadBody.status));

  const feesRes = await invokeExpress({ method: 'GET', url: '/api/fees' });
  assert.equal(feesRes.status, 401);

  const reversalRes = await invokeExpress({ method: 'POST', url: '/api/fees/reversal' });
  assert.equal(reversalRes.status, 401);

  const corsRes = await invokeExpress({
    method: 'GET',
    url: '/api/health',
    headers: { origin: 'https://evil-attacker.example' },
  });
  assert.equal(corsRes.status, 403);
});

test('Public inquiry endpoint fails closed or enforces Turnstile CAPTCHA when ENABLE_CAPTCHA=true', async () => {
  const prev = process.env.ENABLE_CAPTCHA;
  process.env.ENABLE_CAPTCHA = 'true';
  try {
    const res = await invokeExpress({
      method: 'POST',
      url: '/api/leads',
      body: { name: 'Test Student', phone: '9876543210' },
    });
    assert.ok([400, 503].includes(res.status), `Expected 400 or 503, got ${res.status}`);
  } finally {
    process.env.ENABLE_CAPTCHA = prev;
  }
});

test('Lead inquiries require a valid student email address', async () => {
  const prev = process.env.ENABLE_CAPTCHA;
  process.env.ENABLE_CAPTCHA = 'false';
  try {
    const leadWithoutEmail = await invokeExpress({
      method: 'POST',
      url: '/api/leads',
      body: { name: 'Test Student', phone: '9876543210' },
    });
    assert.equal(leadWithoutEmail.status, 400);
    assert.match(leadWithoutEmail.json.error, /Email are required/);

    const leadWithInvalidEmail = await invokeExpress({
      method: 'POST',
      url: '/api/leads',
      body: { name: 'Test Student', phone: '9876543210', email: 'not-an-email' },
    });
    assert.equal(leadWithInvalidEmail.status, 400);
    assert.match(leadWithInvalidEmail.json.error, /valid email address/);
  } finally {
    process.env.ENABLE_CAPTCHA = prev;
  }
});
