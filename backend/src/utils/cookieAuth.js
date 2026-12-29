const env = require('../config/env');

// Session JWTs are delivered in an HttpOnly, SameSite=Lax cookie so client-side scripts
// cannot read them. The Bearer header remains supported for non-browser API clients.
const COOKIE_NAME = env.cookie.name;

function parseCookies(header = '') {
  const out = {};
  String(header || '').split(';').forEach((part) => {
    const index = part.indexOf('=');
    if (index === -1) return;
    const key = part.slice(0, index).trim();
    if (!key) return;
    try {
      out[key] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      out[key] = part.slice(index + 1).trim();
    }
  });
  return out;
}

function getAuthCookie(req) {
  return parseCookies(req.headers?.cookie)[COOKIE_NAME] || null;
}

function cookieOptions() {
  return {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    maxAge: env.cookie.maxAgeMs,
    path: '/',
  };
}

function setAuthCookie(_req, res, token) {
  res.cookie(COOKIE_NAME, token, cookieOptions());
}

function clearAuthCookie(_req, res) {
  res.clearCookie(COOKIE_NAME, {
    httpOnly: true,
    secure: env.cookie.secure,
    sameSite: env.cookie.sameSite,
    path: '/',
  });
}

// Non-browser API clients may explicitly request a Bearer token in the JSON response.
// Browsers get the cookie only, so the token is never exposed to page scripts.
const wantsBearer = (req) => String(req.headers['x-auth-mode'] || '').toLowerCase() === 'bearer';

function issueSession(req, res, user, payload = {}) {
  const token = require('./token').signToken(user);
  const body = { ...payload, ...(!payload.user ? { user } : {}) };
  if (wantsBearer(req)) return { ...body, token };
  setAuthCookie(req, res, token);
  return body;
}

function allowedOrigins(req) {
  const origins = new Set();
  const add = (value) => {
    if (!value) return;
    try { origins.add(new URL(value).origin); } catch { /* ignore malformed */ }
  };
  for (const origin of env.corsOrigins) add(origin);
  add(env.appUrl);
  const host = req.headers.host;
  if (host) {
    add(`${req.protocol}://${host}`);
    add(`http://${host}`);
    add(`https://${host}`);
  }
  return origins;
}

// CSRF defence for cookie-authenticated state-changing requests: the browser must send an
// Origin (or Referer) belonging to this API or one of the configured frontend origins.
function assertSafeOrigin(req) {
  const ApiError = require('./apiError');
  let candidate = req.headers.origin || '';
  if (!candidate && req.headers.referer) {
    try { candidate = new URL(req.headers.referer).origin; } catch { candidate = ''; }
  }
  if (!candidate) {
    throw new ApiError(403, 'CSRF_ORIGIN_MISSING', 'Request origin could not be verified');
  }
  let origin;
  try { origin = new URL(candidate).origin; } catch {
    throw new ApiError(403, 'CSRF_ORIGIN_INVALID', 'Request origin is invalid');
  }
  if (!allowedOrigins(req).has(origin)) {
    throw new ApiError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-site request blocked');
  }
}

module.exports = {
  COOKIE_NAME,
  parseCookies,
  getAuthCookie,
  cookieOptions,
  setAuthCookie,
  clearAuthCookie,
  wantsBearer,
  issueSession,
  allowedOrigins,
  assertSafeOrigin,
};
