const bcrypt = require('bcrypt');
const User = require('../models/User');
const Appointment = require('../models/Appointment');
const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const { ok, paginate } = require('../utils/respond');
const { assertCanReadHistory, requireApprovedOrg } = require('../services/accessService');
const { audit } = require('../services/auditService');

const DOCTOR = { path: 'doctor', select: 'specialization user', populate: { path: 'user', select: 'name' } };

// Front-desk registration. Without a password the patient has a record but no login.
exports.register = async (req, res) => {
  const { password, ...data } = req.valid.body;
  if (data.email && (await User.exists({ email: data.email }))) throw ApiError.conflict('An account with this email already exists');
  // Patients registered by organization staff are linked to that organization for follow-up.
  // Staff of pending/rejected/inactive organizations may not register patients.
  const isOrgStaff = ['receptionist', 'org_admin'].includes(req.user.role);
  if (isOrgStaff) {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireApprovedOrg(req.user, req.user.clinic);
  }
  const homeClinic = isOrgStaff ? req.user.clinic : undefined;
  const patient = await User.create({
    ...data, role: 'patient',
    ...(homeClinic && { clinic: homeClinic }),
    ...(password && { passwordHash: await bcrypt.hash(password, env.bcryptRounds) }),
  });
  await audit(req, 'patient.registered', 'User', patient._id, { patient: patient._id });
  ok(res, { id: patient.id, name: patient.name, phone: patient.phone, email: patient.email }, 201);
};

exports.search = async (req, res) => {
  const { q, ...page } = req.valid.query;
  const pattern = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  // Only the fields reception needs to identify someone.
  const select = 'name email phone patientProfile.dateOfBirth clinic';
  const textMatch = { $or: [{ name: pattern }, { phone: pattern }] };
  if (req.user.role === 'admin') {
    const { items, meta } = await paginate(User, { role: 'patient', isActive: true, ...textMatch }, page, { sort: { name: 1 }, select });
    ok(res, items, 200, meta);
    return;
  }
  // Organization staff only find patients registered at, or previously seen by, their organization,
  // and only while that organization is approved and active.
  if (!req.user.clinic) {
    ok(res, [], 200, { ...page, total: 0 });
    return;
  }
  await requireApprovedOrg(req.user, req.user.clinic);
  const relatedIds = await Appointment.distinct('patient', { clinic: req.user.clinic });
  const filter = {
    role: 'patient',
    isActive: true,
    $and: [textMatch, { $or: [{ clinic: req.user.clinic }, { _id: { $in: relatedIds } }] }],
  };
  const { items, meta } = await paginate(User, filter, page, { sort: { name: 1 }, select });
  ok(res, items, 200, meta);
};

const patientIdFor = (req) => req.valid?.params?.id || req.user.id;

exports.history = async (req, res) => {
  const patientId = patientIdFor(req);
  let access;
  try {
    access = await assertCanReadHistory(req.user, patientId);
  } catch (err) {
    // Record denied cross-tenant / unauthorized history probes for security review.
    await audit(req, 'access.history_denied', 'User', patientId, {
      patient: patientId, metadata: { resource: 'patient_history' },
    }).catch(() => {});
    throw err;
  }
  const patient = await User.findOne({ _id: patientId, role: 'patient' });
  if (!patient) throw ApiError.notFound('Patient');
  // Doctors only see the portion of the history created at their own organization.
  // Patients always see their complete own history.
  const scoped = access.role === 'doctor';
  let appointmentIds = null;
  if (scoped) appointmentIds = await Appointment.distinct('_id', { patient: patientId, clinic: access.clinic });
  const [visits, consultations, prescriptions] = await Promise.all([
    Appointment.find({ patient: patientId, status: 'completed', ...(scoped && { clinic: access.clinic }) })
      .sort({ startAt: -1 }).limit(50).populate(DOCTOR),
    Consultation.find({ patient: patientId, ...(scoped && { appointment: { $in: appointmentIds } }) })
      .sort({ createdAt: -1 }).limit(50),
    Prescription.find({ patient: patientId, ...(scoped && { clinic: access.clinic }) })
      .sort({ createdAt: -1 }).limit(50),
  ]);
  await audit(req, 'patient.history_viewed', 'User', patient._id, {
    patient: patient._id,
    ...(scoped && { clinic: access.clinic }),
    metadata: { scope: scoped ? 'organization' : 'patient_self' },
  });
  ok(res, {
    patient: { id: patient.id, name: patient.name, patientProfile: patient.patientProfile },
    visits, consultations, prescriptions,
  });
};

const ownRecords = (model) => async (req, res) => {
  const { items, meta } = await paginate(model, { patient: req.user._id }, req.valid.query, { populate: DOCTOR });
  await audit(req, `${model.modelName.toLowerCase()}.list_viewed`, model.modelName, undefined, { patient: req.user._id });
  ok(res, items, 200, meta);
};

exports.myConsultations = ownRecords(Consultation);
exports.myPrescriptions = ownRecords(Prescription);
