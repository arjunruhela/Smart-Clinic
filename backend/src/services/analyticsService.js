const { Types } = require('mongoose');
const Appointment = require('../models/Appointment');
const Clinic = require('../models/Clinic');
const Doctor = require('../models/Doctor');
const { localDate } = require('../utils/time');

const round = (ms) => (ms == null ? null : Math.round((ms / 60000) * 10) / 10);
const IST_OFFSET = 330;

const shiftDate = (date, days) =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

// Zero-fill day buckets so the dashboard chart always has a continuous axis.
function fillTrend(from, to, rows) {
  const byDate = new Map(rows.map((row) => [row._id, row]));
  const trend = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    const row = byDate.get(date);
    trend.push({ date, total: row?.total ?? 0, completed: row?.completed ?? 0 });
  }
  return trend;
}

async function clinicAnalytics({ clinicId, from, to }) {
  const match = {};
  if (clinicId) match.clinic = new Types.ObjectId(clinicId);
  if (from || to) match.date = { ...(from && { $gte: from }), ...(to && { $lte: to }) };

  // Charts use the requested range, or the last 14 days when none is given.
  const trendTo = to || localDate(new Date(), IST_OFFSET);
  const requestedFrom = from || shiftDate(trendTo, -13);
  const minFrom = shiftDate(trendTo, -89);
  const trendFrom = requestedFrom < minFrom ? minFrom : requestedFrom;

  const [result] = await Appointment.aggregate([
    { $match: match },
    { $facet: {
      statuses: [{ $group: { _id: '$status', count: { $sum: 1 } } }],
      consultation: [
        { $match: { status: 'completed', startedAt: { $ne: null }, completedAt: { $ne: null } } },
        { $group: { _id: null, average: { $avg: { $subtract: ['$completedAt', '$startedAt'] } } } },
      ],
      waiting: [
        { $match: { startedAt: { $ne: null }, queueOrderAt: { $ne: null } } },
        { $group: { _id: null, average: { $avg: { $max: [0, { $subtract: ['$startedAt', '$queueOrderAt'] }] } } } },
      ],
      hours: [
        { $match: { status: { $ne: 'cancelled' } } },
        { $lookup: { from: Clinic.collection.name, localField: 'clinic', foreignField: '_id', as: 'c' } },
        { $unwind: '$c' },
        // Shift into the clinic's local time before reading the hour.
        { $group: { _id: { $hour: { $add: ['$startAt', { $multiply: ['$c.utcOffsetMinutes', 60000] }] } }, count: { $sum: 1 } } },
        { $sort: { count: -1, _id: 1 } },
      ],
      patients: [{ $group: { _id: '$patient' } }, { $count: 'count' }],
      daily: [
        { $match: { date: { $gte: trendFrom, $lte: trendTo } } },
        { $group: {
          _id: '$date',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        } },
      ],
      doctors: [
        { $group: {
          _id: '$doctor',
          total: { $sum: 1 },
          completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
        } },
        { $sort: { total: -1 } },
        { $limit: 6 },
      ],
    } },
  ]);

  const byStatus = Object.fromEntries(Appointment.STATUS.map((s) => [s, 0]));
  for (const { _id, count } of result.statuses) byStatus[_id] = count;

  const doctorIds = result.doctors.map((d) => d._id);
  const doctors = await Doctor.find({ _id: { $in: doctorIds } }).populate('user', 'name').lean();
  const doctorById = new Map(doctors.map((d) => [String(d._id), d]));
  const doctorWorkload = result.doctors.map((row) => {
    const profile = doctorById.get(String(row._id));
    return {
      doctorId: String(row._id),
      name: profile?.user?.name || 'Doctor',
      specialization: profile?.specialization || '',
      total: row.total,
      completed: row.completed,
    };
  });

  return {
    totalAppointments: Object.values(byStatus).reduce((a, b) => a + b, 0),
    byStatus,
    averageConsultationMinutes: round(result.consultation[0]?.average),
    averageWaitingMinutes: round(result.waiting[0]?.average),
    peakHours: result.hours.slice(0, 5).map((h) => ({ hour: h._id, appointments: h.count })),
    uniquePatients: result.patients[0]?.count ?? 0,
    dailyTrend: fillTrend(trendFrom, trendTo, result.daily),
    doctorWorkload,
  };
}

module.exports = { clinicAnalytics };
