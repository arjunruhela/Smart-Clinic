const bcrypt = require('bcrypt');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const AuditLog = require('../models/AuditLog');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { clinicAnalytics } = require('../services/analyticsService');
const { requireApprovedOrg } = require('../services/accessService');
const { disconnectUser } = require('../sockets');

// Staff can only be created for or assigned to an approved, active organization.
async function requireClinic(clinicId) {
  const clinic = await Clinic.findOne({ _id: clinicId, isActive: true }).select('approvalStatus').lean();
  if (!clinic) throw ApiError.notFound('Clinic');
  if (clinic.approvalStatus !== 'approved') throw ApiError.conflict('Organization must be approved before staff can be assigned to it');
}

exports.createStaff = async (req, res) => {
  const { password, clinicId, ...data } = req.valid.body;
  if (clinicId) await requireClinic(clinicId);
  if (await User.exists({ email: data.email })) throw ApiError.conflict('An account with this email already exists');
  const user = await User.create({ ...data, clinic: clinicId, passwordHash: await bcrypt.hash(password, env.bcryptRounds) });
  await audit(req, 'permission.staff_created', 'User', user._id, { metadata: { role: user.role } });
  ok(res, user, 201);
};

exports.listUsers = async (req, res) => {
  const { role, ...page } = req.valid.query;
  // Medical profile fields are not needed for account administration.
  const { items, meta } = await paginate(User, role ? { role } : {}, page, { select: 'name email phone role clinic isActive createdAt' });
  ok(res, items, 200, meta);
};

exports.updateUser = async (req, res) => {
  const { id } = req.valid.params;
  const { isActive, clinicId } = req.valid.body;
  if (id === req.user.id) throw ApiError.badRequest('You cannot change your own account here');
  const user = await User.findById(id).select('+tokenVersion');
  if (!user) throw ApiError.notFound('User');
  if (clinicId) {
    if (!['receptionist', 'org_admin'].includes(user.role)) throw ApiError.badRequest('Only organization staff are assigned a clinic here');
    await requireClinic(clinicId);
    user.clinic = clinicId;
  }
  if (isActive !== undefined) {
    user.isActive = isActive;
    if (user.role === 'doctor') await Doctor.updateOne({ user: user._id }, { isActive });
  }
  user.tokenVersion += 1; // existing sessions must not keep old permissions
  await user.save();
  disconnectUser(user.id);
  await audit(req, 'permission.user_updated', 'User', user._id, { metadata: { isActive, clinicId } });
  ok(res, user);
};

exports.analytics = async (req, res) => {
  const query = { ...req.valid.query };
  // Organization admins are always scoped to their own (approved) organization.
  if (req.user.role === 'org_admin') {
    const clinic = await requireApprovedOrg(req.user);
    query.clinicId = String(clinic._id);
  }
  ok(res, await clinicAnalytics(query));
};

exports.auditLogs = async (req, res) => {
  const {
    patientId, actorId, action, clinicId, ...page
  } = req.valid.query;
  let clinic = clinicId || undefined;
  if (req.user.role === 'org_admin') {
    const org = await requireApprovedOrg(req.user);
    clinic = String(org._id);
  }
  const filter = {
    ...(patientId && { patient: patientId }),
    ...(actorId && { actor: actorId }),
    ...(action && { action }),
    ...(clinic && { clinic }),
  };
  const { items, meta } = await paginate(AuditLog, filter, page);
  ok(res, items, 200, meta);
};
