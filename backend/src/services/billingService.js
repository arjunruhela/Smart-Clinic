const Counter = require('../models/Counter');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const Doctor = require('../models/Doctor');
const ApiError = require('../utils/apiError');
const { emit } = require('../sockets');
const { notify } = require('./notificationService');
const { audit } = require('./auditService');
const razorpay = require('./razorpayService');
const logger = require('../utils/logger');

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;
const toPaise = (rupees) => Math.round(Number(rupees) * 100);
const formatINR = (amount) => `INR ${Number(amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function normalizeItems(items = []) {
  return items.map((item) => {
    const quantity = Number(item.quantity ?? 1);
    const unitPrice = round2(item.unitPrice);
    return {
      kind: item.kind || 'service',
      description: String(item.description || '').trim(),
      quantity,
      unitPrice,
      amount: round2(quantity * unitPrice),
    };
  });
}

/**
 * Calculates every stored amount from the line items, discount and tax:
 * subtotal = sum(items); discount applies to the subtotal; tax applies after discount.
 */
function computeTotals({
  items, discountType = 'amount', discountValue = 0, taxRate = 0,
}) {
  const normalized = normalizeItems(items);
  if (!normalized.length) throw ApiError.badRequest('An invoice needs at least one line item');
  const subtotal = round2(normalized.reduce((sum, item) => sum + item.amount, 0));
  const consultationFee = round2(normalized.filter((item) => item.kind === 'consultation').reduce((sum, item) => sum + item.amount, 0));
  const additionalCharges = round2(subtotal - consultationFee);

  const type = discountType === 'percent' ? 'percent' : 'amount';
  const value = round2(Number(discountValue) || 0);
  if (value < 0) throw ApiError.badRequest('Discount cannot be negative');
  if (type === 'percent' && value > 100) throw ApiError.badRequest('Percentage discount cannot exceed 100');
  if (type === 'amount' && value > subtotal + 0.005) throw ApiError.badRequest('Discount cannot exceed the subtotal');
  const discountAmount = round2(type === 'percent' ? (subtotal * value) / 100 : Math.min(value, subtotal));

  const rate = Number(taxRate) || 0;
  if (rate < 0 || rate > 100) throw ApiError.badRequest('Tax rate must be between 0 and 100');
  const taxable = round2(subtotal - discountAmount);
  const taxAmount = round2((taxable * rate) / 100);
  const total = round2(taxable + taxAmount);

  return {
    items: normalized, consultationFee, additionalCharges, subtotal,
    discountType: type, discountValue: value, discountAmount,
    taxRate: rate, taxAmount, total,
  };
}

async function nextInvoiceNo(date = new Date()) {
  const ymd = date.toISOString().slice(0, 10).replace(/-/g, '');
  const seq = await Counter.next(`invoice:${ymd}`);
  return `INV-${ymd}-${String(seq).padStart(5, '0')}`;
}

function defaultItemsForDoctor(doctor) {
  const fee = round2(doctor?.consultationFee ?? 0);
  return [{
    kind: 'consultation',
    description: `Consultation - ${doctor?.specialization || 'General'}`,
    quantity: 1,
    unitPrice: fee,
  }];
}

const INVOICE_POPULATE = [
  { path: 'patient', select: 'name email phone patientProfile' },
  { path: 'doctor', select: 'specialization qualifications registrationNo user', populate: { path: 'user', select: 'name' } },
  { path: 'clinic', select: 'name type address city state pincode phone email logoUrl utcOffsetMinutes timezone' },
  { path: 'appointment', select: 'date startAt endAt status type' },
];

async function createInvoiceRecord({
  appointment, doctor, actorId, items, discountType, discountValue, taxRate, notes, dueDate, finalized = false,
}) {
  const totals = computeTotals({
    items: items ?? defaultItemsForDoctor(doctor),
    discountType,
    discountValue,
    taxRate,
  });
  const appointmentId = appointment?._id ?? (typeof appointment === 'string' ? appointment : null);
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const invoiceNo = await nextInvoiceNo();
    try {
      return await Invoice.create({
        invoiceNo,
        clinic: appointment.clinic,
        patient: appointment.patient,
        doctor: appointment.doctor,
        ...(appointmentId && { appointment: appointmentId }),
        ...totals,
        status: 'pending',
        amountPaid: 0,
        balanceDue: totals.total,
        finalized,
        ...(finalized && { finalizedAt: new Date() }),
        issuedAt: new Date(),
        ...(dueDate && { dueDate }),
        ...(notes && { notes }),
        createdBy: actorId,
      });
    } catch (err) {
      // An invoice already exists for this appointment (concurrent completion requests).
      if (err.code === 11000 && appointmentId && await Invoice.exists({ appointment: appointmentId })) {
        return Invoice.findOne({ appointment: appointmentId });
      }
      // Extremely unlikely invoice-number collision: try the next sequence value.
      if (err.code === 11000 && err.keyPattern?.invoiceNo) continue;
      throw err;
    }
  }
  throw ApiError.conflict('Could not allocate an invoice number, please retry');
}

// Called when an appointment is completed. Creates a draft invoice with the doctor's
// consultation fee; staff can then add services/medicines/diagnostics before finalizing.
async function ensureInvoiceForAppointment(appointment, { actorId } = {}) {
  if (!appointment?._id) return { invoice: null, created: false };
  const existing = await Invoice.findOne({ appointment: appointment._id });
  if (existing) return { invoice: existing, created: false };
  const doctor = await Doctor.findById(appointment.doctor);
  if (!doctor) throw ApiError.notFound('Doctor');
  const invoice = await createInvoiceRecord({ appointment, doctor, actorId, items: defaultItemsForDoctor(doctor) });
  return { invoice, created: !invoice.$isNew };
}

async function safeEnsureInvoiceForAppointment(appointment, options) {
  try {
    return await ensureInvoiceForAppointment(appointment, options);
  } catch (err) {
    logger.error(`Auto invoice creation failed: ${err.message}`);
    return { invoice: null, created: false };
  }
}

/** Re-derives amountPaid / balanceDue / status from successful payments. */
async function recalcInvoice(invoiceId) {
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) return null;
  const [agg] = await Payment.aggregate([
    { $match: { invoice: invoice._id, status: 'success' } },
    { $group: { _id: null, paid: { $sum: '$amount' } } },
  ]);
  const paid = round2(agg?.paid || 0);
  const latest = await Payment.findOne({ invoice: invoice._id, status: 'success' })
    .sort({ paidAt: -1, createdAt: -1 }).select('method');
  const update = {
    amountPaid: paid,
    balanceDue: Math.max(0, round2(invoice.total - paid)),
  };
  if (latest?.method) update.method = latest.method;
  if (invoice.status !== 'refunded') {
    if (paid + 0.005 >= invoice.total) update.status = 'paid';
    else if (paid > 0) update.status = 'partially_paid';
    else if (invoice.status === 'failed') update.status = 'failed';
    else update.status = 'pending';
  }
  return Invoice.findByIdAndUpdate(invoiceId, { $set: update }, { returnDocument: 'after' });
}

function emitBillingUpdate(invoice) {
  if (!invoice) return;
  emit(
    [`user:${invoice.patient}`, `clinic:${invoice.clinic}`],
    'billing:updated',
    { invoiceId: String(invoice._id), status: invoice.status, invoiceNo: invoice.invoiceNo },
  );
}

async function notifyPaymentReceived(payment, invoice, source) {
  try {
    await notify(payment.patient, {
      type: 'billing',
      title: 'Payment received',
      message: `We received ${formatINR(payment.amount)} towards invoice ${invoice.invoiceNo}. Balance due: ${formatINR(invoice.balanceDue)}.`,
      appointment: invoice.appointment,
      dedupeKey: `payment:${payment._id}:received`,
    }, { link: '/billing' });
  } catch (err) {
    logger.warn(`Payment notification failed: ${err.message}`);
  }
  await audit(
    { user: null, ip: source || 'system' },
    'billing.payment_received',
    'Payment',
    payment._id,
    {
      patient: payment.patient,
      clinic: payment.clinic,
      metadata: {
        invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, amount: payment.amount, method: payment.method, source: source || 'system',
      },
    },
  );
}

/** Expires stale pending gateway orders so a new order can be created for the invoice. */
async function expireStaleOrders(invoiceId) {
  const now = new Date();
  await Payment.updateMany(
    {
      invoice: invoiceId, orderOpen: true, status: 'pending', orderExpiresAt: { $lte: now },
    },
    { $set: { status: 'failed', orderOpen: false, failureReason: 'Payment order expired' } },
  );
}

/**
 * Idempotently confirms an online payment after a valid checkout signature or a
 * `payment.captured` webhook. Only a captured payment is ever credited to an invoice.
 */
async function confirmRazorpayPayment({
  orderId, paymentId, method, amountPaise, source,
}) {
  let payment = orderId ? await Payment.findOne({ razorpayOrderId: orderId }) : null;
  if (!payment && paymentId) payment = await Payment.findOne({ razorpayPaymentId: paymentId });
  if (!payment) return { payment: null, invoice: null, duplicate: false, ignored: true };

  const invoiceRef = await Invoice.findById(payment.invoice);
  if (!invoiceRef) return { payment, invoice: null, duplicate: false, ignored: true };

  // Already confirmed: never credit the invoice twice.
  if (payment.status === 'success' || payment.status === 'refunded') {
    return {
      payment, invoice: await Invoice.findById(payment.invoice), duplicate: true, ignored: false,
    };
  }

  if (amountPaise != null && Number(amountPaise) !== toPaise(payment.amount)) {
    await markPaymentFailed({ orderId: payment.razorpayOrderId, reason: 'Paid amount does not match the order amount' });
    return {
      payment: await Payment.findById(payment._id),
      invoice: await Invoice.findById(payment.invoice),
      duplicate: false,
      mismatch: true,
    };
  }

  if (invoiceRef.status === 'refunded' || invoiceRef.refundPendingAt) {
    await markPaymentFailed({ orderId: payment.razorpayOrderId, reason: 'Invoice is being refunded or already refunded' });
    return {
      payment: await Payment.findById(payment._id),
      invoice: invoiceRef,
      duplicate: false,
      rejected: true,
    };
  }

  // Never let a second captured payment overpay an invoice that is already settled.
  const [paidAgg] = await Payment.aggregate([
    { $match: { invoice: invoiceRef._id, status: 'success', _id: { $ne: payment._id } } },
    { $group: { _id: null, paid: { $sum: '$amount' } } },
  ]);
  if (round2((paidAgg?.paid || 0) + payment.amount) > round2(invoiceRef.total) + 0.005) {
    await markPaymentFailed({ orderId: payment.razorpayOrderId, reason: 'Invoice is already paid' });
    return {
      payment: await Payment.findById(payment._id),
      invoice: invoiceRef,
      duplicate: false,
      rejected: true,
    };
  }

  let claimed;
  try {
    claimed = await Payment.findOneAndUpdate(
      { _id: payment._id, status: { $in: ['pending', 'authorized', 'failed'] } },
      {
        $set: {
          status: 'success',
          razorpayPaymentId: paymentId,
          method: razorpay.mapMethod(method),
          provider: 'razorpay',
          gatewayStatus: 'captured',
          paidAt: new Date(),
          orderOpen: false,
        },
        $unset: { failureReason: 1 },
      },
      { returnDocument: 'after' },
    );
  } catch (err) {
    if (err.code === 11000) {
      // The same Razorpay payment id was already recorded on another attempt: treat as duplicate.
      const existing = await Payment.findOne({ razorpayPaymentId: paymentId });
      const invoice = existing ? await Invoice.findById(existing.invoice) : null;
      return { payment: existing, invoice, duplicate: true, ignored: false };
    }
    throw err;
  }
  if (!claimed) {
    return {
      payment: await Payment.findById(payment._id),
      invoice: await Invoice.findById(payment.invoice),
      duplicate: true,
      ignored: false,
    };
  }

  const invoice = await recalcInvoice(claimed.invoice);
  emitBillingUpdate(invoice);
  await notifyPaymentReceived(claimed, invoice, source || `razorpay:${method || 'online'}`);
  return { payment: claimed, invoice, duplicate: false, ignored: false };
}

/**
 * Records a gateway `authorized` event. An authorized payment is NOT money received and
 * never credits the invoice; it is only confirmed by a later `captured` event/verification.
 */
async function markPaymentAuthorized({
  orderId, paymentId, method, amountPaise, source,
}) {
  const payment = orderId ? await Payment.findOne({ razorpayOrderId: orderId }) : null;
  if (!payment) return { payment: null, invoice: null, ignored: true };
  if (['success', 'refunded'].includes(payment.status)) {
    return { payment, invoice: await Invoice.findById(payment.invoice), duplicate: true, ignored: false };
  }
  if (amountPaise != null && Number(amountPaise) !== toPaise(payment.amount)) {
    await markPaymentFailed({ orderId, reason: 'Authorized amount does not match the order amount' });
    return { payment: await Payment.findById(payment._id), invoice: await Invoice.findById(payment.invoice), mismatch: true };
  }
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['pending', 'authorized', 'failed'] } },
    {
      $set: {
        status: 'authorized',
        gatewayStatus: 'authorized',
        razorpayPaymentId: paymentId,
        method: razorpay.mapMethod(method),
        provider: 'razorpay',
      },
      $unset: { failureReason: 1 },
    },
    { returnDocument: 'after' },
  ).catch(async (err) => {
    if (err.code === 11000) return Payment.findById(payment._id);
    throw err;
  });
  await audit(
    { user: null, ip: source || 'system' },
    'payment.authorized_pending_capture',
    'Payment',
    payment._id,
    { patient: payment.patient, clinic: payment.clinic, metadata: { orderId, paymentId } },
  );
  return { payment: updated || payment, invoice: await Invoice.findById(payment.invoice) };
}

async function markPaymentFailed({ orderId, reason }) {
  const payment = orderId ? await Payment.findOne({ razorpayOrderId: orderId }) : null;
  if (!payment) return null;
  if (payment.status === 'success' || payment.status === 'refunded') return payment;
  const updated = await Payment.findOneAndUpdate(
    { _id: payment._id, status: { $in: ['pending', 'authorized', 'failed'] } },
    { $set: { status: 'failed', failureReason: reason || 'Payment failed', orderOpen: false } },
    { returnDocument: 'after' },
  );
  // An invoice with no money received is shown as "failed" until a payment succeeds.
  const [agg] = await Payment.aggregate([
    { $match: { invoice: payment.invoice, status: 'success' } },
    { $group: { _id: null, paid: { $sum: '$amount' } } },
  ]);
  if (!agg?.paid) {
    const invoice = await Invoice.findOneAndUpdate(
      { _id: payment.invoice, status: { $in: ['pending', 'failed'] }, refundPendingAt: { $exists: false } },
      { $set: { status: 'failed' } },
      { returnDocument: 'after' },
    );
    emitBillingUpdate(invoice);
  }
  return updated || payment;
}

/** Restores an invoice to 'pending' when a fresh online payment attempt is started. */
async function markPaymentPendingForRetry(invoiceId) {
  await Invoice.updateOne({ _id: invoiceId, status: 'failed' }, { $set: { status: 'pending' } });
}

/* --------------------------------- refunds -------------------------------- */

async function clearRefundPendingIfDone(invoiceId) {
  const pending = await Refund.exists({ invoice: invoiceId, status: 'pending' });
  if (!pending) await Invoice.updateOne({ _id: invoiceId }, { $unset: { refundPendingAt: 1 } });
}

/**
 * Applies a processed refund exactly once: marks the refund processed, the payment refunded,
 * and settles the invoice as refunded when no captured payments remain.
 */
async function applyRefundProcessed(refundId, { gatewayRefundId, gatewayStatus, source } = {}) {
  const refund = await Refund.findById(refundId);
  if (!refund) return { refund: null, duplicate: false };
  const claimed = await Refund.findOneAndUpdate(
    { _id: refund._id, status: { $in: ['pending', 'failed'] } },
    {
      $set: {
        status: 'processed',
        processedAt: new Date(),
        activeKey: String(refund.payment),
        ...(gatewayRefundId && { gatewayRefundId }),
        ...(gatewayStatus && { gatewayStatus }),
      },
      $unset: { failureReason: 1, failedAt: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!claimed) return { refund: await Refund.findById(refund._id), duplicate: true };

  const payment = await Payment.findOneAndUpdate(
    { _id: refund.payment, status: 'success' },
    { $set: { status: 'refunded', refundedAt: new Date(), refundReason: refund.reason } },
    { returnDocument: 'after' },
  ) || await Payment.findById(refund.payment);

  let invoice = await recalcInvoice(refund.invoice);
  const remainingSuccess = await Payment.exists({ invoice: refund.invoice, status: 'success' });
  if (!remainingSuccess) {
    invoice = await Invoice.findByIdAndUpdate(
      refund.invoice,
      {
        $set: {
          status: 'refunded', refundedAt: new Date(), refundReason: refund.reason, balanceDue: 0,
        },
      },
      { returnDocument: 'after' },
    );
    await audit(
      { user: null, ip: source || 'system' },
      'invoice.refunded',
      'Invoice',
      refund.invoice,
      {
        patient: refund.patient,
        clinic: refund.clinic,
        metadata: {
          invoiceNo: invoice?.invoiceNo,
          reason: refund.reason,
          refundId: String(claimed._id),
          paymentId: String(refund.payment),
          amount: refund.amount,
        },
      },
    );
  }
  await clearRefundPendingIfDone(refund.invoice);
  emitBillingUpdate(invoice);
  await audit(
    { user: null, ip: source || 'system' },
    'refund.processed',
    'Refund',
    claimed._id,
    {
      patient: refund.patient,
      clinic: refund.clinic,
      metadata: {
        invoiceId: String(refund.invoice), paymentId: String(refund.payment), amount: refund.amount, mode: refund.mode, reference: refund.reference,
      },
    },
  );
  try {
    await notify(refund.patient, {
      type: 'billing',
      title: 'Refund processed',
      message: `A refund of ${formatINR(refund.amount)} for invoice ${invoice?.invoiceNo || ''} has been processed.`,
      dedupeKey: `refund:${claimed._id}:processed`,
    }, { link: '/billing' });
  } catch (err) {
    logger.warn(`Refund notification failed: ${err.message}`);
  }
  return { refund: claimed, payment, invoice, duplicate: false };
}

async function markRefundFailed(refundId, reason, { gatewayStatus, gatewayRefundId, source } = {}) {
  const refund = await Refund.findById(refundId);
  if (!refund) return null;
  const updated = await Refund.findOneAndUpdate(
    { _id: refund._id, status: 'pending' },
    {
      $set: {
        status: 'failed',
        failedAt: new Date(),
        failureReason: reason || 'Refund failed at the gateway',
        ...(gatewayStatus && { gatewayStatus }),
        ...(gatewayRefundId && { gatewayRefundId }),
      },
      $unset: { activeKey: 1 },
    },
    { returnDocument: 'after' },
  );
  if (!updated) return Refund.findById(refund._id);
  await clearRefundPendingIfDone(refund.invoice);
  await audit(
    { user: null, ip: source || 'system' },
    'refund.failed',
    'Refund',
    updated._id,
    {
      patient: refund.patient,
      clinic: refund.clinic,
      metadata: {
        invoiceId: String(refund.invoice), paymentId: String(refund.payment), amount: refund.amount, reason: updated.failureReason,
      },
    },
  );
  return updated;
}

module.exports = {
  round2,
  toPaise,
  formatINR,
  computeTotals,
  nextInvoiceNo,
  defaultItemsForDoctor,
  INVOICE_POPULATE,
  createInvoiceRecord,
  ensureInvoiceForAppointment,
  safeEnsureInvoiceForAppointment,
  recalcInvoice,
  emitBillingUpdate,
  confirmRazorpayPayment,
  markPaymentAuthorized,
  markPaymentFailed,
  markPaymentPendingForRetry,
  expireStaleOrders,
  notifyPaymentReceived,
  applyRefundProcessed,
  markRefundFailed,
  clearRefundPendingIfDone,
};
