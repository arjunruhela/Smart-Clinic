const crypto = require('crypto');
const bcrypt = require('bcrypt');
const env = require('../config/env');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const Notification = require('../models/Notification');
const PushSubscription = require('../models/PushSubscription');
const AiConversation = require('../models/AiConversation');
const AuthToken = require('../models/AuthToken');
const PrivacyRequest = require('../models/PrivacyRequest');
const { isLlmConfigured } = require('../ai/config/aiConfig');

const CONSENT_PURPOSES = ['account_and_care', 'ai_assistant', 'voice_input', 'external_ai'];

function latestDate(entries, field) {
  let max = 0;
  for (const entry of entries || []) {
    const value = new Date(entry[field]).getTime();
    if (Number.isFinite(value) && value > max) max = value;
  }
  return max;
}

/**
 * True when the user has accepted `purpose` for the current (or given) privacy notice
 * version and has not withdrawn it afterwards. Withdrawal is recorded separately so
 * the consent history stays append-only and auditable.
 */
function hasActiveConsent(user, purpose, version = env.privacy.noticeVersion) {
  if (!user) return false;
  const accepted = (user.consents || []).filter((c) => c.purpose === purpose && c.version === version);
  const acceptedAt = latestDate(accepted, 'acceptedAt');
  if (!acceptedAt) return false;
  const withdrawnAt = latestDate((user.consentWithdrawals || []).filter((w) => w.purpose === purpose), 'withdrawnAt');
  return acceptedAt > withdrawnAt;
}

async function recordConsent(user, {
  purpose = 'account_and_care', version = env.privacy.noticeVersion, context = 'settings', ip,
} = {}) {
  user.consents.push({
    version,
    purpose,
    acceptedAt: new Date(),
    ...(ip && { ip: String(ip).slice(0, 80) }),
    ...(context && { context: String(context).slice(0, 80) }),
  });
  if (purpose === 'account_and_care') user.privacyNoticeVersion = version;
  await user.save();
  return user;
}

async function withdrawConsent(user, { purpose, note } = {}) {
  user.consentWithdrawals.push({
    purpose,
    withdrawnAt: new Date(),
    ...(note && { note: String(note).slice(0, 300) }),
  });
  await user.save();
  return user;
}

function notice() {
  return {
    version: env.privacy.noticeVersion,
    title: 'SmartClinic Privacy Notice',
    summary: 'SmartClinic processes your personal and health information to deliver appointments, clinical records, billing and the services you request. AI features run on deterministic rules by default; optional external AI processing requires explicit configuration and your consent. Voice input uses your browser\'s speech recognition and may be processed by your browser provider.',
    purposes: [
      { id: 'account_and_care', label: 'Account, appointments, clinical records and billing' },
      { id: 'ai_assistant', label: 'Using the in-app AI assistants (rules-based by default)' },
      { id: 'voice_input', label: 'Using browser speech-to-text for voice input' },
      { id: 'external_ai', label: 'Optional external AI provider processing (only if enabled by the operator and you consent)' },
    ],
    retention: {
      aiConversationDays: env.retention.aiConversationDays,
      notificationDays: env.retention.notificationDays,
      auditLogDays: env.retention.auditLogDays,
      authTokenDays: env.retention.authTokenDays,
      summary: env.privacy.retentionSummary,
    },
    rights: [
      'Request a copy/export of your account and health records',
      'Request correction of inaccurate information',
      'Withdraw consent for optional processing',
      'Request erasure of your account (clinical and financial records that must be retained by law are kept under a pseudonymous identifier)',
      'Raise a grievance with the contact below',
    ],
    grievance: {
      officer: env.privacy.grievanceOfficer,
      email: env.privacy.grievanceEmail,
      phone: env.privacy.grievancePhone || null,
      dpoEmail: env.privacy.dpoEmail,
    },
    ai: {
      defaultProvider: 'rules',
      // Reflects the live deployment: external AI only counts as enabled when the operator
      // opted in, configured a provider and supplied a server-side key.
      externalProviderEnabled: isLlmConfigured(),
      voice: 'Browser Web Speech API; audio processing may occur on the browser vendor\'s servers depending on browser and device.',
      legalReviewStatus: 'pending_qualified_counsel',
    },
    legalReviewStatus: 'pending_qualified_counsel',
    updatedAt: '2026-12-28',
  };
}

