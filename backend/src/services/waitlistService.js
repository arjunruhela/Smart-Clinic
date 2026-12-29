const Waitlist = require('../models/Waitlist');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const { notify } = require('./notificationService');
const { emit } = require('../sockets');
const time = require('../utils/time');

// Tell everyone waiting for this doctor and date. The first successful claim wins.
async function offerSlot({ doctor, date, startAt }) {
  if (startAt <= new Date()) return;
  const entries = await Waitlist.find({ doctor, date, status: { $in: ['waiting', 'notified'] } })
    .sort({ createdAt: 1 }).limit(50);
  for (const entry of entries) {
    await Waitlist.updateOne(
      { _id: entry._id, status: { $in: ['waiting', 'notified'] } },
      { $set: { status: 'notified' }, $addToSet: { offeredSlots: startAt } },
    );
    emit(`user:${entry.patient}`, 'waitlist:slot', { waitlistId: entry.id, doctorId: String(doctor), startAt });
    await notify(entry.patient, {
      type: 'waitlist',
      title: 'An appointment slot has opened',
      message: `A slot opened on ${date}. Sign in to claim it; slots go to whoever claims first.`,
    });
  }
}

// Releases claims interrupted by a crash and closes entries for past dates using each
// entry's clinic-local calendar date (IANA timezone when configured, else the clinic offset).
async function sweepWaitlist(now = new Date()) {
  await Waitlist.updateMany(
    { status: 'claiming', claimedAt: { $lt: new Date(now - 5 * 60 * 1000) } },
    { $set: { status: 'notified' } },
  );
  const active = await Waitlist.find({ status: { $in: ['waiting', 'notified'] } })
    .select('_id doctor date').lean();
  if (!active.length) return 0;
  const doctorIds = [...new Set(active.map((entry) => String(entry.doctor)))];
  const doctors = await Doctor.find({ _id: { $in: doctorIds } }).select('clinic').lean();
  const clinicIds = [...new Set(doctors.map((doctor) => String(doctor.clinic)))];
  const clinics = await Clinic.find({ _id: { $in: clinicIds } }).select('timezone utcOffsetMinutes').lean();
  const clinicById = new Map(clinics.map((clinic) => [String(clinic._id), clinic]));
  const clinicByDoctor = new Map(doctors.map((doctor) => [String(doctor._id), clinicById.get(String(doctor.clinic))]));
  const expiredIds = active.filter((entry) => {
    const clinic = clinicByDoctor.get(String(entry.doctor));
    const today = clinic ? time.localDateFor(now, clinic) : time.localDate(now, 330);
    return entry.date < today;
  }).map((entry) => entry._id);
  if (!expiredIds.length) return 0;
  await Waitlist.updateMany(
    { _id: { $in: expiredIds }, status: { $in: ['waiting', 'notified'] } },
    { $set: { status: 'expired' }, $unset: { activeKey: 1 } },
  );
  return expiredIds.length;
}

module.exports = { offerSlot, sweepWaitlist };
