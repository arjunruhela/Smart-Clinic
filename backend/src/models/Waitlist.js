const { Schema, model } = require('mongoose');

const STATUS = ['waiting', 'notified', 'claiming', 'fulfilled', 'cancelled', 'expired'];

const waitlistSchema = new Schema({
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  date: { type: String, required: true },
  status: { type: String, enum: STATUS, default: 'waiting' },
  offeredSlots: { type: [Date], default: [] },
  claimedAt: Date,
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
  activeKey: { type: String, select: false },
}, { timestamps: true });

waitlistSchema.index({ activeKey: 1 }, { unique: true, partialFilterExpression: { activeKey: { $exists: true } } });
waitlistSchema.index({ doctor: 1, date: 1, status: 1, createdAt: 1 });

module.exports = model('Waitlist', waitlistSchema);
