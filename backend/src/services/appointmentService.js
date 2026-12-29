const Appointment = require('../models/Appointment');
const Clinic = require('../models/Clinic');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const ApiError = require('../utils/apiError');
const time = require('../utils/time');
const { emit } = require('../sockets');
const { requireSlot, onLeave } = require('./availabilityService');
const { activeDoctor, requireClinicStaff } = require('./accessService');
const { notify } = require('./notificationService');
const { offerSlot } = require('./waitlistService');
const { broadcastQueue } = require('./queueService');
const { safeSchedule, cancelReminder } = require('./reminderJob');

const DUPLICATE = 11000;
const RELEASE = { slotKeys: 1, patientKeys: 1, walkInKey: 1 };

const locks = (doctorId, patientId, startAt, endAt) => ({
  slotKeys: time.bucketKeys(doctorId, startAt, endAt),
  patientKeys: time.bucketKeys(patientId, startAt, endAt),
});

const clashError = (err) => (err.code === DUPLICATE
  ? ApiError.conflict(err.keyPattern?.patientKeys ? 'The patient already has an appointment at that time' : 'That slot has just been taken')
  : err);

async function publish(appointment, event) {
  const doctor = await Doctor.findById(appointment.doctor);
  emit(
    [`user:${appointment.patient}`, `user:${doctor.user}`, `clinic:${appointment.clinic}`],
    'appointment:updated',
    { event, id: appointment.id, status: appointment.status, startAt: appointment.startAt, doctorId: String(doctor._id) },
  );
  await broadcastQueue(doctor._id);
}

async function describe(appointment) {
  const clinic = await Clinic.findById(appointment.clinic);
  const local = new Date(appointment.startAt.getTime() + time.offsetMinutesFor(appointment.startAt, clinic) * time.MINUTE).toISOString();
  return `${local.slice(0, 10)} at ${local.slice(11, 16)} (${clinic.name})`;
}

async function requirePatient(patientId) {
  const patient = await User.findOne({ _id: patientId, role: 'patient', isActive: true });
  if (!patient) throw ApiError.notFound('Patient');
  return patient;
}

async function book({ actor, doctorId, patientId, startAt, reason }) {
  const { doctor, clinic } = await activeDoctor(doctorId);
  if (actor.role !== 'patient') await requireClinicStaff(actor, clinic._id);
  await requirePatient(patientId);
  const slot = await requireSlot(doctor, clinic, startAt);

  let appointment;
  try {
    // A single insert guarded by unique indexes: concurrent requests cannot both succeed.
    appointment = await Appointment.create({
      patient: patientId, doctor: doctor._id, clinic: clinic._id, createdBy: actor._id,
      date: slot.date, startAt: slot.startAt, endAt: slot.endAt, reason,
      ...locks(doctor._id, patientId, slot.startAt, slot.endAt),
    });
  } catch (err) {
    throw clashError(err);
  }
  // Leave may have been recorded while this request was in flight.
  if (await onLeave(doctor._id, slot.date)) {
    await appointment.deleteOne();
    throw ApiError.conflict('The doctor is not available at that time');
  }
  await notify(patientId, { type: 'booked', title: 'Appointment booked', message: `Your appointment is on ${await describe(appointment)}.`, appointment: appointment._id });
  await safeSchedule(appointment);
  await publish(appointment, 'booked');
  return appointment;
}

async function walkIn({ actor, doctorId, patientId, reason }) {
  const { doctor, clinic } = await activeDoctor(doctorId);
  await requireClinicStaff(actor, clinic._id);
  await requirePatient(patientId);
  const now = new Date();
  const date = time.localDateFor(now, clinic);
  if (await onLeave(doctor._id, date)) throw ApiError.conflict('The doctor is on leave today');

  let appointment;
  try {
    appointment = await Appointment.create({
      patient: patientId, doctor: doctor._id, clinic: clinic._id, createdBy: actor._id,
      type: 'walk_in', status: 'checked_in', date, reason,
      startAt: now, endAt: new Date(now.getTime() + 15 * time.MINUTE),
      checkedInAt: now, queueOrderAt: now, walkInKey: `${patientId}:${doctor._id}:${date}`,
    });
  } catch (err) {
    if (err.code === DUPLICATE) throw ApiError.conflict('This patient is already in this queue');
    throw err;
  }
  await publish(appointment, 'walk_in');
  return appointment;
}

