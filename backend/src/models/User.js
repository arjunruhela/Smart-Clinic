const { Schema, model } = require('mongoose');

const ROLES = ['patient', 'doctor', 'receptionist', 'org_admin', 'admin'];

const patientProfile = new Schema({
  dateOfBirth: Date,
  gender: { type: String, enum: ['female', 'male', 'other', 'undisclosed'] },
  bloodGroup: { type: String, enum: ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'] },
  allergies: { type: [String], default: undefined },
  emergencyContact: { name: String, phone: String },
}, { _id: false });

// Versioned record of privacy-notice / consent acceptances. Append-only: withdrawal is recorded
// separately so the history of what the user agreed to remains auditable.
const consentSchema = new Schema({
  version: { type: String, required: true, maxlength: 64 },
  purpose: { type: String, default: 'account_and_care', maxlength: 80 },
  acceptedAt: { type: Date, default: Date.now },
  ip: String,
  context: { type: String, maxlength: 80 },
}, { _id: false });

const withdrawalSchema = new Schema({
  purpose: { type: String, required: true, maxlength: 80 },
  withdrawnAt: { type: Date, default: Date.now },
  note: { type: String, maxlength: 300 },
}, { _id: false });

const userSchema = new Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, lowercase: true, trim: true },
  phone: { type: String, trim: true },
  passwordHash: { type: String, select: false },
  role: { type: String, enum: ROLES, default: 'patient' },
  // Home organization: receptionists, org admins, front-desk registered patients and doctors.
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic' },
  patientProfile,
  isActive: { type: Boolean, default: true },
  tokenVersion: { type: Number, default: 0, select: false },
  // Accounts created by staff/admin/seed default to verified. Public self-registration explicitly
  // sets emailVerifiedAt: null + emailVerificationRequired: true until the emailed token is used.
  emailVerifiedAt: { type: Date, default: Date.now },
  emailVerificationRequired: { type: Boolean, default: false },
  pendingEmail: { type: String, lowercase: true, trim: true },
  privacyNoticeVersion: String,
  consents: { type: [consentSchema], default: [] },
  consentWithdrawals: { type: [withdrawalSchema], default: [] },
  erasedAt: Date,
}, {
  timestamps: true,
  toJSON: {
    transform: (_doc, ret) => {
      delete ret.passwordHash;
      delete ret.tokenVersion;
      delete ret.__v;
      return ret;
    },
  },
});

// Email is optional for walk-in patients, but unique when present.
userSchema.index({ email: 1 }, { unique: true, partialFilterExpression: { email: { $type: 'string' } } });
userSchema.index({ role: 1, name: 1 });
userSchema.index({ phone: 1 });
userSchema.index({ clinic: 1, role: 1 });

module.exports = model('User', userSchema);
module.exports.ROLES = ROLES;
