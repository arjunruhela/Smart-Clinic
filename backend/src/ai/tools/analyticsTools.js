const { Types } = require('mongoose');
const Appointment = require('../../models/Appointment');
const Clinic = require('../../models/Clinic');
const Doctor = require('../../models/Doctor');
const User = require('../../models/User');
const Invoice = require('../../models/Invoice');
const Payment = require('../../models/Payment');
const { offsetString } = require('../../utils/time');
const {
  rangeBounds, monthsInRange, dayOfWeek, DAY, MONTHS_SHORT,
} = require('../services/dateRangeService');

/**
 * Allowlisted analytics tools. Every function:
 *  - accepts only a validated list of organization ObjectIds plus date bounds from backend code,
 *  - runs fixed aggregations (never user-supplied queries or collection names),
 *  - returns real numbers computed from MongoDB with no placeholders.
 *
 * Metric definitions used throughout:
 *  - completed / cancelled / no_show: the appointment's current `status`.
 *  - completion rate = completed ÷ all appointments in the period (x100).
 *  - cancellation rate = cancelled ÷ all appointments in the period (x100).
 *  - received revenue (net) = successful payments collected in the period − refunds issued in the period.
 *    Pending, failed or refunded payments are never counted as received.
 *  - unique patients = distinct patient ids.
 */

const toIds = (clinicIds) => (clinicIds || []).map((id) => new Types.ObjectId(String(id)));
const round1 = (value) => Math.round((Number(value) || 0) * 10) / 10;
const round2 = (value) => Math.round(((Number(value) || 0) + Number.EPSILON) * 100) / 100;
const pct = (part, total) => (total ? round1((part / total) * 100) : null);
const STATUSES = Appointment.STATUS;
const paidAtBounds = (from, to, offsetMinutes) => rangeBounds({ from, to }, offsetMinutes);

const DEFINITIONS = {
  completed: 'Appointments whose status is "completed" in the selected period.',
  cancelled: 'Appointments whose status is "cancelled" in the selected period.',
  completionRate: 'Completed appointments ÷ all appointments in the period × 100.',
  cancellationRate: 'Cancelled appointments ÷ all appointments in the period × 100.',
  noShowRate: 'Appointments marked "no_show" ÷ all appointments in the period × 100.',
  revenueNet: 'Successful payments collected in the period minus refunded payments issued in the period.',
  revenueCollected: 'Payments with status "success" whose paidAt falls in the period.',
  revenueRefunded: 'Payments with status "refunded" whose refundedAt falls in the period.',
  pendingPayments: 'Outstanding invoice balance (balanceDue) on unpaid / partially paid invoices; never counted as received revenue.',
  activeDoctor: 'Doctor profile marked active whose login account is also active.',
  uniqueVisitedPatients: 'Distinct patients with at least one completed appointment in the period.',
  bookedPatients: 'Distinct patients with at least one appointment scheduled in the period (any status).',
  registeredNew: 'Patient accounts created during the period (scoped to the organization unless viewing all organizations).',
  returningPatients: 'Distinct completed-visit patients in the period whose first completed visit in scope was before the period started.',
  appointmentsByClinicDate: 'Appointment counts use each appointment\'s clinic-local date (YYYY-MM-DD). Revenue dates use the organization timezone.',
};

async function getAppointmentStatistics({ clinicIds, from, to }) {
  const ids = toIds(clinicIds);
  const [row] = await Appointment.aggregate([
    { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        booked: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, 1, 0] } },
        checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'checked_in'] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
        walkIns: { $sum: { $cond: [{ $eq: ['$type', 'walk_in'] }, 1, 0] } },
      },
    },
  ]);
  const total = row?.total || 0;
  const byStatus = Object.fromEntries(STATUSES.map((status) => [status, 0]));
  if (row) {
    byStatus.booked = row.booked;
    byStatus.checked_in = row.checkedIn;
    byStatus.in_progress = row.inProgress;
    byStatus.completed = row.completed;
    byStatus.cancelled = row.cancelled;
    byStatus.no_show = row.noShow;
  }
  return {
    total,
    byStatus,
    walkIns: row?.walkIns || 0,
    scheduled: total - (row?.walkIns || 0),
    completionRate: pct(byStatus.completed, total),
    cancellationRate: pct(byStatus.cancelled, total),
    noShowRate: pct(byStatus.no_show, total),
    activeRate: pct(byStatus.booked + byStatus.checked_in + byStatus.in_progress, total),
  };
}