async function reschedule(appointment, startAt, actor) {
  if (appointment.status !== 'booked') throw ApiError.conflict('Only booked appointments can be rescheduled');
  if (actor.role === 'patient' && appointment.startAt <= new Date()) throw ApiError.conflict('This appointment time has passed');
  const { doctor, clinic } = await activeDoctor(appointment.doctor);
  const slot = await requireSlot(doctor, clinic, startAt);
  const previous = { doctor: doctor._id, date: appointment.date, startAt: appointment.startAt };

  let updated;
  try {
    // One atomic update: if the new slot is taken, the old one is kept.
    updated = await Appointment.findOneAndUpdate(
      { _id: appointment._id, status: 'booked', startAt: appointment.startAt },
      {
        $set: { date: slot.date, startAt: slot.startAt, endAt: slot.endAt, ...locks(doctor._id, appointment.patient, slot.startAt, slot.endAt) },
        $unset: { reminderSentAt: 1 },
      },
      { returnDocument: 'after' },
    );
  } catch (err) {
    throw clashError(err);
  }
  if (!updated) throw ApiError.conflict('The appointment changed, please reload');

  // The reminder task is moved to the new time (and re-armed if it had already fired).
  await safeSchedule(updated);
  await notify(updated.patient, { type: 'rescheduled', title: 'Appointment rescheduled', message: `Your appointment is now on ${await describe(updated)}.`, appointment: updated._id });
  await publish(updated, 'rescheduled');
  if (previous.startAt.getTime() !== updated.startAt.getTime()) await offerSlot(previous);
  return updated;
}

// Status changes are conditional on the current status, so two users cannot both apply one.
async function transition(appointment, from, to, set = {}, unset) {
  let updated;
  try {
    updated = await Appointment.findOneAndUpdate(
      { _id: appointment._id, status: { $in: from } },
      { $set: { status: to, ...set }, ...(unset && { $unset: unset }) },
      { returnDocument: 'after' },
    );
  } catch (err) {
    if (err.code === DUPLICATE) throw ApiError.conflict('Finish the current consultation first');
    throw err;
  }
  if (!updated) throw ApiError.conflict(`This action is not allowed while the appointment is ${appointment.status}`);
  await publish(updated, to);
  return updated;
}

async function cancel(appointment, { actor, reason, offer = true }) {
  if (actor.role === 'patient' && (appointment.status !== 'booked' || appointment.startAt <= new Date())) {
    throw ApiError.conflict('Please contact reception to cancel this appointment');
  }
  const updated = await transition(appointment, ['booked', 'checked_in'], 'cancelled', { cancelReason: reason }, RELEASE);
  await cancelReminder(updated._id, 'appointment_cancelled');
  await notify(updated.patient, { type: 'cancelled', title: 'Appointment cancelled', message: `Your appointment on ${await describe(updated)} was cancelled.`, appointment: updated._id });
  if (offer && updated.type === 'scheduled') await offerSlot(updated);
  return updated;
}

function assertToday(appointment, clinic) {
  if (appointment.date !== time.localDateFor(new Date(), clinic)) {
    throw ApiError.conflict('This is only possible on the day of the appointment');
  }
}

async function checkIn(appointment) {
  assertToday(appointment, await Clinic.findById(appointment.clinic));
  const now = new Date();
  // Arriving early does not move a patient ahead of their booked time.
  const queueOrderAt = new Date(Math.max(now, appointment.startAt));
  const updated = await transition(appointment, ['booked'], 'checked_in', { checkedInAt: now, queueOrderAt });
  // The patient has arrived; a "starting soon" reminder is no longer useful.
  await cancelReminder(updated._id, 'patient_checked_in');
  return updated;
}

async function start(appointment) {
  assertToday(appointment, await Clinic.findById(appointment.clinic));
  return transition(appointment, ['checked_in'], 'in_progress', { startedAt: new Date() });
}

const complete = (appointment) =>
  transition(appointment, ['in_progress'], 'completed', { completedAt: new Date() }, { walkInKey: 1 });

async function noShow(appointment) {
  if (appointment.startAt > new Date()) throw ApiError.conflict('The appointment time has not arrived yet');
  return transition(appointment, ['booked', 'checked_in'], 'no_show', {}, RELEASE);
}

module.exports = { book, walkIn, reschedule, cancel, checkIn, start, complete, noShow };
