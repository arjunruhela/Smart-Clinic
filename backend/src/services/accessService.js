const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const Appointment = require('../models/Appointment');
const ApiError = require('../utils/apiError');

// Organization isolation helpers.
// - role "admin" is the platform (super) administrator and may act across organizations.
// - role "org_admin" manages only the organization stored in user.clinic.
// - role "receptionist" works only at the organization stored in user.clinic.
// - role "doctor" is linked to an organization through their Doctor profile.
const isPlatformAdmin = (user) => user?.role === 'admin';
const isOrgStaff = (user) => ['admin', 'org_admin', 'receptionist'].includes(user?.role);

// Appointment statuses that represent an actual episode of care. A merely booked future
// appointment is not enough to unlock a patient's full clinical history.
const CARE_STATUSES = ['checked_in', 'in_progress', 'completed'];

async function ownDoctorProfile(user) {
  const doctor = await Doctor.findOne({ user: user._id });
  if (!doctor) throw ApiError.forbidden('No doctor profile is linked to this account');
  return doctor;
}

// A doctor (or booking) is only available while their organization is approved and active.
async function activeDoctor(doctorId) {
  const doctor = await Doctor.findOne({ _id: doctorId, isActive: true });
  if (!doctor) throw ApiError.notFound('Doctor');
  const clinic = await Clinic.findOne({ _id: doctor.clinic, isActive: true, approvalStatus: 'approved' });
  if (!clinic) throw ApiError.notFound('Clinic');
  return { doctor, clinic };
}

function assertClinicStaff(user, clinicId) {
  if (isPlatformAdmin(user)) return;
  if (['receptionist', 'org_admin'].includes(user.role) && user.clinic && String(user.clinic) === String(clinicId)) return;
  throw ApiError.forbidden();
}

// Organization-bound accounts (org admins, receptionists and doctors) can only operate after
// their organization has been approved and while it is active. Platform admins are cross-org
// and are not blocked by an organization's approval state.
async function requireApprovedOrg(user, clinicId) {
  const id = clinicId || user.clinic;
  if (!id) throw ApiError.forbidden('No organization is linked to this account');
  const clinic = await Clinic.findById(id);
  if (!clinic) throw ApiError.forbidden('Organization not found');
  if (user.role !== 'admin' && clinic.approvalStatus !== 'approved') {
    throw ApiError.forbidden('Your organization is awaiting approval');
  }
  if (!clinic.isActive) throw ApiError.forbidden('This organization is inactive');
  return clinic;
}

// Staff-membership check plus approved/active organization enforcement for every
// organization-bound role (not just org_admin).
async function requireClinicStaff(user, clinicId) {
  assertClinicStaff(user, clinicId);
  if (isPlatformAdmin(user)) return null;
  return requireApprovedOrg(user, clinicId);
}

// Records the caller may not see answer 404, so that ids cannot be probed.
async function findAppointmentFor(user, appointmentId) {
  const filter = { _id: appointmentId };
  if (user.role === 'patient') filter.patient = user._id;
  if (user.role === 'doctor') {
    const doctor = await ownDoctorProfile(user);
    await requireApprovedOrg(user, doctor.clinic);
    filter.doctor = doctor._id;
  }
  if (['receptionist', 'org_admin'].includes(user.role)) {
    if (!user.clinic) throw ApiError.forbidden();
    await requireApprovedOrg(user, user.clinic);
    filter.clinic = user.clinic;
  }
  const appointment = await Appointment.findOne(filter);
  if (!appointment) throw ApiError.notFound('Appointment');
  return appointment;
}

// Patient self-access is always allowed. A doctor may read records only for patients with an
// active or past episode of care at the doctor's OWN approved organization. The returned
// access context is used by controllers to narrow history, consultations and prescriptions to
// that organization. Cross-organization sharing would require a separate patient-consented
// mechanism and is intentionally not granted here.
async function assertCanReadHistory(user, patientId) {
  if (user.role === 'patient' && String(user.id) === String(patientId)) {
    return { role: 'patient', clinic: null, doctorId: null };
  }
  if (user.role === 'doctor') {
    const doctor = await ownDoctorProfile(user);
    const clinic = await Clinic.findOne({ _id: doctor.clinic, isActive: true, approvalStatus: 'approved' });
    if (!clinic) throw ApiError.forbidden('You do not have access to this patient\'s records');
    const related = await Appointment.exists({
      doctor: doctor._id,
      patient: patientId,
      clinic: doctor.clinic,
      $or: [
        { status: { $in: CARE_STATUSES } },
        { status: 'booked', startAt: { $lte: new Date() } },
      ],
    });
    if (related) return { role: 'doctor', clinic: doctor.clinic, doctorId: doctor._id };
  }
  throw ApiError.forbidden('You do not have access to this patient\'s records');
}

// Prescription/PDF access follows the same rules and is additionally scoped to the
// organization that issued the prescription.
async function assertCanReadPrescription(user, prescription) {
  const patientId = String(prescription.patient?._id || prescription.patient);
  const access = await assertCanReadHistory(user, patientId);
  if (access.role === 'doctor') {
    if (!prescription.clinic || String(prescription.clinic?._id || prescription.clinic) !== String(access.clinic)) {
      throw ApiError.forbidden('You do not have access to this prescription');
    }
  }
  return access;
}

module.exports = {
  ownDoctorProfile,
  activeDoctor,
  assertClinicStaff,
  requireClinicStaff,
  requireApprovedOrg,
  findAppointmentFor,
  assertCanReadHistory,
  assertCanReadPrescription,
  isPlatformAdmin,
  isOrgStaff,
};
