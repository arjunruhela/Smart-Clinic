const bcrypt = require('bcrypt');
const Clinic = require('../models/Clinic');
const User = require('../models/User');
const Doctor = require('../models/Doctor');
const Appointment = require('../models/Appointment');
const Payment = require('../models/Payment');
const Invoice = require('../models/Invoice');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const time = require('../utils/time');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { notify } = require('../services/notificationService');
const { requireApprovedOrg } = require('../services/accessService');
const { disconnectUser } = require('../sockets');
const { issueSession } = require('../utils/cookieAuth');
const {
  orgData, slugify, publicOrg,
} = require('../utils/org');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

async function ownOrg(req) {
  if (!req.user.clinic) throw ApiError.notFound('Organization');
  const clinic = await Clinic.findById(req.user.clinic);
  if (!clinic) throw ApiError.notFound('Organization');
  return clinic;
}

async function uniqueSlug(name) {
  const base = slugify(name);
  let candidate = base;
  let n = 2;
  // Bounded loop; the unique sparse index is the final guard.
  while (await Clinic.exists({ slug: candidate })) {
    candidate = `${base}-${n}`;
    n += 1;
    if (n > 500) return `${base}-${Date.now().toString(36)}`;
  }
  return candidate;
}

/* ------------------------------ public registration ------------------------------ */

exports.register = async (req, res) => {
  const {
    ownerName, ownerEmail, ownerPassword, ownerPhone, privacyAccepted: _privacyAccepted, ...orgBody
  } = req.valid.body;
  const namePattern = new RegExp(`^${escapeRegex(orgBody.name.trim())}$`, 'i');
  if (await Clinic.exists({ name: namePattern })) {
    throw ApiError.conflict('An organization with this name is already registered');
  }
  if (await User.exists({ email: ownerEmail })) {
    throw ApiError.conflict('An account with this email already exists');
  }
  const passwordHash = await bcrypt.hash(ownerPassword, env.bcryptRounds);
  const owner = await User.create({
    name: ownerName,
    email: ownerEmail,
    phone: ownerPhone,
    role: 'org_admin',
    passwordHash,
    privacyNoticeVersion: env.privacy.noticeVersion,
    consents: [{
      version: env.privacy.noticeVersion,
      purpose: 'account_and_care',
      acceptedAt: new Date(),
      context: 'organization_registration',
      ...(req.ip && { ip: req.ip }),
    }],
  });
  let clinic;
  try {
    clinic = await Clinic.create({
      ...orgData(orgBody),
      // New organizations are pinned to an explicit IANA zone; legacy records without one
      // keep using their configured UTC offset.
      timezone: orgBody.timezone || 'Asia/Kolkata',
      slug: await uniqueSlug(orgBody.name),
      approvalStatus: 'pending',
      owner: owner._id,
    });
    owner.clinic = clinic._id;
    await owner.save();
  } catch (err) {
    // Never leave a half-created owner account or organization behind.
    if (clinic?._id) await Clinic.deleteOne({ _id: clinic._id }).catch(() => {});
    await User.deleteOne({ _id: owner._id }).catch(() => {});
    if (err.code === 11000) throw ApiError.conflict('An organization with this name is already registered');
    throw err;
  }

  await audit(req, 'organization.registered', 'Clinic', clinic._id, {
    clinic: clinic._id, metadata: { type: clinic.type, city: clinic.city },
  });

  // Let platform administrators know a review is waiting.
  const admins = await User.find({ role: 'admin', isActive: true }).select('_id').lean();
  for (const admin of admins) {
    await notify(admin._id, {
      type: 'organization',
      title: 'New organization awaiting approval',
      message: `${clinic.name} (${clinic.type.replace(/_/g, ' ')}, ${clinic.city}) registered and needs review.`,
      dedupeKey: `organization-pending:${clinic._id}`,
    }, { link: '/admin/organizations' });
  }

  ok(res, issueSession(req, res, owner, {
    organization: clinic,
    user: { id: owner.id, name: owner.name, email: owner.email, role: owner.role },
    message: 'Registration received. A platform administrator will review your organization shortly.',
  }), 201);
};

/* --------------------------------- platform admin -------------------------------- */

exports.list = async (req, res) => {
  const { status, type, q, ...page } = req.valid.query;
  const filter = {
    ...(status && { approvalStatus: status }),
    ...(type && { type }),
    ...(q && {
      $or: [
        { name: new RegExp(escapeRegex(q), 'i') },
        { city: new RegExp(escapeRegex(q), 'i') },
      ],
    }),
  };
  const { items, meta } = await paginate(Clinic, filter, page, {
    sort: { createdAt: -1 },
    populate: { path: 'owner reviewedBy', select: 'name email phone role' },
  });
  ok(res, items, 200, meta);
};

exports.get = async (req, res) => {
  const clinic = await Clinic.findById(req.valid.params.id).populate('owner reviewedBy', 'name email phone role');
  if (!clinic) throw ApiError.notFound('Organization');
  ok(res, clinic);
};

