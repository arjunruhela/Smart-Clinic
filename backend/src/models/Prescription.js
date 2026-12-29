const { Schema, model } = require('mongoose');

const medicine = new Schema({
  name: { type: String, required: true },
  dosage: { type: String, required: true },
  frequency: { type: String, required: true },
  durationDays: { type: Number, required: true, min: 1, max: 365 },
  instructions: String,
}, { _id: false });

const editEntry = new Schema({
  editedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  editedAt: { type: Date, default: Date.now },
  changedFields: { type: [String], default: [] },
  note: { type: String, maxlength: 300 },
}, { _id: false });

const snapshot = (fields) => new Schema(fields, { _id: false });

// Prescriptions keep a snapshot of the issuing organization, doctor and patient details so a
// downloaded PDF always reflects who issued it and when it was issued.
const prescriptionSchema = new Schema({
  consultation: { type: Schema.Types.ObjectId, ref: 'Consultation', required: true },
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic' },
  medicines: { type: [medicine], validate: (v) => v.length > 0 },
  advice: { type: String, maxlength: 2000 },
  symptoms: { type: String, maxlength: 2000 },
  diagnosis: { type: String, maxlength: 2000 },
  followUpDate: String,
  ageYears: Number,
  gender: String,
  doctorSnapshot: snapshot({
    name: String,
    qualifications: String,
    registrationNo: String,
    specialization: String,
  }),
  clinicSnapshot: snapshot({
    name: String,
    type: String,
    address: String,
    city: String,
    state: String,
    pincode: String,
    phone: String,
    email: String,
    logoUrl: String,
  }),
  issuedAt: { type: Date, default: Date.now },
  version: { type: Number, default: 1 },
  editHistory: { type: [editEntry], default: [] },
  status: { type: String, enum: ['issued', 'revoked'], default: 'issued' },
  revokedReason: String,
  revokedAt: Date,
}, { timestamps: true });

prescriptionSchema.index({ patient: 1, createdAt: -1 });
prescriptionSchema.index({ appointment: 1 });
prescriptionSchema.index({ clinic: 1, createdAt: -1 });
// At most one active (issued, non-revoked) prescription per encounter. Revoked prescriptions
// stay as a permanent record without blocking a corrected replacement.
prescriptionSchema.index(
  { appointment: 1 },
  { name: 'prescription_active_appointment_unique', unique: true, partialFilterExpression: { status: 'issued' } },
);

module.exports = model('Prescription', prescriptionSchema);
