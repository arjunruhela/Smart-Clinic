const DoctorAvailability = require('../models/DoctorAvailability');
const Appointment = require('../models/Appointment');
const ApiError = require('../utils/apiError');
const time = require('../utils/time');

const MAX_DAYS_AHEAD = 90;

const onLeave = async (doctorId, date) => Boolean(await DoctorAvailability.exists({
  doctor: doctorId, kind: 'leave', startDate: { $lte: date }, endDate: { $gte: date },
}));

// All slots in the doctor's working windows for one clinic-local date (ignores existing bookings).
async function slotsForDate(doctor, clinic, date) {
  if (await onLeave(doctor._id, date)) return [];
  const windows = await DoctorAvailability.find({ doctor: doctor._id, kind: 'weekly', dayOfWeek: time.dayOfWeek(date) });
  return buildSlots(windows, clinic, date);
}

function buildSlots(windows, clinic, date) {
  const slots = [];
  for (const w of windows) {
    for (let m = time.toMinutes(w.startTime); m + w.slotMinutes <= time.toMinutes(w.endTime); m += w.slotMinutes) {
      const startAt = time.zonedToUtcFor(date, m, clinic);
      slots.push({ startAt, endAt: new Date(startAt.getTime() + w.slotMinutes * time.MINUTE) });
    }
  }
  return slots.sort((a, b) => a.startAt - b.startAt);
}

const overlaps = (slot, busy) => busy.some((b) => b.startAt < slot.endAt && b.endAt > slot.startAt);

async function openSlots(doctor, clinic, date) {
  const slots = await slotsForDate(doctor, clinic, date);
  const busy = await Appointment.find({ doctor: doctor._id, date, slotKeys: { $exists: true } });
  return slots.filter((s) => s.startAt > new Date() && !overlaps(s, busy));
}

/**
 * Batch variant used by discovery: computes open slots for many doctors on one date using
 * three bulk queries (windows + leaves + busy appointments) instead of per-doctor queries.
 * Returns a Map keyed by doctor id -> open slot array.
 */
async function openSlotsForDoctors(doctors, date) {
  const result = new Map();
  if (!doctors.length) return result;
  const ids = doctors.map((doctor) => doctor._id);
  const day = time.dayOfWeek(date);
  const [windows, leaves, busy] = await Promise.all([
    DoctorAvailability.find({ doctor: { $in: ids }, kind: 'weekly', dayOfWeek: day }).select('doctor startTime endTime slotMinutes').lean(),
    DoctorAvailability.find({
      doctor: { $in: ids }, kind: 'leave', startDate: { $lte: date }, endDate: { $gte: date },
    }).select('doctor').lean(),
    Appointment.find({ doctor: { $in: ids }, date, slotKeys: { $exists: true } }).select('doctor startAt endAt').lean(),
  ]);
  const leaveSet = new Set(leaves.map((leave) => String(leave.doctor)));
  const windowsByDoctor = new Map();
  for (const window of windows) {
    const key = String(window.doctor);
    if (!windowsByDoctor.has(key)) windowsByDoctor.set(key, []);
    windowsByDoctor.get(key).push(window);
  }
  const busyByDoctor = new Map();
  for (const appointment of busy) {
    const key = String(appointment.doctor);
    if (!busyByDoctor.has(key)) busyByDoctor.set(key, []);
    busyByDoctor.get(key).push(appointment);
  }
  const now = new Date();
  for (const doctor of doctors) {
    const key = String(doctor._id);
    if (leaveSet.has(key) || !doctor.clinic) {
      result.set(key, []);
      continue;
    }
    const slots = buildSlots(windowsByDoctor.get(key) || [], doctor.clinic, date);
    const busyForDoctor = busyByDoctor.get(key) || [];
    result.set(key, slots.filter((slot) => slot.startAt > now && !overlaps(slot, busyForDoctor)));
  }
  return result;
}

async function requireSlot(doctor, clinic, startAt) {
  if (startAt <= new Date()) throw ApiError.badRequest('Choose a time in the future');
  if (startAt - Date.now() > MAX_DAYS_AHEAD * 24 * 60 * time.MINUTE) {
    throw ApiError.badRequest(`Bookings open ${MAX_DAYS_AHEAD} days ahead`);
  }
  const date = time.localDateFor(startAt, clinic);
  const slot = (await slotsForDate(doctor, clinic, date)).find((s) => s.startAt.getTime() === startAt.getTime());
  if (!slot) throw ApiError.conflict('The doctor is not available at that time');
  return { ...slot, date };
}

module.exports = {
  onLeave, slotsForDate, openSlots, openSlotsForDoctors, requireSlot,
};
