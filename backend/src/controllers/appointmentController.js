const Appointment = require('../models/Appointment');
const Consultation = require('../models/Consultation');
const ApiError = require('../utils/apiError');
const { ok, paginate } = require('../utils/respond');
const service = require('../services/appointmentService');
const { findAppointmentFor, ownDoctorProfile, requireApprovedOrg } = require('../services/accessService');
const { audit } = require('../services/auditService');
const { safeEnsureInvoiceForAppointment } = require('../services/billingService');

const POPULATE = [
  { path: 'patient', select: 'name phone' },
  { path: 'doctor', select: 'specialization consultationFee user', populate: { path: 'user', select: 'name' } },
  { path: 'clinic', select: 'name type address city state pincode phone logoUrl utcOffsetMinutes timezone' },
];

const record = (req, action, appointment) =>
  audit(req, `appointment.${action}`, 'Appointment', appointment._id, { patient: appointment.patient });

exports.list = async (req, res) => {
  const {
    status, scope, date, doctorId, patientId, clinicId, ...page
  } = req.valid.query;
  const and = [];
  if (status) and.push({ status });
  if (date) and.push({ date });
  if (doctorId) and.push({ doctor: doctorId });
  if (patientId) and.push({ patient: patientId });
  if (scope === 'upcoming') and.push({ endAt: { $gte: new Date() }, status: { $in: ['booked', 'checked_in', 'in_progress'] } });
  if (scope === 'past') and.push({ $or: [{ endAt: { $lt: new Date() } }, { status: { $in: ['completed', 'cancelled', 'no_show'] } }] });
  // Ownership restrictions are added last and cannot be widened by query parameters.
  if (req.user.role === 'patient') and.push({ patient: req.user._id });
  if (req.user.role === 'doctor') {
    const doctor = await ownDoctorProfile(req.user);
    await requireApprovedOrg(req.user, doctor.clinic);
    and.push({ doctor: doctor._id });
  }
  if (['receptionist', 'org_admin'].includes(req.user.role)) {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireApprovedOrg(req.user, req.user.clinic);
    and.push({ clinic: req.user.clinic });
  }
  if (req.user.role === 'admin' && clinicId) and.push({ clinic: clinicId });
  const { items, meta } = await paginate(Appointment, and.length ? { $and: and } : {}, page, {
    sort: { startAt: scope === 'upcoming' ? 1 : -1 }, populate: POPULATE,
  });
  ok(res, items, 200, meta);
};

exports.get = async (req, res) => {
  const appointment = await findAppointmentFor(req.user, req.valid.params.id);
  ok(res, await appointment.populate(POPULATE));
};

exports.book = async (req, res) => {
  const { doctorId, patientId, startAt, reason } = req.valid.body;
  const isPatient = req.user.role === 'patient';
  if (isPatient && patientId && patientId !== req.user.id) throw ApiError.forbidden('You can only book for yourself');
  if (!isPatient && !patientId) throw ApiError.badRequest('patientId is required');
  const appointment = await service.book({ actor: req.user, doctorId, patientId: isPatient ? req.user.id : patientId, startAt, reason });
  await record(req, 'booked', appointment);
  ok(res, appointment, 201);
};

exports.walkIn = async (req, res) => {
  const appointment = await service.walkIn({ actor: req.user, ...req.valid.body });
  await record(req, 'walk_in', appointment);
  ok(res, appointment, 201);
};

exports.reschedule = async (req, res) => {
  const current = await findAppointmentFor(req.user, req.valid.params.id);
  const appointment = await service.reschedule(current, req.valid.body.startAt, req.user);
  await record(req, 'rescheduled', appointment);
  ok(res, appointment);
};

exports.cancel = async (req, res) => {
  const current = await findAppointmentFor(req.user, req.valid.params.id);
  const appointment = await service.cancel(current, { actor: req.user, reason: req.valid.body.reason });
  await record(req, 'cancelled', appointment);
  ok(res, appointment);
};

const action = (name, auditName) => async (req, res) => {
  const current = await findAppointmentFor(req.user, req.valid.params.id);
  const appointment = await service[name](current);
  await record(req, auditName, appointment);
  ok(res, appointment);
};

exports.checkIn = action('checkIn', 'checked_in');
exports.start = action('start', 'started');
exports.noShow = action('noShow', 'no_show');

exports.complete = async (req, res) => {
  const current = await findAppointmentFor(req.user, req.valid.params.id);
  if (!(await Consultation.exists({ appointment: current._id }))) {
    throw ApiError.conflict('Save consultation notes before completing the appointment');
  }
  const appointment = await service.complete(current);
  await record(req, 'completed', appointment);
  // Completing a visit creates a draft invoice with the consultation fee (once per appointment).
  const { invoice, created } = await safeEnsureInvoiceForAppointment(appointment, { actorId: req.user._id });
  if (created && invoice) {
    await audit(req, 'invoice.auto_created', 'Invoice', invoice._id, {
      patient: appointment.patient, clinic: appointment.clinic, metadata: { invoiceNo: invoice.invoiceNo, total: invoice.total },
    });
  }
  ok(res, appointment);
};
