const ApiError = require('../utils/apiError');
const { userFromToken } = require('../utils/token');
const { getAuthCookie, assertSafeOrigin } = require('../utils/cookieAuth');

const SAFE_METHODS = ['GET', 'HEAD', 'OPTIONS'];

async function authenticate(req, _res, next) {
  const [scheme, bearer] = (req.headers.authorization || '').split(' ');
  let token = null;
  let viaCookie = false;
  if (scheme === 'Bearer' && bearer) {
    token = bearer;
  } else {
    token = getAuthCookie(req);
    viaCookie = Boolean(token);
  }
  if (!token) throw ApiError.unauthorized();
  // Cookie-authenticated mutations need a same-origin Origin/Referer (CSRF defence).
  if (viaCookie && !SAFE_METHODS.includes(req.method)) assertSafeOrigin(req);
  req.user = await userFromToken(token);
  req.authVia = viaCookie ? 'cookie' : 'bearer';
  req.authToken = token;
  next();
}

const authorize = (...roles) => (req, _res, next) => {
  if (!roles.includes(req.user.role)) throw ApiError.forbidden();
  next();
};

module.exports = { authenticate, authorize };