exports.review = async (req, res) => {
  const clinic = await Clinic.findById(req.valid.params.id);
  if (!clinic) throw ApiError.notFound('Organization');
  const { decision, reason } = req.valid.body;
  const approved = decision === 'approved';
  clinic.approvalStatus = decision;
  clinic.rejectionReason = approved ? undefined : reason;
  clinic.reviewedBy = req.user._id;
  clinic.reviewedAt = new Date();
  await clinic.save();

  if (clinic.owner) {
    await notify(clinic.owner, {
      type: 'organization',
      title: approved ? 'Organization approved' : 'Organization registration needs changes',
      message: approved
        ? `${clinic.name} is approved and now visible to patients. You can sign in to manage your organization.`
        : `Your registration for ${clinic.name} was rejected: ${reason}`,
      dedupeKey: `organization-review:${clinic._id}:${clinic.reviewedAt.getTime()}`,
    }, { link: '/org' });
  }
  await audit(req, approved ? 'organization.approved' : 'organization.rejected', 'Clinic', clinic._id, {
    clinic: clinic._id, metadata: approved ? {} : { reason },
  });
  ok(res, await clinic.populate('owner reviewedBy', 'name email phone role'));
};

/* ---------------------------------- org admin ------------------------------------ */

exports.profile = async (req, res) => {
  const clinic = await ownOrg(req);
  ok(res, clinic);
};

exports.updateProfile = async (req, res) => {
  const clinic = await requireApprovedOrg(req.user);
  const data = orgData(req.valid.body);
  if (data.name && data.name.toLowerCase() !== clinic.name.toLowerCase()) {
    const taken = await Clinic.exists({ _id: { $ne: clinic._id }, name: new RegExp(`^${escapeRegex(data.name)}$`, 'i') });
    if (taken) throw ApiError.conflict('An organization with this name is already registered');
  }
  clinic.set(data);
  await clinic.save();
  await audit(req, 'organization.profile_updated', 'Clinic', clinic._id, {
    clinic: clinic._id, metadata: { fields: Object.keys(data) },
  });
  ok(res, clinic);
};

