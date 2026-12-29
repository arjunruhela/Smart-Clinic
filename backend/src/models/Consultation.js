const { Schema, model } = require('mongoose');

// Append-only record of every amendment to a consultation: who changed what, when and why,
// together with the previous values so no clinical content is silently overwritten.
const amendmentEntry = new Schema({
  version: { type: Number, required: true },
  amendedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  amendedAt: { type: Date, default: Date.now },
  changedFields: { type: [String], default: [] },
  previous: Schema.Types.Mixed,
  reason: { type: String, maxlength: 300 },
}, { _id: false });

const consultationSchema = new Schema({
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  symptoms: { type: String, maxlength: 2000 },
  diagnosis: { type: String, maxlength: 2000 },
  notes: { type: String, required: true, maxlength: 5000 },
  followUpDate: String,
  version: { type: Number, default: 1 },
  amendments: { type: [amendmentEntry], default: [] },
}, { timestamps: true });

consultationSchema.index({ patient: 1, createdAt: -1 });

module.exports = model('Consultation', consultationSchema);
