const User = require('../models/User');
const PrivacyRequest = require('../models/PrivacyRequest');
const ApiError = require('../utils/apiError');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { disconnectUser } = require('../sockets');
const { clearAuthCookie } = require('../utils/cookieAuth');
const privacy = require('../services/privacyService');

exports.notice = async (_req, res) => ok(res, privacy.notice());

exports.acceptConsent = async (req, res) => {
  const user = await User.findById(req.user._id).select('+tokenVersion');
  const { purpose, version, context } = req.valid.body;
  await privacy.recordConsent(user, {
    purpose,
    version: version || privacy.notice().version,
    context: context || 'privacy_settings',
    ip: req.ip,
  });
  await audit(req, 'privacy.consent_recorded', 'User', user._id, {
    patient: req.user.role === 'patient' ? user._id : undefined,
    metadata: { purpose, version: version || privacy.notice().version },
  });
  ok(res, { consent: user.consents[user.consents.length - 1], consents: user.consents }, 201);
};

exports.withdrawConsent = async (req, res) => {
  const user = await User.findById(req.user._id).select('+tokenVersion');
  const { purpose, note } = req.valid.body;
  await privacy.withdrawConsent(user, { purpose, note });
  await audit(req, 'privacy.consent_withdrawn', 'User', user._id, {
    patient: req.user.role === 'patient' ? user._id : undefined,
    metadata: { purpose },
  });
  ok(res, { withdrawal: user.consentWithdrawals[user.consentWithdrawals.length - 1] });
};

exports.exportData = async (req, res) => {
  // The request record is created first so the exported bundle includes the export itself in
  // the subject's privacy-request history. It is only marked completed once the bundle exists.
  const request = await PrivacyRequest.create({
    user: req.user._id,
    type: 'export',
    status: 'processing',
    details: { format: 'json' },
    processedBy: req.user._id,
    processedAt: new Date(),
  });
  let bundle;
  try {
    bundle = await privacy.buildExport(req.user._id);
  } catch (err) {
    request.status = 'rejected';
    request.decisionNote = 'Export generation failed';
    await request.save();
    throw err;
  }
  request.status = 'completed';
  await request.save();
  await audit(req, 'privacy.data_exported', 'PrivacyRequest', request._id, {
    patient: req.user._id, metadata: { format: 'json' },
  });
  ok(res, { request, bundle });
};

exports.listRequests = async (req, res) => {
  const { items, meta } = await paginate(PrivacyRequest, { user: req.user._id }, req.valid.query);
  ok(res, items, 200, meta);
};

exports.createRequest = async (req, res) => {
  const {
    type, reason, details, purpose,
  } = req.valid.body;

  if (type === 'export') {
    const bundle = await privacy.buildExport(req.user._id);
    const request = await PrivacyRequest.create({
      user: req.user._id,
      type: 'export',
      status: 'completed',
      reason,
      details: { format: 'json' },
      processedBy: req.user._id,
      processedAt: new Date(),
    });
    await audit(req, 'privacy.data_exported', 'PrivacyRequest', request._id, {
      patient: req.user._id, metadata: { format: 'json' },
    });
    ok(res, { request, bundle }, 201);
    return;
  }

  if (type === 'consent_withdrawal') {
    const user = await User.findById(req.user._id).select('+tokenVersion');
    await privacy.withdrawConsent(user, { purpose, note: reason });
    const request = await PrivacyRequest.create({
      user: req.user._id,
      type,
      status: 'completed',
      reason,
      details: { purpose },
      processedBy: req.user._id,
      processedAt: new Date(),
    });
    await audit(req, 'privacy.consent_withdrawn', 'PrivacyRequest', request._id, {
      patient: req.user._id, metadata: { purpose },
    });
    ok(res, request, 201);
    return;
  }

  if (type === 'erasure') {
    // Patients can erase their own account immediately. Staff accounts are tied to
    // organization/clinical accountability, so their request is reviewed by a platform admin.
    if (req.user.role !== 'patient') {
      const request = await PrivacyRequest.create({
        user: req.user._id, type, status: 'pending', reason, details,
      });
      await audit(req, 'privacy.erasure_requested', 'PrivacyRequest', request._id, {
        patient: req.user._id,
      });
      ok(res, request, 202);
      return;
    }
    const user = await User.findById(req.user._id).select('+tokenVersion');
    const request = await PrivacyRequest.create({
      user: user._id,
      type: 'erasure',
      status: 'processing',
      reason,
      details,
      processedBy: user._id,
      processedAt: new Date(),
    });
    const summary = await privacy.eraseAccount(user, { req });
    request.status = 'completed';
    request.decisionNote = 'Self-service erasure completed';
    request.details = { ...(details || {}), ...summary };
    await request.save();
    await audit(req, 'privacy.erasure_completed', 'PrivacyRequest', request._id, {
      patient: user._id,
      metadata: {
        cancelledUpcomingAppointments: summary.cancelledUpcomingAppointments,
        retained: 'clinical_and_financial_records_under_pseudonymous_id',
      },
    });
    disconnectUser(user.id);
    clearAuthCookie(req, res);
    ok(res, { request, ...summary }, 200);
    return;
  }

  // Correction requests are reviewed by support/admin so clinical records keep an audit trail.
  const request = await PrivacyRequest.create({
    user: req.user._id, type, status: 'pending', reason, details,
  });
  await audit(req, 'privacy.correction_requested', 'PrivacyRequest', request._id, {
    patient: req.user._id,
  });
  ok(res, request, 201);
};

exports.adminList = async (req, res) => {
  const {
    status, type, ...page
  } = req.valid.query;
  const filter = {
    ...(status && { status }),
    ...(type && { type }),
  };
  const { items, meta } = await paginate(PrivacyRequest, filter, page, {
    populate: { path: 'user', select: 'name email role' },
  });
  ok(res, items, 200, meta);
};

exports.adminUpdate = async (req, res) => {
  const request = await PrivacyRequest.findById(req.valid.params.id);
  if (!request) throw ApiError.notFound('Privacy request');
  const { status, decisionNote } = req.valid.body;
  let summary;
  // Completing a staff erasure request is the point at which the account is actually
  // anonymised. Patient self-erasure requests are already completed immediately.
  if (request.type === 'erasure' && status === 'completed') {
    const user = await User.findById(request.user).select('+tokenVersion');
    if (user && !user.erasedAt) summary = await privacy.eraseAccount(user, { req });
  }
  request.status = status;
  if (decisionNote !== undefined) request.decisionNote = decisionNote;
  if (summary) request.details = { ...(request.details || {}), ...summary };
  request.processedBy = req.user._id;
  request.processedAt = new Date();
  await request.save();
  await audit(req, `privacy.request_${status}`, 'PrivacyRequest', request._id, {
    patient: request.user, metadata: { type: request.type, status },
  });
  if (summary) {
    disconnectUser(String(request.user));
    await audit(req, 'privacy.erasure_completed', 'PrivacyRequest', request._id, {
      metadata: {
        cancelledUpcomingAppointments: summary.cancelledUpcomingAppointments,
        retained: 'clinical_and_financial_records_under_pseudonymous_id',
      },
    });
  }
  ok(res, request);
};
