const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const User = require('../models/User');
const ApiError = require('../utils/apiError');
const { ok } = require('../utils/respond');
const {
  findAppointmentFor, assertCanReadPrescription, ownDoctorProfile, requireApprovedOrg,
} = require('../services/accessService');
const { audit } = require('../services/auditService');
const { notify } = require('../services/notificationService');
const { buildPrescriptionPdf } = require('../services/pdfService');

function ageFromDob(dob, at = new Date()) {
  if (!dob) return null;
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return null;
  const ref = new Date(at);
  let age = ref.getUTCFullYear() - d.getUTCFullYear();
  const m = ref.getUTCMonth() - d.getUTCMonth();
  if (m < 0 || (m === 0 && ref.getUTCDate() < d.getUTCDate())) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

// Clinical records are open to the patient and to treating doctors, not to reception or admin.
async function readableConsultation(req) {
  const appointment = await findAppointmentFor(req.user, req.valid.params.id);
  const consultation = await Consultation.findOne({ appointment: appointment._id });
  return { appointment, consultation };
}

exports.save = async (req, res) => {
  const appointment = await findAppointmentFor(req.user, req.valid.params.id);
  if (!['in_progress', 'completed'].includes(appointment.status)) {
    throw ApiError.conflict('Start the consultation before recording notes');
  }
  const { amendmentReason, ...body } = req.valid.body;
  const existing = await Consultation.findOne({ appointment: appointment._id });
  if (!existing) {
    const consultation = await Consultation.create({
      ...body, appointment: appointment._id, patient: appointment.patient, doctor: appointment.doctor, version: 1,
    });
    await audit(req, 'consultation.created', 'Consultation', consultation._id, { patient: appointment.patient });
    ok(res, consultation, 201);
    return;
  }
  // Completed encounters are amended, never silently overwritten: every change keeps the
  // previous values, the actor, the time, the changed fields and a clinical reason.
  if (appointment.status === 'completed' && !amendmentReason) {
    throw ApiError.badRequest('An amendment reason is required to edit a completed consultation');
  }
  const changedFields = [];
  const previous = {};
  for (const [key, value] of Object.entries(body)) {
    if (value === undefined) continue;
    if (JSON.stringify(existing.get(key)) !== JSON.stringify(value)) {
      previous[key] = existing.get(key) ?? null;
      existing.set(key, value);
      changedFields.push(key);
    }
  }
  if (!changedFields.length) {
    ok(res, existing, 200);
    return;
  }
  existing.version = (existing.version || 1) + 1;
  existing.amendments.push({
    version: existing.version,
    amendedBy: req.user._id,
    amendedAt: new Date(),
    changedFields,
    previous,
    ...(amendmentReason && { reason: amendmentReason }),
  });
  await existing.save();
  await audit(req, 'consultation.amended', 'Consultation', existing._id, {
    patient: appointment.patient,
    metadata: { changedFields, version: existing.version, ...(amendmentReason && { reason: amendmentReason }) },
  });
  ok(res, existing, 200);
};

exports.get = async (req, res) => {
  const { consultation } = await readableConsultation(req);
  if (!consultation) throw ApiError.notFound('Consultation');
  await audit(req, 'consultation.viewed', 'Consultation', consultation._id, { patient: consultation.patient });
  ok(res, consultation);
};

exports.issuePrescription = async (req, res) => {
  const { appointment, consultation } = await readableConsultation(req);
  if (!consultation) throw ApiError.conflict('Record consultation notes first');
  if (await Prescription.exists({ appointment: appointment._id, status: 'issued' })) {
    throw ApiError.conflict('An active prescription already exists for this consultation. Edit or revoke it instead.');
  }
  const body = req.valid.body;
  const [doctor, clinic, patient] = await Promise.all([
    Doctor.findById(appointment.doctor).populate('user', 'name'),
    Clinic.findById(appointment.clinic),
    User.findById(appointment.patient).select('name patientProfile'),
  ]);
  if (!doctor) throw ApiError.notFound('Doctor');
  const issuedAt = new Date();
  const profile = patient?.patientProfile || {};
  const ageYears = body.ageYears ?? ageFromDob(profile.dateOfBirth, issuedAt) ?? undefined;
  let prescription;
  try {
    prescription = await Prescription.create({
      ...body,
      ageYears,
      gender: body.gender || profile.gender,
      // Fall back to what the doctor recorded in the consultation so the Rx is never blank.
      diagnosis: body.diagnosis ?? consultation.diagnosis,
      symptoms: body.symptoms ?? consultation.symptoms,
      followUpDate: body.followUpDate ?? consultation.followUpDate,
      consultation: consultation._id,
      appointment: appointment._id,
      patient: appointment.patient,
      doctor: appointment.doctor,
      clinic: appointment.clinic,
      issuedAt,
      version: 1,
      doctorSnapshot: {
        name: doctor.user?.name,
        qualifications: doctor.qualifications,
        registrationNo: doctor.registrationNo,
        specialization: doctor.specialization,
      },
      ...(clinic && {
        clinicSnapshot: {
          name: clinic.name,
          type: clinic.type,
          address: clinic.address,
          city: clinic.city,
          state: clinic.state,
          pincode: clinic.pincode,
          phone: clinic.phone,
          email: clinic.email,
          logoUrl: clinic.logoUrl,
        },
      }),
    });
  } catch (err) {
    // The unique partial index is the final guard against two active prescriptions for one visit.
    if (err.code === 11000) throw ApiError.conflict('An active prescription already exists for this consultation');
    throw err;
  }
  await audit(req, 'prescription.issued', 'Prescription', prescription._id, { patient: appointment.patient });
  await notify(appointment.patient, { type: 'prescription', title: 'New prescription', message: 'A new prescription is available in your account.', appointment: appointment._id });
  ok(res, prescription, 201);
};

exports.updatePrescription = async (req, res) => {
  const doctor = await ownDoctorProfile(req.user);
  await requireApprovedOrg(req.user, doctor.clinic);
  const prescription = await Prescription.findOne({ _id: req.valid.params.id, doctor: doctor._id });
  if (!prescription) throw ApiError.notFound('Prescription');
  if (prescription.status === 'revoked') throw ApiError.conflict('Revoked prescriptions cannot be edited');
  const { note, ...fields } = req.valid.body;
  const changedFields = [];
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue;
    if (JSON.stringify(prescription.get(key)) !== JSON.stringify(value)) {
      prescription.set(key, value);
      changedFields.push(key);
    }
  }
  if (!changedFields.length) throw ApiError.badRequest('No changes to save');
  prescription.version = (prescription.version || 1) + 1;
  prescription.editHistory.push({
    editedBy: req.user._id, editedAt: new Date(), changedFields, ...(note && { note }),
  });
  await prescription.save();
  await audit(req, 'prescription.edited', 'Prescription', prescription._id, {
    patient: prescription.patient, metadata: { changedFields, version: prescription.version },
  });
  await notify(prescription.patient, {
    type: 'prescription', title: 'Prescription updated',
    message: 'Your doctor updated a prescription in your health records.', appointment: prescription.appointment,
  });
  ok(res, prescription);
};

