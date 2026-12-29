const jwt = require('jsonwebtoken');
const env = require('../config/env');
const User = require('../models/User');
const ApiError = require('./apiError');

const signToken = (user) =>
  jwt.sign({ sub: user.id, v: user.tokenVersion }, env.jwtSecret, { expiresIn: env.jwtExpiresIn, algorithm: 'HS256' });

// Shared by HTTP and Socket.IO. The role is always read from the database, never trusted from the token.
async function userFromToken(token) {
  let payload;
  try {
    payload = jwt.verify(token, env.jwtSecret, { algorithms: ['HS256'] });
  } catch {
    throw ApiError.unauthorized('Invalid or expired token');
  }
  const user = await User.findById(payload.sub).select('+tokenVersion');
  if (!user || !user.isActive || user.tokenVersion !== payload.v) {
    throw ApiError.unauthorized('Session is no longer valid');
  }
  return user;
}

module.exports = { signToken, userFromToken };
