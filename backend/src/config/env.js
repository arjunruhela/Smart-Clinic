require('dotenv').config({ quiet: true });

const num = (value, fallback) => (Number.isFinite(Number(value)) && value !== '' && value != null ? Number(value) : fallback);
const bool = (value, fallback = false) => {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).trim().toLowerCase());
};
const durationMs = (value, fallbackMs) => {
  const match = /^(\d+)\s*(s|m|h|d)?$/i.exec(String(value || '').trim());
  if (!match) return fallbackMs;
  const unit = (match[2] || 's').toLowerCase();
  const factor = { s: 1000, m: 60000, h: 3600000, d: 86400000 }[unit] || 1000;
  return Number(match[1]) * factor;
};

// REMINDER_LEAD_MINUTES replaces the older REMINDER_HOURS_BEFORE setting. When only the old
// variable is present it is still honoured (in hours); the default is a 1-hour reminder.
const reminderLeadMinutes = process.env.REMINDER_LEAD_MINUTES != null && process.env.REMINDER_LEAD_MINUTES !== ''
  ? num(process.env.REMINDER_LEAD_MINUTES, 60)
  : num(process.env.REMINDER_HOURS_BEFORE, 1) * 60;

// Optional LLM provider (OpenAI-compatible Chat Completions API). The key stays server-side.
// When no key is configured every AI feature still works deterministically from real data.
// External providers are opt-in only: even with a key configured, AI_PROVIDER !== 'rules'
// AND AI_EXTERNAL_OPT_IN=true are both required (see aiConfig.isLlmConfigured).
const aiProviderRaw = (process.env.AI_PROVIDER || '').trim().toLowerCase();
const aiApiKey = (process.env.AI_API_KEY || '').trim();
const ai = {
  provider: aiProviderRaw || (aiApiKey ? 'openai' : 'rules'),
  apiKey: aiApiKey,
  externalOptIn: bool(process.env.AI_EXTERNAL_OPT_IN, false),
  baseUrl: (process.env.AI_BASE_URL || 'https://api.openai.com/v1').replace(/\/+$/, ''),
  model: (process.env.AI_MODEL || 'gpt-4o-mini').trim(),
  timeoutMs: Math.min(60000, Math.max(2000, num(process.env.AI_TIMEOUT_MS, 20000))),
  maxTokens: Math.min(4000, Math.max(64, num(process.env.AI_MAX_TOKENS, 500))),
  contextMessages: Math.min(40, Math.max(2, num(process.env.AI_CONTEXT_MESSAGES, 12))),
  rateLimitWindowMinutes: Math.min(120, Math.max(1, num(process.env.AI_RATE_LIMIT_WINDOW_MINUTES, 15))),
  rateLimitMax: Math.min(1000, Math.max(1, num(process.env.AI_RATE_LIMIT_MAX, 240))),
  voiceProvider: (process.env.AI_VOICE_PROVIDER || 'browser').trim().toLowerCase(),
  maxMessageChars: Math.min(4000, Math.max(200, num(process.env.AI_MAX_MESSAGE_CHARS, 1500))),
  historyMessages: Math.min(100, Math.max(10, num(process.env.AI_HISTORY_MESSAGES, 40))),
};

// Data-retention configuration (days). 0 disables the TTL index for that collection, which must
// only be used with an equivalent external archival/erasure process.
const retentionDays = (value, fallback) => {
  const n = num(value, fallback);
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : fallback;
};

const nodeEnv = process.env.NODE_ENV || 'development';
const jwtExpiresIn = process.env.JWT_EXPIRES_IN || '8h';
const instanceCount = num(process.env.INSTANCE_COUNT, 1);

// In-memory rate limiting and Socket.IO without a shared adapter only work for one process.
// Refuse to start a multi-instance deployment silently, because it would weaken rate limits
// and break realtime fan-out. A shared Redis-backed adapter/store is required to lift this.
if (!Number.isInteger(instanceCount) || instanceCount < 1) {
  throw new Error('INSTANCE_COUNT must be a positive integer');
}
if (instanceCount > 1) {
  throw new Error('INSTANCE_COUNT>1 requires a shared rate-limit store and Socket.IO adapter; this build supports a single instance only');
}

