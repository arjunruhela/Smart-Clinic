const AuditLog = require('../models/AuditLog');
const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const Prescription = require('../models/Prescription');
const Invoice = require('../models/Invoice');
const logger = require('../utils/logger');

// Best-effort resolution of the organization an audit entry belongs to, so org admins can
// review their own organization's trail without seeing other organizations.
async function resolveClinic(req, entityType, entityId, explicit) {
  if (explicit) return explicit;
  const user = req?.user;
  if (entityType === 'Clinic') return entityId || null;
  if (user?.clinic) return user.clinic;
  if (!entityId) return null;
  try {
    if (entityType === 'Appointment') {
      const appointment = await Appointment.findById(entityId).select('clinic').lean();
      return appointment?.clinic || null;
    }
    if (entityType === 'Doctor') {
      const doctor = await Doctor.findById(entityId).select('clinic').lean();
      return doctor?.clinic || null;
    }
    if (entityType === 'Prescription') {
      const prescription = await Prescription.findById(entityId).select('clinic appointment').lean();
      if (prescription?.clinic) return prescription.clinic;
      if (prescription?.appointment) {
        const appointment = await Appointment.findById(prescription.appointment).select('clinic').lean();
        return appointment?.clinic || null;
      }
      return null;
    }
    if (entityType === 'Invoice') {
      const invoice = await Invoice.findById(entityId).select('clinic').lean();
      return invoice?.clinic || null;
    }
    if (user?.role === 'doctor') {
      const doctor = await Doctor.findOne({ user: user._id }).select('clinic').lean();
      return doctor?.clinic || null;
    }
  } catch {
    return null;
  }
  return null;
}

// `metadata` must hold identifiers and field names only, never clinical content.
async function audit(req, action, entityType, entityId, {
  patient, metadata, clinic,
} = {}) {
  try {
    const clinicId = clinic || await resolveClinic(req, entityType, entityId);
    await AuditLog.create({
      actor: req?.user?._id, actorRole: req?.user?.role, ip: req?.ip,
      action, entityType, entityId, patient, metadata, ...(clinicId && { clinic: clinicId }),
    });
  } catch (err) {
    logger.error(`Audit write failed for ${action}: ${err.message}`);
  }
}

module.exports = { audit };