exports.dashboard = async (req, res) => {
  const clinic = await requireApprovedOrg(req.user);
  const clinicId = clinic._id;
  const now = new Date();
  const today = time.localDateFor(now, clinic);
  const fromDay = shiftDate(today, -13);
  const rangeStart = time.zonedToUtcFor(fromDay, 0, clinic);
  const rangeEnd = time.zonedToUtcFor(shiftDate(today, 1), 0, clinic);
  const tz = time.mongoTimeZone(clinic);

  const [doctors, appointmentTotals, todayCount, upcomingCount, paidAgg, pendingAgg, invoicedAgg, recentTransactions, paymentTrend, appointmentTrend, todayList, recentPatients, pendingInvoices] = await Promise.all([
    Doctor.find({ clinic: clinicId }).populate('user', 'name email isActive').select('specialization consultationFee experienceYears isActive user').lean(),
    Appointment.aggregate([
      { $match: { clinic: clinicId } },
      { $group: { _id: '$status', count: { $sum: 1 } } },
    ]),
    Appointment.countDocuments({ clinic: clinicId, date: today }),
    Appointment.countDocuments({ clinic: clinicId, startAt: { $gte: now }, status: { $in: ['booked', 'checked_in'] } }),
    Payment.aggregate([
      { $match: { clinic: clinicId, status: 'success' } },
      { $group: { _id: null, total: { $sum: '$amount' }, today: { $sum: { $cond: [{ $gte: ['$paidAt', time.zonedToUtcFor(today, 0, clinic)] }, '$amount', 0] } } } },
    ]),
    Invoice.aggregate([
      { $match: { clinic: clinicId, status: { $in: ['pending', 'partially_paid', 'failed'] }, balanceDue: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$balanceDue' }, count: { $sum: 1 } } },
    ]),
    Invoice.aggregate([
      { $match: { clinic: clinicId, status: { $ne: 'refunded' } } },
      { $group: { _id: null, total: { $sum: '$total' }, paid: { $sum: '$amountPaid' } } },
    ]),
    Payment.find({ clinic: clinicId, status: { $in: ['success', 'refunded'] } }).sort({ paidAt: -1, createdAt: -1 }).limit(8)
      .populate('patient', 'name').populate('invoice', 'invoiceNo').lean(),
    Payment.aggregate([
      { $match: { clinic: clinicId, status: 'success', paidAt: { $gte: rangeStart, $lt: rangeEnd } } },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: tz } }, revenue: { $sum: '$amount' } } },
    ]),
    Appointment.aggregate([
      { $match: { clinic: clinicId, date: { $gte: fromDay, $lte: today } } },
      { $group: {
        _id: '$date',
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
      } },
    ]),
    Appointment.find({ clinic: clinicId, date: today }).sort({ startAt: 1 }).limit(20)
      .populate('patient', 'name phone').populate({ path: 'doctor', select: 'specialization user', populate: { path: 'user', select: 'name' } }).lean(),
    User.find({ role: 'patient', clinic: clinicId }).sort({ createdAt: -1 }).limit(5).select('name email phone createdAt').lean(),
    Invoice.find({ clinic: clinicId, status: { $in: ['pending', 'partially_paid', 'failed'] }, balanceDue: { $gt: 0 } })
      .sort({ issuedAt: -1 }).limit(5).populate('patient', 'name').lean(),
  ]);

  const byStatus = Object.fromEntries(Appointment.STATUS.map((s) => [s, 0]));
  for (const row of appointmentTotals) byStatus[row._id] = row.count;
  const totalAppointments = Object.values(byStatus).reduce((a, b) => a + b, 0);

  const [relatedPatients, distinctByDoctor] = await Promise.all([
    Appointment.distinct('patient', { clinic: clinicId }),
    Appointment.aggregate([
      { $match: { clinic: clinicId } },
      { $group: {
        _id: '$doctor',
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        today: { $sum: { $cond: [{ $eq: ['$date', today] }, 1, 0] } },
      } },
    ]),
  ]);
  const homePatients = await User.distinct('_id', { role: 'patient', clinic: clinicId });
  const patientIds = new Set([...relatedPatients.map(String), ...homePatients.map(String)]);
  const perDoctor = new Map(distinctByDoctor.map((row) => [String(row._id), row]));

  const revByDate = new Map(paymentTrend.map((row) => [row._id, round2(row.revenue)]));
  const apptByDate = new Map(appointmentTrend.map((row) => [row._id, row]));
  const trend = [];
  for (let date = fromDay; date <= today; date = shiftDate(date, 1)) {
    const appt = apptByDate.get(date);
    trend.push({
      date, appointments: appt?.total ?? 0, completed: appt?.completed ?? 0, revenue: revByDate.get(date) ?? 0,
    });
  }

  ok(res, {
    organization: publicOrg(clinic),
    approvalStatus: clinic.approvalStatus,
    stats: {
      totalDoctors: doctors.filter((d) => d.isActive && d.user?.isActive !== false).length,
      totalPatients: patientIds.size,
      totalAppointments,
      todayAppointments: todayCount,
      upcomingAppointments: upcomingCount,
      completedAppointments: byStatus.completed,
      cancelledAppointments: byStatus.cancelled,
      byStatus,
      totalRevenue: round2(paidAgg[0]?.total || 0),
      todayRevenue: round2(paidAgg[0]?.today || 0),
      pendingPayments: round2(pendingAgg[0]?.amount || 0),
      pendingInvoices: pendingAgg[0]?.count || 0,
      totalInvoiced: round2(invoicedAgg[0]?.total || 0),
      totalCollected: round2(invoicedAgg[0]?.paid || 0),
    },
    trend,
    doctors: doctors.map((d) => ({
      id: String(d._id),
      name: d.user?.name || 'Doctor',
      specialization: d.specialization,
      consultationFee: d.consultationFee,
      experienceYears: d.experienceYears,
      isActive: d.isActive && d.user?.isActive !== false,
      totalAppointments: perDoctor.get(String(d._id))?.total || 0,
      completedAppointments: perDoctor.get(String(d._id))?.completed || 0,
      todayAppointments: perDoctor.get(String(d._id))?.today || 0,
    })),
    todayAppointmentsList: todayList,
    recentTransactions,
    recentPatients,
    pendingInvoices,
  });
};

/* -------------------------------- org staff -------------------------------------- */

exports.listStaff = async (req, res) => {
  const clinic = await requireApprovedOrg(req.user);
  const staff = await User.find({ clinic: clinic._id, role: { $in: ['receptionist', 'org_admin'] } })
    .sort({ createdAt: 1 }).select('name email phone role isActive createdAt').lean();
  ok(res, staff.map((member) => ({ ...member, id: String(member._id) })));
};

exports.createStaff = async (req, res) => {
  const clinic = await requireApprovedOrg(req.user);
  const { name, email, password, phone } = req.valid.body;
  if (await User.exists({ email })) throw ApiError.conflict('An account with this email already exists');
  const user = await User.create({
    name, email, phone, role: 'receptionist', clinic: clinic._id,
    passwordHash: await bcrypt.hash(password, env.bcryptRounds),
  });
  await audit(req, 'permission.staff_created', 'User', user._id, {
    clinic: clinic._id, metadata: { role: 'receptionist' },
  });
  ok(res, {
    id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, isActive: user.isActive, createdAt: user.createdAt,
  }, 201);
};

exports.updateStaff = async (req, res) => {
  const clinic = await requireApprovedOrg(req.user);
  const user = await User.findOne({ _id: req.valid.params.id, clinic: clinic._id, role: 'receptionist' }).select('+tokenVersion');
  if (!user) throw ApiError.notFound('Staff member');
  if (req.valid.body.isActive !== undefined) user.isActive = req.valid.body.isActive;
  user.tokenVersion += 1;
  await user.save();
  if (!user.isActive) disconnectUser(user.id);
  await audit(req, 'permission.user_updated', 'User', user._id, {
    clinic: clinic._id, metadata: { isActive: req.valid.body.isActive },
  });
  ok(res, {
    id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, isActive: user.isActive, createdAt: user.createdAt,
  });
};