async function getCompletedAppointments({ clinicIds, from, to, groupBy }) {
  const ids = toIds(clinicIds);
  const match = { clinic: { $in: ids }, date: { $gte: from, $lte: to }, status: 'completed' };
  const count = await Appointment.countDocuments(match);
  const result = { count };
  if (groupBy === 'doctor' || groupBy === 'specialization') {
    const rows = await Appointment.aggregate([
      { $match: match },
      { $group: { _id: '$doctor', count: { $sum: 1 } } },
      { $lookup: { from: Doctor.collection.name, localField: '_id', foreignField: '_id', as: 'doctor' } },
      { $unwind: { path: '$doctor', preserveNullAndEmptyArrays: true } },
      { $group: { _id: '$doctor.specialization', count: { $sum: '$count' } } },
      { $sort: { count: -1 } },
    ]);
    result.bySpecialization = rows.map((row) => ({ specialization: row._id || 'General', count: row.count }));
  }
  return result;
}

async function getCancelledAppointments({ clinicIds, from, to }) {
  const ids = toIds(clinicIds);
  const [row] = await Appointment.aggregate([
    { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        cancelledScheduled: { $sum: { $cond: [{ $and: [{ $eq: ['$status', 'cancelled'] }, { $eq: ['$type', 'scheduled'] }] }, 1, 0] } },
        noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
      },
    },
  ]);
  const total = row?.total || 0;
  const cancelled = row?.cancelled || 0;
  return {
    count: cancelled,
    noShow: row?.noShow || 0,
    total,
    cancellationRate: pct(cancelled, total),
  };
}

async function getDoctorStatistics({ clinicIds, from, to }) {
  const ids = toIds(clinicIds);
  const [doctorDocs, agg, activeUserIds] = await Promise.all([
    Doctor.find({ clinic: { $in: ids } })
      .populate('user', 'name isActive').populate('clinic', 'name').lean(),
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: '$doctor',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
          booked: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, 1, 0] } },
          checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'checked_in'] }, 1, 0] } },
          inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        },
      },
    ]),
    (async () => {
      const doctors = await Doctor.find({ clinic: { $in: ids }, isActive: true }).select('user').lean();
      const users = await User.find({ _id: { $in: doctors.map((d) => d.user) }, isActive: true }).select('_id').lean();
      return new Set(users.map((u) => String(u._id)));
    })(),
  ]);

  const byDoctor = new Map(agg.map((row) => [String(row._id), row]));
  const doctors = doctorDocs.map((doc) => {
    const row = byDoctor.get(String(doc._id)) || {};
    const total = row.total || 0;
    const completed = row.completed || 0;
    const active = Boolean(doc.isActive && doc.user?.isActive !== false && activeUserIds.has(String(doc.user?._id)));
    return {
      doctorId: String(doc._id),
      name: doc.user?.name || 'Doctor',
      specialization: doc.specialization || 'General',
      qualifications: doc.qualifications || '',
      clinicId: String(doc.clinic?._id || doc.clinic),
      clinicName: doc.clinic?.name || '',
      consultationFee: doc.consultationFee ?? 0,
      active,
      total,
      completed,
      cancelled: row.cancelled || 0,
      noShow: row.noShow || 0,
      booked: row.booked || 0,
      checkedIn: row.checkedIn || 0,
      inProgress: row.inProgress || 0,
      completionRate: pct(completed, total),
    };
  });
  doctors.sort((a, b) => (b.completed - a.completed) || (b.total - a.total) || a.name.localeCompare(b.name));
  return {
    activeDoctors: doctorDocs.filter((doc) => doc.isActive && doc.user?.isActive !== false && activeUserIds.has(String(doc.user?._id))).length,
    totalDoctors: doctorDocs.length,
    doctors,
  };
}

