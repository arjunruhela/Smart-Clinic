const { Schema, model } = require('mongoose');
const env = require('../config/env');

const notificationSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: {
    type: String,
    enum: ['booked', 'cancelled', 'rescheduled', 'reminder', 'waitlist', 'prescription', 'queue', 'billing', 'organization', 'system'],
    required: true,
  },
  title: { type: String, required: true },
  message: { type: String, required: true },
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
  // Optional unique key so retries / concurrent jobs cannot create duplicate notifications.
  dedupeKey: String,
  emailStatus: { type: String, enum: ['pending', 'sent', 'skipped', 'failed'], default: 'pending' },
  pushStatus: { type: String, enum: ['not_sent', 'sent', 'skipped', 'failed', 'partial'], default: 'not_sent' },
  readAt: Date,
}, { timestamps: true });

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });
if (env.retention.notificationDays > 0) {
  notificationSchema.index(
    { createdAt: 1 },
    { name: 'notification_ttl', expireAfterSeconds: env.retention.notificationDays * 86400 },
  );
}

module.exports = model('Notification', notificationSchema);
