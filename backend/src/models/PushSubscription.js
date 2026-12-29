const { Schema, model } = require('mongoose');

const pushSubscriptionSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  endpoint: { type: String, required: true, unique: true },
  keys: {
    p256dh: { type: String, required: true },
    auth: { type: String, required: true },
  },
  userAgent: { type: String, maxlength: 300 },
  failureCount: { type: Number, default: 0 },
  lastUsedAt: Date,
}, { timestamps: true });

pushSubscriptionSchema.index({ user: 1, createdAt: -1 });

module.exports = model('PushSubscription', pushSubscriptionSchema);
