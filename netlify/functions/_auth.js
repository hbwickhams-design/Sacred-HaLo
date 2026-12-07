/** Password + signed-cookie session for the shop back office. */

const crypto = require('crypto');

const COOKIE = 'shalo_admin';
const MAX_AGE_SECONDS = 60 * 60 * 12; // 12 hours

function configured() {
  return Boolean(process.env.ADMIN_PASSWORD);
}

function secret() {
  return process.env.ADMIN_SESSION_SECRET || process.env.ADMIN_PASSWORD || '';
}

function sign(payload) {
  return crypto.createHmac('sha256', secret()).update(payload).digest('base64url');
}

function createCookie() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + MAX_AGE_SECONDS * 1000 })).toString('base64url');
  const value = payload + '.' + sign(payload);
  return `${COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${MAX_AGE_SECONDS}`;
}

function clearCookie() {
  return `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

function parseCookies(header) {
  const out = {};
  String(header || '')
    .split(';')
    .forEach((part) => {
      const index = part.indexOf('=');
      if (index === -1) return;
      out[part.slice(0, index).trim()] = part.slice(index + 1).trim();
    });
  return out;
}

function safeEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

function checkPassword(candidate) {
  if (!configured()) return false;
  const expected = crypto.createHash('sha256').update(String(process.env.ADMIN_PASSWORD)).digest();
  const given = crypto.createHash('sha256').update(String(candidate || '')).digest();
  return crypto.timingSafeEqual(expected, given);
}

function isAuthenticated(event) {
  if (!configured()) return false;
  const raw = parseCookies(event.headers && (event.headers.cookie || event.headers.Cookie))[COOKIE];
  if (!raw) return false;
  const [payload, signature] = raw.split('.');
  if (!payload || !signature) return false;
  if (!safeEqual(signature, sign(payload))) return false;
  try {
    const { exp } = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return typeof exp === 'number' && exp > Date.now();
  } catch (error) {
    return false;
  }
}

function json(statusCode, body, headers) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(headers || {})
    },
    body: JSON.stringify(body)
  };
}

module.exports = {
  COOKIE,
  configured,
  createCookie,
  clearCookie,
  checkPassword,
  isAuthenticated,
  json
};
