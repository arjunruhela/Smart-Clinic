const { Schema, model } = require('mongoose');

const PAYMENT_METHODS = ['cash', 'upi', 'card', 'netbanking', 'wallet', 'razorpay', 'other'];
const INVOICE_STATUS = ['pending', 'partially_paid', 'paid', 'failed', 'refunded'];

const invoiceItem = new Schema({
  kind: { type: String, enum: ['consultation', 'service', 'medicine', 'diagnostic', 'other'], default: 'service' },
  description: { type: String, required: true, trim: true, maxlength: 200 },
  quantity: { type: Number, default: 1, min: 0.01, max: 1000 },
  unitPrice: { type: Number, required: true, min: 0, max: 10000000 },
  amount: { type: Number, required: true, min: 0, max: 100000000 },
}, { _id: false });

const invoiceSchema = new Schema({
  invoiceNo: { type: String, required: true, unique: true },
  clinic: { type: Schema.Types.ObjectId, ref: 'Clinic', required: true },
  patient: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  doctor: { type: Schema.Types.ObjectId, ref: 'Doctor', required: true },
  appointment: { type: Schema.Types.ObjectId, ref: 'Appointment' },
  items: {
    type: [invoiceItem],
    validate: { validator: (value) => Array.isArray(value) && value.length > 0 && value.length <= 30, message: 'An invoice needs between 1 and 30 line items' },
  },
  consultationFee: { type: Number, default: 0, min: 0 },
  additionalCharges: { type: Number, default: 0, min: 0 },
  subtotal: { type: Number, default: 0, min: 0 },
  discountType: { type: String, enum: ['amount', 'percent'], default: 'amount' },
  discountValue: { type: Number, default: 0, min: 0 },
  discountAmount: { type: Number, default: 0, min: 0 },
  taxRate: { type: Number, default: 0, min: 0, max: 100 },
  taxAmount: { type: Number, default: 0, min: 0 },
  total: { type: Number, default: 0, min: 0 },
  currency: { type: String, default: 'INR' },
  status: { type: String, enum: INVOICE_STATUS, default: 'pending' },
  method: { type: String, enum: PAYMENT_METHODS },
  amountPaid: { type: Number, default: 0, min: 0 },
  balanceDue: { type: Number, default: 0, min: 0 },
  finalized: { type: Boolean, default: false },
  finalizedAt: Date,
  issuedAt: { type: Date, default: Date.now },
  dueDate: Date,
  refundedAt: Date,
  refundReason: String,
  // Set while a gateway refund is pending so the invoice cannot be paid again in the meantime.
  refundPendingAt: Date,
  notes: { type: String, maxlength: 1000 },
  createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
}, { timestamps: true });

invoiceSchema.index({ clinic: 1, status: 1, issuedAt: -1 });
invoiceSchema.index({ patient: 1, issuedAt: -1 });
invoiceSchema.index({ doctor: 1, issuedAt: -1 });
invoiceSchema.index({ appointment: 1 }, { unique: true, partialFilterExpression: { appointment: { $exists: true } } });
invoiceSchema.index({ issuedAt: -1 });

module.exports = model('Invoice', invoiceSchema);
module.exports.INVOICE_STATUS = INVOICE_STATUS;
module.exports.PAYMENT_METHODS = PAYMENT_METHODS;
