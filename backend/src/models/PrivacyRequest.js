const { Schema, model } = require('mongoose');

const REQUEST_TYPES = ['erasure', 'export', 'consent_withdrawal', 'correction'];
const REQUEST_STATUS = ['pending', 'processing', 'completed', 'rejected'];

// Data-subject rights request (erasure / export / consent withdrawal / correction). Clinical
// and financial records that must legally be retained are pseudonymised or kept while the
// account is deactivated; the request and its outcome are always audited.
const privacyRequestSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  type: { type: String, enum: REQUEST_TYPES, required: true },
  status: { type: String, enum: REQUEST_STATUS, default: 'pending' },
  reason: { type: String, maxlength: 500 },
  details: { type: Schema.Types.Mixed },
  decisionNote: { type: String, maxlength: 500 },
  processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  processedAt: Date,
}, { timestamps: true });

privacyRequestSchema.index({ user: 1, createdAt: -1 });
privacyRequestSchema.index({ status: 1, createdAt: -1 });

const PrivacyRequest = model('PrivacyRequest', privacyRequestSchema);
PrivacyRequest.TYPES = REQUEST_TYPES;
PrivacyRequest.STATUS = REQUEST_STATUS;
module.exports = PrivacyRequest;