const env = {
  nodeEnv,
  port: num(process.env.PORT, 4000),
  appUrl: (process.env.APP_URL || 'http://localhost:5173').replace(/\/+$/, ''),
  mongoUri: process.env.MONGO_URI,
  jwtSecret: process.env.JWT_SECRET,
  jwtExpiresIn,
  jwtExpiresMs: durationMs(jwtExpiresIn, 8 * 3600000),
  bcryptRounds: num(process.env.BCRYPT_ROUNDS, 12),
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: num(process.env.TRUST_PROXY, 0),
  instanceCount,
  ai,
  smtp: {
    host: process.env.SMTP_HOST,
    port: num(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER,
    pass: process.env.SMTP_PASS,
  },
  mailFrom: process.env.MAIL_FROM || 'SmartClinic Demo <no-reply@smartclinic.test>',
  reminderLeadMinutes: Math.min(2880, Math.max(5, Math.round(reminderLeadMinutes))),
  reminderMaxAttempts: Math.min(20, Math.max(1, num(process.env.REMINDER_MAX_ATTEMPTS, 5))),
  reminderBackfillBatch: Math.min(2000, Math.max(50, num(process.env.REMINDER_BACKFILL_BATCH, 500))),
  razorpay: {
    keyId: process.env.RAZORPAY_KEY_ID || '',
    keySecret: process.env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
    apiBase: (process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com').replace(/\/+$/, ''),
  },
  vapid: {
    publicKey: process.env.VAPID_PUBLIC_KEY || '',
    privateKey: process.env.VAPID_PRIVATE_KEY || '',
    subject: process.env.VAPID_SUBJECT || 'mailto:admin@smartclinic.test',
  },
  cookie: {
    name: process.env.SESSION_COOKIE_NAME || 'smartclinic_session',
    // Secure is forced on outside development/test (production must be HTTPS).
    secure: bool(process.env.COOKIE_SECURE, nodeEnv === 'production'),
    sameSite: 'lax',
    maxAgeMs: durationMs(jwtExpiresIn, 8 * 3600000),
  },
  payment: {
    // How long a single open Razorpay order may be reused before it is expired locally.
    orderTtlMinutes: Math.min(120, Math.max(5, num(process.env.PAYMENT_ORDER_TTL_MINUTES, 15))),
  },
  authTokens: {
    verifyEmailMinutes: Math.min(1440, Math.max(10, num(process.env.EMAIL_VERIFY_TTL_MINUTES, 60))),
    passwordResetMinutes: Math.min(120, Math.max(5, num(process.env.PASSWORD_RESET_TTL_MINUTES, 30))),
    changeEmailMinutes: Math.min(1440, Math.max(10, num(process.env.EMAIL_CHANGE_TTL_MINUTES, 60))),
  },
  privacy: {
    noticeVersion: process.env.PRIVACY_NOTICE_VERSION || '2026-12-28-v1',
    grievanceOfficer: process.env.GRIEVANCE_OFFICER_NAME || 'Grievance Officer (to be appointed)',
    grievanceEmail: process.env.GRIEVANCE_EMAIL || 'grievance@example.invalid',
    grievancePhone: process.env.GRIEVANCE_PHONE || '',
    dpoEmail: process.env.DPO_EMAIL || process.env.GRIEVANCE_EMAIL || 'dpo@example.invalid',
    retentionSummary: process.env.PRIVACY_RETENTION_SUMMARY || 'Clinical and financial records are retained as required for medical and accounting purposes. AI conversations, notifications and audit logs use configurable retention periods.',
  },
  retention: {
    aiConversationDays: retentionDays(process.env.AI_CONVERSATION_RETENTION_DAYS, 90),
    auditLogDays: retentionDays(process.env.AUDIT_RETENTION_DAYS, 1825),
    notificationDays: retentionDays(process.env.NOTIFICATION_RETENTION_DAYS, 365),
    authTokenDays: retentionDays(process.env.AUTH_TOKEN_RETENTION_DAYS, 2),
  },
  shutdownTimeoutMs: Math.min(60000, Math.max(1000, num(process.env.SHUTDOWN_TIMEOUT_MS, 15000))),
};

env.isTest = env.nodeEnv === 'test';
env.isProduction = env.nodeEnv === 'production';

if (!env.jwtSecret || env.jwtSecret.length < 32) {
  throw new Error('JWT_SECRET must be set and at least 32 characters long');
}

module.exports = env;
