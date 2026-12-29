const ApiError = require('../utils/apiError');
const Doctor = require('../models/Doctor');
const { ok } = require('../utils/respond');
const { getQueue } = require('../services/queueService');
const { requireClinicStaff, findAppointmentFor, requireApprovedOrg } = require('../services/accessService');

exports.doctorQueue = async (req, res) => {
  const doctor = await Doctor.findById(req.valid.params.id);
  if (!doctor) throw ApiError.notFound('Doctor');
  if (req.user.role === 'doctor') {
    if (String(doctor.user) !== req.user.id) throw ApiError.forbidden();
    await requireApprovedOrg(req.user, doctor.clinic);
  } else await requireClinicStaff(req.user, doctor.clinic);
  ok(res, await getQueue(doctor._id));
};

exports.position = async (req, res) => {
  const appointment = await findAppointmentFor(req.user, req.valid.params.id);
  const queue = await getQueue(appointment.doctor);
  const entry = queue.waiting.find((w) => w.appointmentId === appointment.id);
  if (!entry) throw ApiError.conflict('This appointment is not waiting in the queue');
  ok(res, { appointmentId: appointment.id, position: entry.position, estimatedWait: entry.estimatedWait });
};
