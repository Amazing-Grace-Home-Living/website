import { createHmac, timingSafeEqual } from 'node:crypto';
import { isStaffEmail, sessionSecret } from './config.mjs';
import { httpError } from './errors.mjs';

export function safeEqual(leftValue, rightValue) {
  const left = Buffer.from(String(leftValue));
  const right = Buffer.from(String(rightValue));
  if (left.length !== right.length) {
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

export function signPayload(payload, secret) {
  if (!secret) throw httpError(503, 'PMS_SESSION_SECRET is not configured.');
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(body).digest('base64url');
  return `${body}.${signature}`;
}

export function readPayload(token, secret, typ) {
  if (!secret || !token || !String(token).includes('.')) return null;
  const [body, signature] = String(token).split('.');
  if (!body || !signature) return null;
  const expected = createHmac('sha256', secret).update(body).digest('base64url');
  if (!safeEqual(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    if (payload?.typ !== typ) return null;
    if (typeof payload.exp !== 'number' || payload.exp < Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}

export function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [key, value] of Object.entries(headers)) {
    out[key.toLowerCase()] = Array.isArray(value) ? value.join(', ') : String(value ?? '');
  }
  return out;
}

export function readCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const name = part.slice(0, index).trim();
    try {
      out[name] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[name] = part.slice(index + 1).trim();
    }
  }
  return out;
}

export function externalOrigin(request, env) {
  if (env.PMS_PUBLIC_ORIGIN) return String(env.PMS_PUBLIC_ORIGIN).replace(/\/$/, '');
  const headers = request.headers || {};
  const proto = (headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = (headers['x-forwarded-host'] || headers.host || '127.0.0.1').split(',')[0].trim();
  return `${proto}://${host}`;
}

export function requestIsSecure(request, env) {
  const proto = request.headers?.['x-forwarded-proto'];
  if (proto) return proto.split(',')[0].trim() === 'https';
  return env.VERCEL === '1';
}

export function sessionCookie(token, request, env, maxAge = 60 * 60 * 12) {
  const secure = requestIsSecure(request, env) ? '; Secure' : '';
  return `pms_session=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearSessionCookie(request, env) {
  return sessionCookie('', request, env, 0);
}

export function readSession(request, env) {
  const token = readCookies(request.headers?.cookie).pms_session;
  const payload = readPayload(token, sessionSecret(env), 'session');
  if (!payload?.email) return null;
  return { email: String(payload.email).toLowerCase(), name: payload.name || payload.email };
}

export function requireUser(request, env) {
  if (!sessionSecret(env)) throw httpError(503, 'PMS_SESSION_SECRET is not configured.');
  const user = readSession(request, env);
  if (!user) throw httpError(401, 'Sign in required.');
  if (!isStaffEmail(user.email, env)) throw httpError(403, 'This account is not on the staff list.');
  return user;
}

export function signSession(user, env, ttlMs = 12 * 60 * 60 * 1000) {
  return signPayload({
    typ: 'session',
    email: user.email,
    name: user.name || user.email,
    exp: Date.now() + ttlMs,
  }, sessionSecret(env));
}

export function signState(purpose, email, env) {
  return signPayload({
    typ: 'state',
    purpose,
    email: email || '',
    exp: Date.now() + 10 * 60 * 1000,
  }, sessionSecret(env));
}

export function readState(token, env) {
  return readPayload(token, sessionSecret(env), 'state');
}
