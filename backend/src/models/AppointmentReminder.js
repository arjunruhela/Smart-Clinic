const { Schema, model } = require('mongoose');

const deliveryState = new Schema({
  status: { type: String, enum: ['pending', 'sent', 'skipped', 'failed', 'partial'], default: 'pending' },
  at: Date,
  error: String,
}, { _id: false });

// One persistent reminder task per appointment. The task is created when an appointment is
// booked, moved when it is rescheduled, cancelled when it is cancelled, and claimed atomically
// by the background job, so reminders survive restarts and are never sent twice.
const reminderSchema = new Schema({
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment', required: true, unique: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  forStartAt: { type: Date, required: true },
  scheduledFor: { type: Date, required: true },
  leadMinutes: { type: Number, default: 60, min: 5, max: 2880 },
  status: { type: String, enum: ['scheduled', 'processing', 'sent', 'cancelled', 'failed', 'expired'], default: 'scheduled' },
  attempts: { type: Number, default: 0 },
  nextAttemptAt: Date,
  claimedAt: Date,
  sentAt: Date,
  cancelledAt: Date,
  cancelReason: String,
  lastError: String,
  delivery: {
    inApp: deliveryState,
    socket: deliveryState,
    email: deliveryState,
    push: deliveryState,
  },
}, { timestamps: true });

reminderSchema.index({ status: 1, scheduledFor: 1 });
reminderSchema.index({ status: 1, nextAttemptAt: 1, scheduledFor: 1 });
reminderSchema.index({ clinic: 1, scheduledFor: 1 });
reminderSchema.index({ patient: 1, scheduledFor: -1 });

module.exports = model('AppointmentReminder', reminderSchema);
