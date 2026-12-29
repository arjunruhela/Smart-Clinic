const env = require('../config/env');

// Log only messages and identifiers: never request bodies, tokens or patient data.
const write = (level, message) => {
  if (!env.isTest) console[level](`${new Date().toISOString()} [${level}] ${message}`);
};

module.exports = {
  info: (m) => write('log', m),
  warn: (m) => write('warn', m),
  error: (m) => write('error', m),
};
