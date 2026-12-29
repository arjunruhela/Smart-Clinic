const nodemailer = require('nodemailer');
const env = require('../config/env');
const logger = require('../utils/logger');

const transport = env.smtp.host && !env.isTest
  ? nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.port === 465,
    auth: env.smtp.user ? { user: env.smtp.user, pass: env.smtp.pass } : undefined,
  })
  : null;

async function sendEmail(to, subject, text) {
  if (!transport || !to) return 'skipped';
  try {
    await transport.sendMail({ from: env.mailFrom, to, subject, text });
    return 'sent';
  } catch (err) {
    logger.warn(`Email delivery failed (${err.code || 'unknown'})`);
    return 'failed';
  }
}

module.exports = { sendEmail };
