const { Schema, model } = require('mongoose');

const doctorSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
  specialization: { type: String, required: true, trim: true },
  qualifications: { type: String, trim: true },
  room: { type: String, trim: true },
  bio: { type: String, maxlength: 1000 },
  consultationFee: { type: Number, default: 500, min: 0, max: 100000 },
  experienceYears: { type: Number, default: 0, min: 0, max: 80 },
  registrationNo: { type: String, trim: true, maxlength: 60 },
  languages: { type: [String], default: [] },
  isActive: { type: Boolean, default: true },
}, { timestamps: true });

doctorSchema.index({ clinic: 1, specialization: 1 });
doctorSchema.index({ clinic: 1, isActive: 1 });
doctorSchema.index({ consultationFee: 1 });

module.exports = model('Doctor', doctorSchema);
