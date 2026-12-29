const { Schema, model } = require('mongoose');
const { PAYMENT_METHODS } = require('./Invoice');

const PAYMENT_STATUS = ['pending', 'authorized', 'success', 'failed', 'refunded'];

const paymentSchema = new Schema({
  invoice: { type: Schema.Types.ObjectId, ref: 'Invoice', required: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  amount: { type: Number, required: true, min: 0.01, max: 100000000 },
  method: { type: String, enum: PAYMENT_METHODS, required: true },
  // 'authorized' is an intermediate gateway state only; it is never treated as paid.
  status: { type: String, enum: PAYMENT_STATUS, default: 'pending' },
  provider: { type: String, enum: ['cash', 'razorpay', 'manual'], default: 'manual' },
  razorpayOrderId: String,
  razorpayPaymentId: String,
  // Last gateway status observed (authorized / captured / failed / refunded ...).
  gatewayStatus: String,
  receipt: String,
  idempotencyKey: String,
  // One open gateway order per invoice: guarded by a partial unique index on orderOpen=true.
  orderOpen: { type: Boolean, default: false },
  orderExpiresAt: Date,
  collectedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  notes: { type: String, maxlength: 500 },
  failureReason: String,
  paidAt: Date,
  refundedAt: Date,
  refundReason: String,
}, { timestamps: true });

paymentSchema.index({ invoice: 1, createdAt: -1 });
paymentSchema.index({ clinic: 1, createdAt: -1 });
paymentSchema.index({ patient: 1, createdAt: -1 });
paymentSchema.index({ status: 1, orderOpen: 1, orderExpiresAt: 1 });
paymentSchema.index({ razorpayOrderId: 1 }, { unique: true, partialFilterExpression: { razorpayOrderId: { $type: 'string' } } });
paymentSchema.index({ razorpayPaymentId: 1 }, { unique: true, partialFilterExpression: { razorpayPaymentId: { $type: 'string' } } });
// Idempotency keys are scoped to the tenant/organization and invoice, never global.
paymentSchema.index(
  { clinic: 1, invoice: 1, idempotencyKey: 1 },
  { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } },
);
// At most one open (unpaid, non-expired) gateway order per invoice at any moment.
paymentSchema.index(
  { invoice: 1 },
  { unique: true, partialFilterExpression: { orderOpen: { $eq: true } } },
);

const Payment = model('Payment', paymentSchema);
Payment.STATUS = PAYMENT_STATUS;
module.exports = Payment;
