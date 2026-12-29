const bcrypt = require('bcrypt');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const Clinic = require('../models/Clinic');
const Appointment = require('../models/Appointment');
const DoctorAvailability = require('../models/DoctorAvailability');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { activeDoctor, requireApprovedOrg, ownDoctorProfile } = require('../services/accessService');
const { openSlots } = require('../services/availabilityService');
const appointments = require('../services/appointmentService');

const POPULATE = [
  { path: 'user', select: 'name' },
  { path: 'clinic', select: 'name type address city state pincode phone logoUrl utcOffsetMinutes timezone' },
];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Platform admins manage any doctor, org admins manage doctors of their own organization,
// and doctors manage only themselves.
async function manageable(req) {
  const doctor = await Doctor.findById(req.valid.params.id);
  if (!doctor) throw ApiError.notFound('Doctor');
  const { user } = req;
  if (user.role === 'admin') return doctor;
  if (String(doctor.user) === String(user.id)) {
    // Doctors are organization-bound too: their organization must be approved and active.
    await requireApprovedOrg(user, doctor.clinic);
    return doctor;
  }
  if (user.role === 'org_admin') {
    await requireApprovedOrg(user);
    if (user.clinic && String(user.clinic) === String(doctor.clinic)) return doctor;
  }
  throw ApiError.forbidden();
}

exports.list = async (req, res) => {
  const {
    clinicId, orgId, specialization, q, city, minFee, maxFee, date, ...page
  } = req.valid.query;
  const chosenClinic = clinicId || orgId;
  let clinicIds = null;
  if (['org_admin', 'receptionist'].includes(req.user.role)) {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireApprovedOrg(req.user, req.user.clinic);
    clinicIds = [String(req.user.clinic)];
  } else if (req.user.role === 'doctor') {
    // Doctors are organization-bound: block all clinic operations while their own org is unapproved.
    const own = await ownDoctorProfile(req.user);
    await requireApprovedOrg(req.user, own.clinic);
    if (chosenClinic) clinicIds = [String(chosenClinic)];
  } else if (chosenClinic) {
    clinicIds = [String(chosenClinic)];
  }
  // Everyone except platform admins only sees doctors of approved, active organizations.
  if (req.user.role !== 'admin') {
    const approved = await Clinic.find({ isActive: true, approvalStatus: 'approved' }).select('_id').lean();
    const allowed = new Set(approved.map((c) => String(c._id)));
    clinicIds = clinicIds ? clinicIds.filter((id) => allowed.has(id)) : [...allowed];
  }
  if (city) {
    const cityIds = await Clinic.find({ city: new RegExp(`^${escapeRegex(city)}$`, 'i') }).distinct('_id');
    const citySet = new Set(cityIds.map(String));
    clinicIds = clinicIds ? clinicIds.filter((id) => citySet.has(id)) : [...citySet];
  }
  if (clinicIds !== null && !clinicIds.length) {
    ok(res, [], 200, { ...page, total: 0 });
    return;
  }
  const filter = { isActive: true, ...(clinicIds !== null && { clinic: { $in: clinicIds } }) };
  if (specialization) filter.specialization = new RegExp(`^${escapeRegex(specialization)}$`, 'i');
  if (minFee !== undefined || maxFee !== undefined) {
    filter.consultationFee = {
      ...(minFee !== undefined && { $gte: minFee }),
      ...(maxFee !== undefined && { $lte: maxFee }),
    };
  }
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const userIds = await User.find({ role: 'doctor', name: re }).distinct('_id');
    filter.$and = [{ $or: [{ user: { $in: userIds } }, { specialization: re }] }];
  }

  if (date) {
    const docs = await Doctor.find(filter).populate(POPULATE).lean();
    const withSlots = [];
    for (const doctor of docs) {
      if (!doctor.user || !doctor.clinic) continue;
      const slots = await openSlots(doctor, doctor.clinic, date);
      if (!slots.length) continue;
      withSlots.push({
        ...doctor,
        availableSlots: slots.slice(0, 8).map((s) => ({ startAt: s.startAt, endAt: s.endAt })),
        slotsAvailable: slots.length,
      });
    }
    const start = (page.page - 1) * page.limit;
    ok(res, withSlots.slice(start, start + page.limit), 200, { ...page, total: withSlots.length });
    return;
  }

  const { items, meta } = await paginate(Doctor, filter, page, { populate: POPULATE });
  ok(res, items.filter((doctor) => doctor.user), 200, meta);
};

exports.get = async (req, res) => {
  const doctor = await Doctor.findById(req.valid.params.id).populate(POPULATE);
  if (!doctor) throw ApiError.notFound('Doctor');
  if (req.user.role !== 'admin') {
    const clinic = await Clinic.findById(doctor.clinic?._id || doctor.clinic).select('approvalStatus isActive').lean();
    if (!clinic || clinic.approvalStatus !== 'approved' || !clinic.isActive) throw ApiError.notFound('Doctor');
  }
  ok(res, doctor);
};

