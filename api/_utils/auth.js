/**
 * Shared auth helpers for the merged /admin panel.
 */

const crypto = require('crypto');

const COOKIE_NAME = 'jamb_admin_session';
const SESSION_HOURS = 24;

function getSecret() {
  const explicit = process.env.SESSION_SECRET || '';
  if (explicit) return explicit;
  const password = process.env.ADMIN_PASSWORD || '';
  if (!password) return '';
  // SESSION_SECRET is optional: derive a stable signing key from the admin
  // password so deployments that only set ADMIN_PASSWORD still work.
  return crypto.createHash('sha256').update('jamblab-admin-session:' + password).digest('hex');
}

function sign(data) {
  return crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
}

function createSession() {
  if (!getSecret()) return null;
  const payload = { iat: Date.now(), exp: Date.now() + SESSION_HOURS * 3600 * 1000 };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return body + '.' + sign(body);
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (!getSecret()) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [body, sig] = parts;
  if (!safeEqual(sign(body), sig)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!payload || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch (e) {
    return null;
  }
}

function parseCookies(req) {
  const header = (req && req.headers && req.headers.cookie) || '';
  const out = {};
  header.split(';').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx > -1) {
      const k = pair.slice(0, idx).trim();
      const v = pair.slice(idx + 1).trim();
      try { out[k] = decodeURIComponent(v); } catch (e) { out[k] = v; }
    }
  });
  return out;
}

function isSecureRequest(req) {
  if (!req) return true;
  const proto = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim();
  if (proto) return proto === 'https';
  if (req.socket && req.socket.encrypted) return true;
  if (req.connection && req.connection.encrypted) return true;
  // On Vercel production the forwarded header is present; default to secure.
  return process.env.VERCEL === '1';
}

function cookieAttrs(req, maxAge) {
  const secure = isSecureRequest(req) ? '; Secure' : '';
  return `HttpOnly${secure}; SameSite=Strict; Path=/; Max-Age=${maxAge}`;
}

function setSessionCookie(res, token, req) {
  const maxAge = SESSION_HOURS * 3600;
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${token}; ${cookieAttrs(req, maxAge)}`);
}

function clearSessionCookie(res, req) {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; ${cookieAttrs(req, 0)}`);
}

function getSession(req) {
  const cookies = parseCookies(req);
  return verifyToken(cookies[COOKIE_NAME]);
}

function requireAuth(req, res) {
  if (getSession(req)) return true;
  res.status(401).json({ success: false, message: 'Not authenticated' });
  return false;
}

function noStore(res) {
  res.setHeader('Cache-Control', 'no-store, max-age=0');
}

module.exports = {
  createSession,
  verifyToken,
  setSessionCookie,
  clearSessionCookie,
  getSession,
  requireAuth,
  parseCookies,
  safeEqual,
  noStore,
  COOKIE_NAME,
  SESSION_HOURS
};