async function getPatientStatistics({
  clinicIds, from, to, offsetMinutes = 330, allOrganizations = false,
}) {
  const ids = toIds(clinicIds);
  const { start, end } = paidAtBounds(from, to, offsetMinutes);
  const registrationMatch = {
    role: 'patient',
    createdAt: { $gte: start, $lt: end },
    ...(!allOrganizations && { clinic: { $in: ids } }),
  };

  const [visitRows, returningRows, registeredNew, dailyRows, bookedAgg] = await Promise.all([
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: '$patient',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        },
      },
      {
        $group: {
          _id: null,
          bookedPatients: { $sum: 1 },
          completedPatients: { $sum: { $cond: [{ $gt: ['$completed', 0] }, 1, 0] } },
        },
      },
    ]),
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, status: 'completed' } },
      {
        $group: {
          _id: '$patient',
          firstCompleted: { $min: '$date' },
          visitsInRange: {
            $sum: { $cond: [{ $and: [{ $gte: ['$date', from] }, { $lte: ['$date', to] }] }, 1, 0] },
          },
        },
      },
      { $match: { visitsInRange: { $gt: 0 } } },
      {
        $group: {
          _id: null,
          visited: { $sum: 1 },
          returning: { $sum: { $cond: [{ $lt: ['$firstCompleted', from] }, 1, 0] } },
        },
      },
    ]),
    User.countDocuments(registrationMatch),
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to }, status: 'completed' } },
      { $group: { _id: { date: '$date', patient: '$patient' } } },
      { $group: { _id: '$_id.date', patients: { $sum: 1 } } },
      { $sort: { _id: 1 } },
    ]),
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      { $group: { _id: '$patient' } },
      { $count: 'count' },
    ]),
  ]);

  const bookedPatients = bookedAgg[0]?.count ?? visitRows[0]?.bookedPatients ?? 0;
  const uniqueVisited = returningRows[0]?.visited ?? 0;
  const returningPatients = returningRows[0]?.returning ?? 0;
  return {
    uniqueVisited,
    bookedPatients,
    registeredNew,
    returningPatients,
    firstTimePatients: Math.max(0, uniqueVisited - returningPatients),
    registrationScope: allOrganizations ? 'all_organizations' : 'organization',
    dailyCompleted: dailyRows.map((row) => ({ date: row._id, patients: row.patients })),
  };
}