function cleanDoc(doc) {
  if (!doc) return doc;
  const out = typeof doc.toObject === 'function' ? doc.toObject() : { ...doc };
  delete out.passwordHash;
  delete out.tokenVersion;
  delete out.__v;
  delete out.slotKeys;
  delete out.patientKeys;
  delete out.walkInKey;
  return out;
}

/** Builds a portable JSON bundle of the user's own data for access/portability requests. */
async function buildExport(userId) {
  const [user, appointments, consultations, prescriptions, invoices, payments, refunds, notifications, conversations, requests] = await Promise.all([
    User.findById(userId).lean(),
    Appointment.find({ patient: userId }).sort({ startAt: -1 }).lean(),
    Consultation.find({ patient: userId }).sort({ createdAt: -1 }).lean(),
    Prescription.find({ patient: userId }).sort({ createdAt: -1 }).lean(),
    Invoice.find({ patient: userId }).sort({ createdAt: -1 }).lean(),
    Payment.find({ patient: userId }).sort({ createdAt: -1 }).lean(),
    Refund.find({ patient: userId }).sort({ createdAt: -1 }).lean(),
    Notification.find({ user: userId }).sort({ createdAt: -1 }).limit(1000).lean(),
    AiConversation.find({ user: userId }).sort({ updatedAt: -1 }).lean(),
    PrivacyRequest.find({ user: userId }).sort({ createdAt: -1 }).lean(),
  ]);
  return {
    generatedAt: new Date().toISOString(),
    subject: { id: String(userId) },
    profile: cleanDoc(user),
    appointments: appointments.map(cleanDoc),
    consultations: consultations.map(cleanDoc),
    prescriptions: prescriptions.map(cleanDoc),
    invoices: invoices.map(cleanDoc),
    payments: payments.map(cleanDoc),
    refunds: refunds.map(cleanDoc),
    notifications: notifications.map(cleanDoc),
    aiConversations: conversations.map(cleanDoc),
    privacyRequests: requests.map(cleanDoc),
  };
}

/**
 * Self-service erasure for a patient account. Direct identifiers are irreversibly removed,
 * sessions are revoked and non-clinical auxiliary data is deleted. Clinical and financial
 * records that must be retained for medical/accounting purposes stay linked only to the
 * pseudonymous user id.
 */
async function eraseAccount(user, { req } = {}) {
  const now = new Date();
  const upcoming = await Appointment.find({
    patient: user._id, status: 'booked', startAt: { $gt: now },
  }).select('_id').lean();
  const passwordHash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), env.bcryptRounds);
  user.name = 'Erased user';
  user.email = undefined;
  user.phone = undefined;
  user.patientProfile = undefined;
  user.pendingEmail = undefined;
  user.passwordHash = passwordHash;
  user.isActive = false;
  user.emailVerifiedAt = undefined;
  user.emailVerificationRequired = false;
  user.privacyNoticeVersion = undefined;
  user.consents = [];
  user.consentWithdrawals = [];
  user.tokenVersion = (user.tokenVersion || 0) + 1;
  user.erasedAt = now;
  await user.save();

  await Promise.all([
    Appointment.updateMany(
      { patient: user._id, status: 'booked', startAt: { $gt: now } },
      { $set: { status: 'cancelled', cancelReason: 'Patient account erased' } },
    ),
    AiConversation.deleteMany({ user: user._id }),
    Notification.deleteMany({ user: user._id }),
    PushSubscription.deleteMany({ user: user._id }),
    AuthToken.deleteMany({ user: user._id }),
  ]);
  if (upcoming.length) {
    const { cancelReminder } = require('./reminderJob');
    for (const appointment of upcoming) await cancelReminder(appointment._id, 'patient_erased');
  }

  return {
    erasedAt: now,
    retained: 'Clinical and financial records required for medical and accounting purposes are retained under a pseudonymous identifier.',
    cancelledUpcomingAppointments: upcoming.length,
  };
}

module.exports = {
  CONSENT_PURPOSES,
  hasActiveConsent,
  recordConsent,
  withdrawConsent,
  notice,
  buildExport,
  eraseAccount,
  cleanDoc,
};