exports.revokePrescription = async (req, res) => {
  const doctor = await ownDoctorProfile(req.user);
  await requireApprovedOrg(req.user, doctor.clinic);
  const prescription = await Prescription.findOneAndUpdate(
    { _id: req.valid.params.id, doctor: doctor._id, status: 'issued' },
    { status: 'revoked', revokedReason: req.valid.body.reason, revokedAt: new Date() },
    { returnDocument: 'after' },
  );
  if (!prescription) throw ApiError.notFound('Active prescription');
  await audit(req, 'prescription.revoked', 'Prescription', prescription._id, { patient: prescription.patient });
  ok(res, prescription);
};

async function requireReadablePrescription(req, prescription) {
  try {
    return await assertCanReadPrescription(req.user, prescription);
  } catch (err) {
    await audit(req, 'access.prescription_denied', 'Prescription', prescription?._id, {
      patient: prescription?.patient?._id || prescription?.patient,
      clinic: prescription?.clinic?._id || prescription?.clinic,
      metadata: { resource: 'prescription' },
    }).catch(() => {});
    // Answer 404 so unauthorized callers cannot probe prescription existence.
    throw ApiError.notFound('Prescription');
  }
}

exports.getPrescription = async (req, res) => {
  const prescription = await Prescription.findById(req.valid.params.id);
  if (!prescription) throw ApiError.notFound('Prescription');
  const access = await requireReadablePrescription(req, prescription);
  await audit(req, 'prescription.viewed', 'Prescription', prescription._id, {
    patient: prescription.patient,
    ...(access.role === 'doctor' && { clinic: access.clinic }),
  });
  ok(res, prescription);
};

exports.getPrescriptionPdf = async (req, res) => {
  const prescription = await Prescription.findById(req.valid.params.id)
    .populate('patient', 'name phone email patientProfile')
    .populate({
      path: 'doctor',
      select: 'user specialization qualifications registrationNo',
      populate: { path: 'user', select: 'name' },
    })
    .populate('clinic')
    .populate('appointment', 'date startAt status');
  if (!prescription) throw ApiError.notFound('Prescription');
  const patientId = String(prescription.patient?._id || prescription.patient);
  await requireReadablePrescription(req, prescription);
  const buffer = await buildPrescriptionPdf(prescription);
  await audit(req, 'prescription.pdf_downloaded', 'Prescription', prescription._id, {
    patient: patientId, clinic: prescription.clinic?._id || prescription.clinic,
  });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="prescription-${String(prescription._id).slice(-6)}.pdf"`,
    'Content-Length': String(buffer.length),
  });
  res.send(buffer);
};

exports._internal = { ageFromDob };
