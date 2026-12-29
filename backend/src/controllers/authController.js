const crypto = require('crypto');
const bcrypt = require('bcrypt');
const User = require('../models/User');
const AuthToken = require('../models/AuthToken');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const { ok } = require('../utils/respond');
const { disconnectUser } = require('../sockets');
const { audit } = require('../services/auditService');
const emailService = require('../services/emailService');
const {
  issueSession, setAuthCookie, clearAuthCookie,
} = require('../utils/cookieAuth');

// Compared against when no account exists, so response time does not reveal registered emails.
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', env.bcryptRounds);

const hashToken = (token) => crypto.createHash('sha256').update(String(token)).digest('hex');

async function issueEmailToken(user, type, { email, ttlMinutes, req } = {}) {
  const raw = crypto.randomBytes(32).toString('hex');
  // Only one outstanding token per purpose; older links stop working once a new one is issued.
  await AuthToken.deleteMany({ user: user._id, type, usedAt: { $exists: false } });
  await AuthToken.create({
    user: user._id,
    type,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + ttlMinutes * 60 * 1000),
    requestIp: req?.ip,
    ...(email && { email }),
  });
  return raw;
}

async function findValidToken(raw, type) {
  if (!raw || typeof raw !== 'string') return null;
  const record = await AuthToken.findOne({
    tokenHash: hashToken(raw),
    type,
    usedAt: { $exists: false },
    expiresAt: { $gt: new Date() },
  });
  if (!record) return null;
  const user = await User.findById(record.user).select('+tokenVersion +passwordHash');
  if (!user || !user.isActive) return null;
  return { record, user };
}

function link(path, token) {
  return `${env.appUrl}${path}?token=${encodeURIComponent(token)}`;
}

async function sendVerificationEmail(user, req) {
  if (!user.email) return null;
  const token = await issueEmailToken(user, 'email_verification', {
    ttlMinutes: env.authTokens.verifyEmailMinutes, req,
  });
  await emailService.sendEmail(
    user.email,
    'Verify your SmartClinic email',
    `Hello ${user.name},\n\nPlease verify your email address by opening this link (valid for ${env.authTokens.verifyEmailMinutes} minutes):\n${link('/verify-email', token)}\n\nIf you did not create this account, you can ignore this email.`,
  );
  return token;
}

async function sendResetEmail(user, req) {
  const token = await issueEmailToken(user, 'password_reset', {
    ttlMinutes: env.authTokens.passwordResetMinutes, req,
  });
  await emailService.sendEmail(
    user.email,
    'Reset your SmartClinic password',
    `Hello ${user.name},\n\nUse this link to set a new password (valid for ${env.authTokens.passwordResetMinutes} minutes):\n${link('/reset-password', token)}\n\nIf you did not request this, no action is needed and your password stays unchanged.`,
  );
  return token;
}

exports.register = async (req, res) => {
  const { password, privacyAccepted: _accepted, ...data } = req.valid.body;
  if (await User.exists({ email: data.email })) throw ApiError.conflict('An account with this email already exists');
  const now = new Date();
  // The role is fixed here: public registration creates patients only.
  const user = await User.create({
    ...data,
    role: 'patient',
    passwordHash: await bcrypt.hash(password, env.bcryptRounds),
    emailVerifiedAt: null,
    emailVerificationRequired: true,
    privacyNoticeVersion: env.privacy.noticeVersion,
    consents: [{
      version: env.privacy.noticeVersion,
      purpose: 'account_and_care',
      acceptedAt: now,
      context: 'registration',
      ...(req.ip && { ip: req.ip }),
    }],
  });
  await sendVerificationEmail(user, req);
  await audit(req, 'auth.registered', 'User', user._id, {
    patient: user._id, metadata: { privacyVersion: env.privacy.noticeVersion },
  });
  const payload = issueSession(req, res, user, {
    user: user.toJSON(),
    verificationRequired: true,
  });
  ok(res, payload, 201);
};

exports.login = async (req, res) => {
  const { email, password } = req.valid.body;
  const user = await User.findOne({ email }).select('+passwordHash +tokenVersion');
  const matches = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !user.passwordHash || !matches || !user.isActive) throw ApiError.unauthorized('Invalid email or password');
  const payload = issueSession(req, res, user, {
    user: user.toJSON(),
    ...(user.emailVerificationRequired && !user.emailVerifiedAt && { emailVerificationRequired: true }),
  });
  ok(res, payload);
};

// Increments the token version, which signs the user out of every device, and clears the cookie.
exports.logout = async (req, res) => {
  await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
  disconnectUser(req.user.id);
  clearAuthCookie(req, res);
  ok(res, { message: 'Logged out' });
};

exports.me = async (req, res) => ok(res, req.user);

exports.updateMe = async (req, res) => {
  const { patientProfile, ...data } = req.valid.body;
  if (patientProfile && req.user.role !== 'patient') throw ApiError.forbidden('Only patients have a patient profile');
  req.user.set(data);
  // Set nested fields one by one so that a partial update keeps the rest.
  for (const [key, value] of Object.entries(patientProfile || {})) req.user.set(`patientProfile.${key}`, value);
  await req.user.save();
  if (patientProfile) await audit(req, 'patient.profile_updated', 'User', req.user._id, { patient: req.user._id, metadata: { fields: Object.keys(patientProfile) } });
  ok(res, req.user);
};