async function getRevenueStatistics({
  clinicIds, from, to, offsetMinutes = 330,
}) {
  const ids = toIds(clinicIds);
  const { start, end } = paidAtBounds(from, to, offsetMinutes);
  const payMatch = {
    clinic: { $in: ids }, status: 'success', paidAt: { $gte: start, $lt: end },
  };
  const refundMatch = {
    clinic: { $in: ids }, status: 'refunded', refundedAt: { $gte: start, $lt: end },
  };
  const totalsStage = { $group: { _id: null, amount: { $sum: '$amount' }, count: { $sum: 1 } } };
  const byMethodStage = { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } };
  const doctorPipeline = [
    { $lookup: { from: Invoice.collection.name, localField: 'invoice', foreignField: '_id', as: 'inv' } },
    { $unwind: { path: '$inv', preserveNullAndEmptyArrays: true } },
    {
      $group: {
        _id: { doctor: '$inv.doctor', clinic: '$clinic' },
        amount: { $sum: '$amount' },
        count: { $sum: 1 },
      },
    },
  ];
  const specPipeline = [
    { $lookup: { from: Invoice.collection.name, localField: 'invoice', foreignField: '_id', as: 'inv' } },
    { $unwind: { path: '$inv', preserveNullAndEmptyArrays: true } },
    { $lookup: { from: Doctor.collection.name, localField: 'inv.doctor', foreignField: '_id', as: 'doc' } },
    { $unwind: { path: '$doc', preserveNullAndEmptyArrays: true } },
    { $group: { _id: '$doc.specialization', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
  ];

  const [
    collectedAgg, refundAgg, methodRows, refundMethodRows,
    doctorPayRows, doctorRefundRows, specPayRows, specRefundRows, pendingAgg,
  ] = await Promise.all([
    Payment.aggregate([{ $match: payMatch }, totalsStage]),
    Payment.aggregate([{ $match: refundMatch }, totalsStage]),
    Payment.aggregate([{ $match: payMatch }, byMethodStage]),
    Payment.aggregate([{ $match: refundMatch }, byMethodStage]),
    Payment.aggregate([{ $match: payMatch }, ...doctorPipeline]),
    Payment.aggregate([{ $match: refundMatch }, ...doctorPipeline]),
    Payment.aggregate([{ $match: payMatch }, ...specPipeline]),
    Payment.aggregate([{ $match: refundMatch }, ...specPipeline]),
    Invoice.aggregate([
      { $match: { clinic: { $in: ids }, status: { $in: ['pending', 'partially_paid', 'failed'] }, balanceDue: { $gt: 0 } } },
      { $group: { _id: null, amount: { $sum: '$balanceDue' }, count: { $sum: 1 } } },
    ]),
  ]);

  const collected = round2(collectedAgg[0]?.amount || 0);
  const refunded = round2(refundAgg[0]?.amount || 0);

  const methodMap = new Map();
  const touchMethod = (method) => {
    const key = method || 'other';
    if (!methodMap.has(key)) {
      methodMap.set(key, {
        method: key, collected: 0, refunded: 0, net: 0, payments: 0, refunds: 0,
      });
    }
    return methodMap.get(key);
  };
  for (const row of methodRows) {
    const entry = touchMethod(row._id);
    entry.collected = round2(entry.collected + (row.amount || 0));
    entry.payments += row.count || 0;
  }
  for (const row of refundMethodRows) {
    const entry = touchMethod(row._id);
    entry.refunded = round2(entry.refunded + (row.amount || 0));
    entry.refunds += row.count || 0;
  }
  const byMethod = [...methodMap.values()]
    .map((entry) => ({ ...entry, net: round2(entry.collected - entry.refunded) }))
    .sort((a, b) => b.net - a.net || a.method.localeCompare(b.method));

  // Doctors: collect paid & refund amounts then attach names.
  const doctorMap = new Map();
  const doctorKey = (row) => String(row._id?.doctor || row._id || 'unknown');
  const touchDoctor = (row) => {
    const key = doctorKey(row);
    if (!doctorMap.has(key)) {
      doctorMap.set(key, {
        doctorId: row._id?.doctor ? String(row._id.doctor) : null,
        clinicId: row._id?.clinic ? String(row._id.clinic) : null,
        collected: 0, refunded: 0, payments: 0, refunds: 0,
      });
    }
    return doctorMap.get(key);
  };
  for (const row of doctorPayRows) {
    const entry = touchDoctor(row);
    entry.collected = round2(entry.collected + (row.amount || 0));
    entry.payments += row.count || 0;
  }
  for (const row of doctorRefundRows) {
    const entry = touchDoctor(row);
    entry.refunded = round2(entry.refunded + (row.amount || 0));
    entry.refunds += row.count || 0;
  }
  const doctorIds = [...doctorMap.values()].map((entry) => entry.doctorId).filter(Boolean);
  const doctorDocs = doctorIds.length
    ? await Doctor.find({ _id: { $in: doctorIds } }).populate('user', 'name').select('user specialization').lean()
    : [];
  const doctorLookup = new Map(doctorDocs.map((doc) => [String(doc._id), doc]));
  const byDoctor = [...doctorMap.values()]
    .map((entry) => {
      const doc = doctorLookup.get(entry.doctorId);
      return {
        doctorId: entry.doctorId,
        name: doc?.user?.name || 'Unassigned doctor',
        specialization: doc?.specialization || 'General',
        collected: entry.collected,
        refunded: entry.refunded,
        net: round2(entry.collected - entry.refunded),
        payments: entry.payments,
        refunds: entry.refunds,
      };
    })
    .sort((a, b) => b.net - a.net || b.collected - a.collected);

  // Specializations / departments.
  const specMap = new Map();
  for (const row of specPayRows) {
    const key = row._id || 'General';
    if (!specMap.has(key)) specMap.set(key, { specialization: key, collected: 0, refunded: 0 });
    specMap.get(key).collected = round2(specMap.get(key).collected + (row.amount || 0));
  }
  for (const row of specRefundRows) {
    const key = row._id || 'General';
    if (!specMap.has(key)) specMap.set(key, { specialization: key, collected: 0, refunded: 0 });
    specMap.get(key).refunded = round2(specMap.get(key).refunded + (row.amount || 0));
  }
  const bySpecialization = [...specMap.values()]
    .map((entry) => ({ ...entry, net: round2(entry.collected - entry.refunded) }))
    .sort((a, b) => b.net - a.net || b.collected - a.collected);

  const upiRow = byMethod.find((row) => row.method === 'upi');
  return {
    collected,
    refunded,
    netReceived: round2(collected - refunded),
    paymentsCount: collectedAgg[0]?.count || 0,
    refundsCount: refundAgg[0]?.count || 0,
    upiCollected: upiRow?.collected || 0,
    upiRefunded: upiRow?.refunded || 0,
    upiNet: upiRow?.net || 0,
    upiShare: collected ? pct(upiRow?.collected || 0, collected) : null,
    byMethod,
    byDoctor,
    bySpecialization,
    pending: {
      amount: round2(pendingAgg[0]?.amount || 0),
      invoices: pendingAgg[0]?.count || 0,
    },
    definitions: {
      net: DEFINITIONS.revenueNet,
      collected: DEFINITIONS.revenueCollected,
      refunded: DEFINITIONS.revenueRefunded,
      pending: DEFINITIONS.pendingPayments,
    },
  };
}

async function getDepartmentStatistics({
  clinicIds, from, to, offsetMinutes = 330,
}) {
  const ids = toIds(clinicIds);
  const [rows, revenue] = await Promise.all([
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      {
        $lookup: {
          from: Doctor.collection.name, localField: 'doctor', foreignField: '_id', as: 'doc',
        },
      },
      { $unwind: { path: '$doc', preserveNullAndEmptyArrays: true } },
      { $addFields: { spec: { $ifNull: ['$doc.specialization', 'General'] } } },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: '$spec',
                appointments: { $sum: 1 },
                completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
              },
            },
          ],
          patients: [
            { $group: { _id: { spec: '$spec', patient: '$patient' } } },
            { $group: { _id: '$_id.spec', patients: { $sum: 1 } } },
          ],
        },
      },
    ]),
    getRevenueStatistics({
      clinicIds: ids, from, to, offsetMinutes,
    }),
  ]);
  const patientMap = new Map((rows[0]?.patients || []).map((row) => [row._id, row.patients]));
  const revenueMap = new Map(revenue.bySpecialization.map((row) => [row.specialization, row]));
  const departments = (rows[0]?.totals || []).map((row) => {
    const rev = revenueMap.get(row._id);
    return {
      specialization: row._id || 'General',
      appointments: row.appointments,
      completed: row.completed,
      completionRate: pct(row.completed, row.appointments),
      uniquePatients: patientMap.get(row._id) || 0,
      revenueCollected: rev?.collected || 0,
      revenueRefunded: rev?.refunded || 0,
      revenue: rev?.net || 0,
    };
  }).sort((a, b) => b.appointments - a.appointments || b.revenue - a.revenue);
  return { departments, revenueBySpecialization: revenue.bySpecialization };
}

