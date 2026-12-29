const Waitlist = require('../models/Waitlist');
const ApiError = require('../utils/apiError');
const { ok, paginate } = require('../utils/respond');
const { activeDoctor } = require('../services/accessService');
const { openSlots } = require('../services/availabilityService');
const appointments = require('../services/appointmentService');
const { audit } = require('../services/auditService');
const { localDateFor } = require('../utils/time');

exports.join = async (req, res) => {
  const { doctorId, date } = req.valid.body;
  const { doctor, clinic } = await activeDoctor(doctorId);
  if (date < localDateFor(new Date(), clinic)) throw ApiError.badRequest('Date is in the past');
  if ((await openSlots(doctor, clinic, date)).length) throw ApiError.conflict('Slots are still open; book one directly');
  try {
    const entry = await Waitlist.create({ patient: req.user._id, doctor: doctorId, date, activeKey: `${req.user.id}:${doctorId}:${date}` });
    const data = entry.toObject();
    delete data.activeKey;
    ok(res, data, 201);
  } catch (err) {
    if (err.code === 11000) throw ApiError.conflict('You are already on this waitlist');
    throw err;
  }
};

exports.mine = async (req, res) => {
  const populate = {
    path: 'doctor',
    select: 'specialization room clinic user',
    populate: [{ path: 'user', select: 'name' }, { path: 'clinic', select: 'name address' }],
  };
  const { items, meta } = await paginate(Waitlist, { patient: req.user._id }, req.valid.query, {
    sort: { createdAt: -1 },
    populate,
  });
  ok(res, items, 200, meta);
};

exports.leave = async (req, res) => {
  const entry = await Waitlist.findOneAndUpdate(
    { _id: req.valid.params.id, patient: req.user._id, status: { $in: ['waiting', 'notified'] } },
    { $set: { status: 'cancelled' }, $unset: { activeKey: 1 } },
    { returnDocument: 'after' },
  );
  if (!entry) throw ApiError.notFound('Waitlist entry');
  ok(res, entry);
};

exports.claim = async (req, res) => {
  const { startAt } = req.valid.body;
  // Lock the entry first so one patient cannot run two claims at once.
  const entry = await Waitlist.findOneAndUpdate(
    { _id: req.valid.params.id, patient: req.user._id, status: 'notified', offeredSlots: startAt },
    { $set: { status: 'claiming', claimedAt: new Date() } },
    { returnDocument: 'after' },
  );
  if (!entry) throw ApiError.conflict('This slot is not on offer to you');

  let appointment;
  try {
    appointment = await appointments.book({ actor: req.user, doctorId: entry.doctor, patientId: req.user.id, startAt });
  } catch (err) {
    await Waitlist.updateOne({ _id: entry._id, status: 'claiming' }, { $set: { status: 'notified' } });
    throw err;
  }
  await Waitlist.updateOne({ _id: entry._id }, { $set: { status: 'fulfilled', appointment: appointment._id }, $unset: { activeKey: 1 } });
  await audit(req, 'appointment.claimed_from_waitlist', 'Appointment', appointment._id, { patient: req.user._id });
  ok(res, appointment, 201);
};