exports.create = async (req, res) => {
  const {
    name, email, password, phone, clinicId: bodyClinicId, ...profile
  } = req.valid.body;
  let clinicId = bodyClinicId;
  if (req.user.role === 'org_admin') {
    const own = await requireApprovedOrg(req.user);
    if (clinicId && String(clinicId) !== String(own._id)) throw ApiError.forbidden();
    clinicId = String(own._id);
  }
  if (!clinicId) throw ApiError.badRequest('clinicId is required');
  const clinic = await Clinic.findOne({ _id: clinicId, isActive: true, approvalStatus: 'approved' });
  if (!clinic) throw ApiError.notFound('Clinic');
  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');
  const user = await User.create({
    name, email, phone, role: 'doctor', clinic: clinic._id, passwordHash: await bcrypt.hash(password, env.bcryptRounds),
  });
  let doctor;
  try {
    doctor = await Doctor.create({ ...profile, user: user._id, clinic: clinic._id });
  } catch (err) {
    await user.deleteOne(); // do not leave an orphaned login behind
    throw err;
  }
  await audit(req, 'permission.doctor_created', 'Doctor', doctor._id, {
    clinic: clinic._id, metadata: { specialization: doctor.specialization },
  });
  ok(res, await doctor.populate(POPULATE), 201);
};

exports.update = async (req, res) => {
  const doctor = await manageable(req);
  const { isActive, ...fields } = req.valid.body;
  if (isActive !== undefined && !['admin', 'org_admin'].includes(req.user.role)) {
    throw ApiError.forbidden('Only an admin can change active status');
  }
  const changes = { ...fields };
  if (isActive !== undefined) changes.isActive = isActive;
  doctor.set(changes);
  await doctor.save();
  await audit(req, 'doctor.updated', 'Doctor', doctor._id, {
    clinic: doctor.clinic, metadata: { fields: Object.keys(changes) },
  });
  ok(res, doctor);
};

exports.availability = async (req, res) => {
  const doctor = await Doctor.findById(req.valid.params.id);
  if (!doctor) throw ApiError.notFound('Doctor');
  // Leave reasons and internal schedules are private to the doctor, their own organization's
  // approved staff and platform admins. Everyone else follows public discovery rules: only
  // active doctors at approved, active organizations are visible (and leave reasons are stripped).
  const ownDoctor = String(doctor.user) === String(req.user.id);
  const sameOrgStaff = ['org_admin', 'receptionist'].includes(req.user.role)
    && req.user.clinic && String(req.user.clinic) === String(doctor.clinic);
  let privileged = false;
  if (req.user.role === 'admin') {
    privileged = true;
  } else if (ownDoctor || sameOrgStaff) {
    await requireApprovedOrg(req.user, doctor.clinic);
    privileged = true;
  } else {
    const clinic = await Clinic.findOne({ _id: doctor.clinic, isActive: true, approvalStatus: 'approved' }).select('_id').lean();
    if (!clinic || !doctor.isActive) throw ApiError.notFound('Doctor');
  }
  const items = await DoctorAvailability.find({ doctor: doctor._id }).sort({ kind: 1, dayOfWeek: 1, startTime: 1, startDate: 1 });
  ok(res, items.map((item) => {
    const data = item.toObject();
    if (!privileged) delete data.reason;
    return data;
  }));
};

exports.setWeekly = async (req, res) => {
  const doctor = await manageable(req);
  const previous = await DoctorAvailability.find({ doctor: doctor._id, kind: 'weekly' });
  const created = await DoctorAvailability.insertMany(req.valid.body.windows.map((w) => ({ ...w, doctor: doctor._id, kind: 'weekly' })));
  // Insert first, delete after: a failure never leaves the doctor without hours.
  await DoctorAvailability.deleteMany({ _id: { $in: previous.map((p) => p._id) } });
  await audit(req, 'availability.updated', 'Doctor', doctor._id, { clinic: doctor.clinic });
  ok(res, created);
};

exports.addLeave = async (req, res) => {
  const doctor = await manageable(req);
  const { cancelAffected, ...data } = req.valid.body;
  const leave = await DoctorAvailability.create({ ...data, doctor: doctor._id, kind: 'leave' });
  const affected = await Appointment.find({
    doctor: doctor._id, date: { $gte: data.startDate, $lte: data.endDate }, status: { $in: ['booked', 'checked_in'] },
  });
  if (affected.length && !cancelAffected) {
    await leave.deleteOne();
    throw ApiError.conflict('Appointments exist in this period; resend with cancelAffected=true', { appointmentIds: affected.map((a) => a.id) });
  }
  for (const appointment of affected) {
    await appointments.cancel(appointment, { actor: req.user, reason: 'Doctor unavailable', offer: false });
    await audit(req, 'appointment.cancelled', 'Appointment', appointment._id, { patient: appointment.patient });
  }
  await audit(req, 'leave.created', 'Doctor', doctor._id, { clinic: doctor.clinic });
  ok(res, { leave, cancelledAppointments: affected.length }, 201);
};

exports.removeAvailability = async (req, res) => {
  const doctor = await manageable(req);
  const removed = await DoctorAvailability.findOneAndDelete({ _id: req.valid.params.availabilityId, doctor: doctor._id });
  if (!removed) throw ApiError.notFound('Availability entry');
  await audit(req, 'availability.removed', 'Doctor', doctor._id, { clinic: doctor.clinic });
  ok(res, { message: 'Removed' });
};

exports.slots = async (req, res) => {
  const { doctor, clinic } = await activeDoctor(req.valid.params.id);
  ok(res, await openSlots(doctor, clinic, req.valid.query.date));
};