async function getBranchStatistics({
  clinicIds, from, to, offsetMinutes = 330,
}) {
  const ids = toIds(clinicIds);
  const [clinics, rows, revenue, doctorDocs, activeUsers] = await Promise.all([
    Clinic.find({ _id: { $in: ids } }).select('name city type approvalStatus isActive').lean(),
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      {
        $facet: {
          stats: [
            {
              $group: {
                _id: '$clinic',
                totalAppointments: { $sum: 1 },
                completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
                cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
                noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
                booked: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, 1, 0] } },
              },
            },
          ],
          uniquePatients: [
            { $group: { _id: { clinic: '$clinic', patient: '$patient' } } },
            { $group: { _id: '$_id.clinic', count: { $sum: 1 } } },
          ],
          completedPatients: [
            { $match: { status: 'completed' } },
            { $group: { _id: { clinic: '$clinic', patient: '$patient' } } },
            { $group: { _id: '$_id.clinic', count: { $sum: 1 } } },
          ],
        },
      },
    ]),
    getRevenueStatistics({
      clinicIds: ids, from, to, offsetMinutes,
    }),
    Doctor.find({ clinic: { $in: ids }, isActive: true }).select('clinic user').lean(),
    (async () => {
      const docs = await Doctor.find({ clinic: { $in: ids }, isActive: true }).select('user').lean();
      const users = await User.find({ _id: { $in: docs.map((d) => d.user) }, isActive: true }).select('_id').lean();
      return new Set(users.map((u) => String(u._id)));
    })(),
  ]);

  const statMap = new Map((rows[0]?.stats || []).map((row) => [String(row._id), row]));
  const uniqueMap = new Map((rows[0]?.uniquePatients || []).map((row) => [String(row._id), row.count]));
  const completedMap = new Map((rows[0]?.completedPatients || []).map((row) => [String(row._id), row.count]));
  const revenueMap = new Map();
  // Revenue per clinic is derived from the clinic field on payments via a small aggregation.
  const { start, end } = paidAtBounds(from, to, offsetMinutes);
  const [payRows, refundRows] = await Promise.all([
    Payment.aggregate([
      { $match: { clinic: { $in: ids }, status: 'success', paidAt: { $gte: start, $lt: end } } },
      { $group: { _id: '$clinic', amount: { $sum: '$amount' } } },
    ]),
    Payment.aggregate([
      { $match: { clinic: { $in: ids }, status: 'refunded', refundedAt: { $gte: start, $lt: end } } },
      { $group: { _id: '$clinic', amount: { $sum: '$amount' } } },
    ]),
  ]);
  for (const row of payRows) revenueMap.set(String(row._id), { collected: row.amount || 0, refunded: 0 });
  for (const row of refundRows) {
    const key = String(row._id);
    if (!revenueMap.has(key)) revenueMap.set(key, { collected: 0, refunded: 0 });
    revenueMap.get(key).refunded = row.amount || 0;
  }
  const activeDoctorMap = new Map();
  for (const doc of doctorDocs) {
    if (!activeUsers.has(String(doc.user))) continue;
    const key = String(doc.clinic);
    activeDoctorMap.set(key, (activeDoctorMap.get(key) || 0) + 1);
  }

  const branches = clinics.map((clinic) => {
    const key = String(clinic._id);
    const stat = statMap.get(key) || {};
    const cash = revenueMap.get(key) || { collected: 0, refunded: 0 };
    const totalAppointments = stat.totalAppointments || 0;
    const completed = stat.completed || 0;
    return {
      clinicId: key,
      name: clinic.name,
      city: clinic.city || '',
      type: clinic.type || 'clinic',
      approvalStatus: clinic.approvalStatus || 'approved',
      totalAppointments,
      completed,
      cancelled: stat.cancelled || 0,
      noShow: stat.noShow || 0,
      booked: stat.booked || 0,
      completionRate: pct(completed, totalAppointments),
      cancellationRate: pct(stat.cancelled || 0, totalAppointments),
      uniquePatients: uniqueMap.get(key) || 0,
      completedPatients: completedMap.get(key) || 0,
      activeDoctors: activeDoctorMap.get(key) || 0,
      revenueCollected: round2(cash.collected),
      revenueRefunded: round2(cash.refunded),
      revenue: round2(cash.collected - cash.refunded),
    };
  });
  branches.sort((a, b) => b.totalAppointments - a.totalAppointments || b.revenue - a.revenue || a.name.localeCompare(b.name));
  return {
    branches,
    totalNetRevenue: revenue.netReceived,
  };
}

