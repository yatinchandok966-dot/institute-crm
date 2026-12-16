import crypto from 'node:crypto';
import { Algorithm, hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import { generateSecret, generateURI, verifySync } from 'otplib';

let ephemeralDevSessionSecret = null;
let ephemeralDevMfaKey = null;

export function getSessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (secret && secret.length >= 32) return secret;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SESSION_SECRET (>= 32 chars) is required in production');
  }
  if (!ephemeralDevSessionSecret) {
    ephemeralDevSessionSecret = crypto.randomBytes(32).toString('hex');
    console.warn('⚠️ SESSION_SECRET not set; using ephemeral development secret.');
  }
  return ephemeralDevSessionSecret;
}

function getMfaEncryptionKey() {
  const raw = process.env.MFA_ENCRYPTION_KEY;
  if (raw && raw.length >= 32) {
    if (/^[0-9a-f]{64}$/i.test(raw)) {
      return Buffer.from(raw, 'hex');
    }
    return crypto.createHash('sha256').update(raw).digest();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('MFA_ENCRYPTION_KEY (>= 32 chars) is required in production');
  }
  if (!ephemeralDevMfaKey) {
    ephemeralDevMfaKey = crypto.randomBytes(32);
    console.warn('⚠️ MFA_ENCRYPTION_KEY not set; using ephemeral development key.');
  }
  return ephemeralDevMfaKey;
}

export async function hashPassword(password) {
  return argon2Hash(password, {
    algorithm: Algorithm.Argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(storedHash, password) {
  try {
    return await argon2Verify(storedHash, password);
  } catch {
    return false;
  }
}

export function generateRandomToken(byteLength = 32) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value)).digest('hex');
}

export function encryptSecret(plaintext) {
  const key = getMfaEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function decryptSecret(payload) {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') {
    throw new Error('Invalid encrypted secret format');
  }
  const key = getMfaEncryptionKey();
  const iv = Buffer.from(parts[1], 'base64url');
  const tag = Buffer.from(parts[2], 'base64url');
  const ciphertext = Buffer.from(parts[3], 'base64url');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

export function computeCsrfToken(sessionId, csrfNonce) {
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`${sessionId}:${csrfNonce}`)
    .digest('base64url');
}

export function verifyCsrfToken(providedToken, sessionId, csrfNonce) {
  if (!providedToken || !sessionId || !csrfNonce) return false;
  const expected = computeCsrfToken(sessionId, csrfNonce);
  const a = Buffer.from(String(providedToken), 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function generateTotpSecret() {
  return generateSecret();
}

export function buildOtpAuthUri({ email, secret, issuer = 'EduPulse CRM' }) {
  return generateURI({ issuer, label: email, secret });
}

/**
 * Verifies a 6-digit TOTP token with ±1 step tolerance and replay protection.
 * Rejects any token whose timeStep <= lastTotpStep.
 */
export function verifyTotpCode({ token, secret, lastTotpStep = null }) {
  const cleanToken = String(token || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleanToken)) {
    return { valid: false, replayed: false };
  }

  const res = verifySync({
    token: cleanToken,
    secret,
    epochTolerance: 30,
  });

  if (!res?.valid) {
    return { valid: false, replayed: false };
  }

  if (lastTotpStep !== null && lastTotpStep !== undefined && res.timeStep <= Number(lastTotpStep)) {
    return { valid: false, replayed: true };
  }

  return { valid: true, replayed: false, timeStep: res.timeStep };
}

export function generateRecoveryCodes(count = 8) {
  const codes = [];
  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
    codes.push(`${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`);
  }
  return codes;
}

export function hashRecoveryCode(code) {
  const normalized = String(code || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return crypto
    .createHmac('sha256', getSessionSecret())
    .update(`recovery:${normalized}`)
    .digest('hex');
}
