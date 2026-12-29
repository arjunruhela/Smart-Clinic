const { rateLimit } = require('express-rate-limit');
const env = require('../config/env');

const limiter = (windowMs, limit) => rateLimit({
  windowMs,
  limit,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  skip: () => env.isTest,
  message: { success: false, error: { code: 'RATE_LIMITED', message: 'Too many requests, try again later' } },
});

module.exports = {
  apiLimiter: limiter(15 * 60 * 1000, 600),
  authLimiter: limiter(15 * 60 * 1000, 20),
  // AI endpoints get their own tighter budget (configurable via AI_RATE_LIMIT_*).
  aiLimiter: limiter(
    Math.max(1, env.ai.rateLimitWindowMinutes) * 60 * 1000,
    Math.max(1, env.ai.rateLimitMax),
  ),
};