async function getMonthlyTrends({
  clinicIds, from, to, offsetMinutes = 330, allOrganizations = false, maxMonths = 12,
}) {
  const ids = toIds(clinicIds);
  const months = monthsInRange(from, to, maxMonths);
  if (!months.length) return { months: [] };
  const { start, end } = paidAtBounds(from, to, offsetMinutes);
  const tz = offsetString(offsetMinutes);
  const keyExpr = (field) => ({ $dateToString: { format: '%Y-%m', date: field, timezone: tz } });
  const [apptRows, payRows, refundRows, patientRows] = await Promise.all([
    Appointment.aggregate([
      { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
      {
        $group: {
          _id: { $substrCP: ['$date', 0, 7] },
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
          cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
          noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
        },
      },
    ]),
    Payment.aggregate([
      { $match: { clinic: { $in: ids }, status: 'success', paidAt: { $gte: start, $lt: end } } },
      { $group: { _id: keyExpr('$paidAt'), amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    Payment.aggregate([
      { $match: { clinic: { $in: ids }, status: 'refunded', refundedAt: { $gte: start, $lt: end } } },
      { $group: { _id: keyExpr('$refundedAt'), amount: { $sum: '$amount' }, count: { $sum: 1 } } },
    ]),
    User.aggregate([
      {
        $match: {
          role: 'patient',
          createdAt: { $gte: start, $lt: end },
          ...(!allOrganizations && { clinic: { $in: ids } }),
        },
      },
      { $group: { _id: keyExpr('$createdAt'), count: { $sum: 1 } } },
    ]),
  ]);
  const toMap = (rows) => new Map(rows.map((row) => [row._id, row]));
  const [apptMap, payMap, refundMap, patientMap] = [toMap(apptRows), toMap(payRows), toMap(refundRows), toMap(patientRows)];
  const list = months.map((month) => {
    const appt = apptMap.get(month.key);
    const collected = round2(payMap.get(month.key)?.amount || 0);
    const refunded = round2(refundMap.get(month.key)?.amount || 0);
    return {
      key: month.key,
      label: month.label,
      from: month.from,
      to: month.to,
      totalAppointments: appt?.total || 0,
      completed: appt?.completed || 0,
      cancelled: appt?.cancelled || 0,
      noShow: appt?.noShow || 0,
      completionRate: pct(appt?.completed || 0, appt?.total || 0),
      revenueCollected: collected,
      revenueRefunded: refunded,
      revenue: round2(collected - refunded),
      newPatients: patientMap.get(month.key)?.count || 0,
    };
  });
  return { months: list };
}

/** Distinct completed visits by day for a range (used for demand-day rankings). */
async function getDailyDemand({ clinicIds, from, to }) {
  const ids = toIds(clinicIds);
  const rows = await Appointment.aggregate([
    { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: '$date',
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        patients: { $addToSet: '$patient' },
      },
    },
    {
      $project: {
        date: '$_id',
        _id: 0,
        total: 1,
        completed: 1,
        cancelled: 1,
        uniquePatients: { $size: '$patients' },
        weekday: { $dayOfWeek: { $dateFromString: { dateString: { $concat: ['$_id', 'T00:00:00Z'] } } } },
      },
    },
    { $sort: { total: -1, date: 1 } },
  ]);
  return rows.map((row) => {
    const jsDay = row.weekday ? row.weekday - 1 : dayOfWeek(row.date);
    return {
      date: row.date,
      weekday: MONTHS_SHORT ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][jsDay] : '',
      total: row.total,
      completed: row.completed,
      cancelled: row.cancelled,
      uniquePatients: row.uniquePatients,
    };
  });
}

/** Appointment counts for one specific date with optional per-doctor breakdown. */
async function getDayAppointmentStats({ clinicIds, date }) {
  const ids = toIds(clinicIds);
  const [row] = await Appointment.aggregate([
    { $match: { clinic: { $in: ids }, date } },
    {
      $group: {
        _id: null,
        total: { $sum: 1 },
        booked: { $sum: { $cond: [{ $eq: ['$status', 'booked'] }, 1, 0] } },
        checkedIn: { $sum: { $cond: [{ $eq: ['$status', 'checked_in'] }, 1, 0] } },
        inProgress: { $sum: { $cond: [{ $eq: ['$status', 'in_progress'] }, 1, 0] } },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        noShow: { $sum: { $cond: [{ $eq: ['$status', 'no_show'] }, 1, 0] } },
      },
    },
  ]);
  return {
    date,
    total: row?.total || 0,
    byStatus: {
      booked: row?.booked || 0,
      checked_in: row?.checkedIn || 0,
      in_progress: row?.inProgress || 0,
      completed: row?.completed || 0,
      cancelled: row?.cancelled || 0,
      no_show: row?.noShow || 0,
    },
  };
}

/** Appointments created (booked) on a specific clinic-local date, based on createdAt. */
async function getAppointmentsCreatedOn({ clinicIds, date, offsetMinutes = 330 }) {
  const ids = toIds(clinicIds);
  const { start, end } = paidAtBounds(date, date, offsetMinutes);
  const from = new Date(start.getTime() + offsetMinutes * 60000).toISOString().slice(0, 10);
  const bounds = rangeBounds({ from, to: from }, offsetMinutes);
  const count = await Appointment.countDocuments({
    clinic: { $in: ids }, createdAt: { $gte: bounds.start, $lt: bounds.end },
  });
  return { date: from, created: count };
}

/** Upcoming active appointments (pending to be seen) for the scope. */
async function getPendingAppointments({ clinicIds, now = new Date() }) {
  const ids = toIds(clinicIds);
  const rows = await Appointment.aggregate([
    {
      $match: {
        clinic: { $in: ids },
        status: { $in: ['booked', 'checked_in', 'in_progress'] },
        endAt: { $gte: now },
      },
    },
    {
      $group: {
        _id: { date: '$date', status: '$status' },
        count: { $sum: 1 },
      },
    },
  ]);
  const byStatus = { booked: 0, checked_in: 0, in_progress: 0 };
  const byDate = new Map();
  for (const row of rows) {
    byStatus[row._id.status] = (byStatus[row._id.status] || 0) + row.count;
    byDate.set(row._id.date, (byDate.get(row._id.date) || 0) + row.count);
  }
  return {
    total: Object.values(byStatus).reduce((a, b) => a + b, 0),
    byStatus,
    byDate: [...byDate.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })),
  };
}

/** Completed/cancelled monthly counts over an arbitrary range (for highest-month questions). */
async function getAppointmentTotalsByMonth({ clinicIds, from, to }) {
  const ids = toIds(clinicIds);
  const rows = await Appointment.aggregate([
    { $match: { clinic: { $in: ids }, date: { $gte: from, $lte: to } } },
    {
      $group: {
        _id: { $substrCP: ['$date', 0, 7] },
        total: { $sum: 1 },
        completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
      },
    },
    { $sort: { _id: 1 } },
  ]);
  return rows.map((row) => ({
    key: row._id,
    label: `${MONTHS_SHORT[Number(row._id.slice(5, 7)) - 1]} ${row._id.slice(0, 4)}`,
    total: row.total,
    completed: row.completed,
    cancelled: row.cancelled,
  }));
}

module.exports = {
  DEFINITIONS,
  getAppointmentStatistics,
  getCompletedAppointments,
  getCancelledAppointments,
  getDoctorStatistics,
  getPatientStatistics,
  getRevenueStatistics,
  getDepartmentStatistics,
  getBranchStatistics,
  getMonthlyTrends,
  getDailyDemand,
  getDayAppointmentStats,
  getAppointmentsCreatedOn,
  getPendingAppointments,
  getAppointmentTotalsByMonth,
  _internal: { pct, round1, round2, DAY },
};