exports.changePassword = async (req, res) => {
  const { currentPassword, newPassword } = req.valid.body;
  const user = await User.findById(req.user._id).select('+passwordHash +tokenVersion');
  if (!(await bcrypt.compare(currentPassword, user.passwordHash))) throw ApiError.badRequest('Current password is incorrect');
  user.passwordHash = await bcrypt.hash(newPassword, env.bcryptRounds);
  user.tokenVersion += 1;
  await user.save();
  disconnectUser(user.id);
  const payload = issueSession(req, res, user, { message: 'Password updated' });
  await audit(req, 'auth.password_changed', 'User', user._id, {});
  ok(res, payload);
};

/* --------------------------- email verification --------------------------- */

exports.verifyEmail = async (req, res) => {
  const found = await findValidToken(req.valid.body.token, 'email_verification');
  if (!found) throw ApiError.badRequest('This verification link is invalid or has expired');
  const { record, user } = found;
  user.emailVerifiedAt = new Date();
  user.emailVerificationRequired = false;
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await audit(req, 'auth.email_verified', 'User', user._id, { patient: user._id });
  ok(res, { message: 'Email verified. You can now sign in.' });
};

exports.resendVerification = async (req, res) => {
  const { email } = req.valid.body;
  const user = await User.findOne({ email, isActive: true });
  if (user && user.email && (user.emailVerificationRequired || !user.emailVerifiedAt)) {
    await sendVerificationEmail(user, req);
  }
  // Generic response avoids revealing whether the email exists.
  ok(res, { message: 'If that account needs email verification, a new link has been sent.' });
};

/* ------------------------------ password reset ----------------------------- */

exports.forgotPassword = async (req, res) => {
  const { email } = req.valid.body;
  const user = await User.findOne({ email, isActive: true });
  if (user && user.email) {
    await sendResetEmail(user, req);
    await audit(req, 'auth.password_reset_requested', 'User', user._id, { patient: user._id });
  }
  ok(res, { message: 'If an account exists for that email, a password reset link has been sent.' });
};

exports.resetPassword = async (req, res) => {
  const { token, newPassword } = req.valid.body;
  const found = await findValidToken(token, 'password_reset');
  if (!found) throw ApiError.badRequest('This reset link is invalid or has expired');
  const { record, user } = found;
  user.passwordHash = await bcrypt.hash(newPassword, env.bcryptRounds);
  user.tokenVersion += 1; // revoke every existing session
  await user.save();
  record.usedAt = new Date();
  await record.save();
  await AuthToken.deleteMany({ user: user._id, type: 'password_reset', usedAt: { $exists: false } });
  disconnectUser(user.id);
  clearAuthCookie(req, res);
  await audit(req, 'auth.password_reset_completed', 'User', user._id, { patient: user._id });
  ok(res, { message: 'Password has been reset. Please sign in with your new password.' });
};

/* ------------------------------- email change ------------------------------ */

exports.requestEmailChange = async (req, res) => {
  const { newEmail, password } = req.valid.body;
  const user = await User.findById(req.user._id).select('+passwordHash +tokenVersion');
  const matches = await bcrypt.compare(password, user?.passwordHash || DUMMY_HASH);
  if (!user || !matches) throw ApiError.badRequest('Current password is incorrect');
  if (newEmail === user.email) throw ApiError.badRequest('The new email must differ from the current email');
  if (await User.exists({ email: newEmail, _id: { $ne: user._id } })) {
    throw ApiError.conflict('An account with this email already exists');
  }
  const token = await issueEmailToken(user, 'email_change', {
    email: newEmail, ttlMinutes: env.authTokens.changeEmailMinutes, req,
  });
  user.pendingEmail = newEmail;
  await user.save();
  await emailService.sendEmail(
    newEmail,
    'Confirm your new SmartClinic email address',
    `Hello ${user.name},\n\nConfirm this address as your new SmartClinic sign-in email (valid for ${env.authTokens.changeEmailMinutes} minutes):\n${link('/verify-email-change', token)}\n\nIf you did not request this change, ignore this email.`,
  );
  await audit(req, 'auth.email_change_requested', 'User', user._id, {
    patient: user._id, metadata: { newEmailDomain: String(newEmail).split('@')[1] || null },
  });
  ok(res, { message: 'A confirmation link has been sent to the new email address.', pendingEmail: newEmail });
};

exports.verifyEmailChange = async (req, res) => {
  const found = await findValidToken(req.valid.body.token, 'email_change');
  if (!found || !found.record.email) throw ApiError.badRequest('This confirmation link is invalid or has expired');
  const { record, user } = found;
  if (await User.exists({ email: record.email, _id: { $ne: user._id } })) {
    throw ApiError.conflict('An account with this email already exists');
  }
  user.email = record.email;
  user.pendingEmail = undefined;
  user.emailVerifiedAt = new Date();
  user.emailVerificationRequired = false;
  user.tokenVersion += 1; // changing the sign-in identity revokes existing sessions
  await user.save();
  record.usedAt = new Date();
  await record.save();
  disconnectUser(user.id);
  clearAuthCookie(req, res);
  await audit(req, 'auth.email_changed', 'User', user._id, { patient: user._id });
  ok(res, { message: 'Email address updated. Please sign in again.' });
};

exports._internal = {
  hashToken, issueEmailToken, sendVerificationEmail, sendResetEmail,
};
