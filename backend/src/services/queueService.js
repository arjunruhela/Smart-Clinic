const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const { emit } = require('../sockets');
const { localDateFor, MINUTE } = require('../utils/time');
const logger = require('../utils/logger');

const DEFAULT_MINUTES = 15;
const DISCLAIMER = 'Estimate only. The actual consultation time may be earlier or later.';

async function averageConsultationMinutes(doctorId) {
  const recent = await Appointment.find({ doctor: doctorId, status: 'completed', startedAt: { $ne: null }, completedAt: { $ne: null } })
    .sort({ completedAt: -1 }).limit(20);
  if (!recent.length) return DEFAULT_MINUTES;
  // Clamp each sample so that a forgotten "complete" click cannot distort the estimate.
  const total = recent.reduce((sum, a) => sum + Math.min(60, Math.max(3, (a.completedAt - a.startedAt) / MINUTE)), 0);
  return total / recent.length;
}

// Always a range, rounded to 5 minutes, never a promised time.
function estimateWait(ahead, average, remainingCurrent = 0) {
  const base = remainingCurrent + ahead * average;
  const minMinutes = Math.floor((base * 0.75) / 5) * 5;
  const maxMinutes = Math.max(minMinutes + 10, Math.ceil((base * 1.25 + 5) / 5) * 5);
  return { minMinutes, maxMinutes, label: `${minMinutes}-${maxMinutes} minutes`, disclaimer: DISCLAIMER };
}

async function getQueue(doctorId) {
  const doctor = await Doctor.findById(doctorId);
  const clinic = await Clinic.findById(doctor.clinic);
  const date = localDateFor(new Date(), clinic);
  const appointments = await Appointment.find({ doctor: doctorId, date, status: { $in: ['checked_in', 'in_progress'] } })
    .sort({ queueOrderAt: 1, createdAt: 1 }).populate('patient', 'name');

  const average = await averageConsultationMinutes(doctorId);
  const current = appointments.find((a) => a.status === 'in_progress');
  // An overrunning consultation still counts for a couple of minutes.
  const remaining = current ? Math.max(2, average - (Date.now() - current.startedAt) / MINUTE) : 0;
  const entry = (a) => ({
    appointmentId: a.id,
    patient: { id: a.patient.id, name: a.patient.name },
    type: a.type,
    startAt: a.startAt,
    checkedInAt: a.checkedInAt ?? null,
    queueOrderAt: a.queueOrderAt ?? null,
    startedAt: a.startedAt ?? null,
  });

  return {
    doctorId: String(doctorId),
    clinicId: String(clinic._id),
    date,
    current: current ? entry(current) : null,
    waiting: appointments.filter((a) => a.status === 'checked_in')
      .map((a, index) => ({ ...entry(a), position: index + 1, estimatedWait: estimateWait(index, average, remaining) })),
  };
}

async function broadcastQueue(doctorId) {
  try {
    const queue = await getQueue(doctorId);
    emit([`doctor:${queue.doctorId}`, `clinic:${queue.clinicId}`], 'queue:updated', queue);
    // Each patient receives only their own position.
    for (const { patient, appointmentId, position, estimatedWait } of queue.waiting) {
      emit(`user:${patient.id}`, 'queue:position', { appointmentId, position, estimatedWait });
    }
  } catch (err) {
    logger.error(`Queue broadcast failed: ${err.message}`);
  }
}

module.exports = { estimateWait, averageConsultationMinutes, getQueue, broadcastQueue };
