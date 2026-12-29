const { Schema, model } = require('mongoose');
const env = require('../config/env');

const auditSchema = new Schema({
  actor: { type: Schema.Types.ObjectId, ref: 'User' },
  actorRole: String,
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic' },
  action: { type: String, required: true },
  entityType: { type: String, required: true },
  entityId: { type: Schema.Types.ObjectId },
  patient: { type: Schema.Types.ObjectId, ref: 'User' },
  metadata: Schema.Types.Mixed,
  ip: String,
}, { timestamps: { createdAt: true, updatedAt: false } });

auditSchema.index({ createdAt: -1 });
auditSchema.index({ patient: 1, createdAt: -1 });
auditSchema.index({ actor: 1, createdAt: -1 });
auditSchema.index({ clinic: 1, createdAt: -1 });
// Audit retention is configurable to match the operator's legal/retention policy. 0 disables it.
if (env.retention.auditLogDays > 0) {
  auditSchema.index(
    { createdAt: 1 },
    { name: 'audit_log_ttl', expireAfterSeconds: env.retention.auditLogDays * 86400 },
  );
}

module.exports = model('AuditLog', auditSchema);
