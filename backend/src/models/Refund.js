const { Schema, model } = require('mongoose');

const REFUND_MODES = ['gateway', 'manual'];
const REFUND_STATUS = ['pending', 'processed', 'failed'];

// One immutable refund record per payment attempt. A payment can have at most one active
// (pending or processed) refund at a time via the unique activeKey; a failed refund releases the
// key so a retry can be recorded, while every attempt remains in the audit trail.
const refundSchema = new Schema({
  invoice: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  payment: { type: Schema.Types.ObjectId, ref: 'Payment', required: true },
  amount: { type: Number, required: true, min: 0.01, max: 100000000 },
  mode: { type: String, enum: REFUND_MODES, required: true },
  status: { type: String, enum: REFUND_STATUS, default: 'pending' },
  // String(payment._id) while pending/processed; unset when failed. Unique when present.
  activeKey: String,
  idempotencyKey: String,
  gatewayPaymentId: String,
  gatewayRefundId: String,
  gatewayStatus: String,
  reason: { type: String, maxlength: 300 },
  // Required for manual (offline) refunds so staff record the external payment reference.
  reference: { type: String, maxlength: 120 },
  requestedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  processedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  gatewayRequestedAt: Date,
  processedAt: Date,
  failedAt: Date,
  failureReason: String,
}, { timestamps: true });

refundSchema.index({ payment: 1, createdAt: -1 });
refundSchema.index({ invoice: 1, status: 1, createdAt: -1 });
refundSchema.index({ activeKey: 1 }, { unique: true, partialFilterExpression: { activeKey: { $type: 'string' } } });
refundSchema.index(
  { payment: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
refundSchema.index({ gatewayRefundId: 1 }, { partialFilterExpression: { gatewayRefundId: { $type: 'string' } } });

const Refund = model('Refund', refundSchema);
Refund.MODES = REFUND_MODES;
Refund.STATUS = REFUND_STATUS;
module.exports = Refund;
