const { Schema, model } = require('mongoose');

// kind = 'weekly' is a recurring working window; kind = 'leave' is an inclusive date range off.
const availabilitySchema = new Schema({
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  kind: { type: String, enum: ['weekly', 'leave'], required: true },
  dayOfWeek: { type: Number, min: 0, max: 6 },
  startTime: String,
  endTime: String,
  slotMinutes: { type: Number, min: 5, max: 120 },
  startDate: String,
  endDate: String,
  reason: { type: String, maxlength: 200 },
}, { timestamps: true });

availabilitySchema.index({ doctor: 1, kind: 1, dayOfWeek: 1 });

module.exports = model('DoctorAvailability', availabilitySchema);
