const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const ApiError = require('../utils/apiError');
const env = require('../config/env');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { requireClinicStaff } = require('../services/accessService');
const razorpay = require('../services/razorpayService');
const billing = require('../services/billingService');

const {
  round2, toPaise, formatINR, INVOICE_POPULATE, confirmRazorpayPayment, markPaymentAuthorized,
  markPaymentFailed, markPaymentPendingForRetry, expireStaleOrders, applyRefundProcessed, markRefundFailed,
} = billing;

const PAYER_ROLES = ['patient', 'receptionist', 'org_admin', 'admin'];
const STAFF = ['admin', 'receptionist', 'org_admin'];

function gatewayError(err) {
  if (err.code === 'NOT_CONFIGURED') {
    return new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Online payments are not configured on this server');
  }
  if (err.code === 'GATEWAY_UNREACHABLE') {
    return new ApiError(502, 'PAYMENT_GATEWAY_UNREACHABLE', 'Could not reach the payment gateway. Please try again.');
  }
  return new ApiError(502, 'PAYMENT_GATEWAY_ERROR', err.message || 'Payment gateway error');
}

async function findInvoiceForPayer(req, invoiceId) {
  const invoice = await Invoice.findById(invoiceId).populate(INVOICE_POPULATE);
  if (!invoice) throw ApiError.notFound('Invoice');
  if (req.user.role === 'patient') {
    if (String(invoice.patient?._id || invoice.patient) !== String(req.user._id)) throw ApiError.notFound('Invoice');
  } else if (['receptionist', 'org_admin'].includes(req.user.role)) {
    await requireClinicStaff(req.user, invoice.clinic?._id || invoice.clinic);
  } else if (req.user.role !== 'admin') {
    throw ApiError.forbidden();
  }
  return invoice;
}

async function assertCanAccessPayment(req, payment) {
  if (req.user.role === 'patient') {
    if (String(payment.patient) !== String(req.user._id)) throw ApiError.notFound('Payment');
  } else if (['receptionist', 'org_admin'].includes(req.user.role)) {
    await requireClinicStaff(req.user, payment.clinic);
  } else if (req.user.role !== 'admin') {
    throw ApiError.forbidden();
  }
}

function orderResponse(invoice, payment, reused) {
  const org = invoice.clinic || {};
  const patient = invoice.patient || {};
  return {
    orderId: payment.razorpayOrderId,
    keyId: env.razorpay.keyId,
    // The server is the source of truth for the chargeable amount.
    amount: toPaise(payment.amount),
    currency: 'INR',
    invoiceId: String(invoice._id),
    invoiceNo: invoice.invoiceNo,
    paymentId: String(payment._id),
    reused,
    expiresAt: payment.orderExpiresAt ? new Date(payment.orderExpiresAt).toISOString() : null,
    organizationName: org.name || 'SmartClinic',
    description: `Invoice ${invoice.invoiceNo}`,
    prefill: {
      name: patient.name || '',
      email: patient.email || '',
      contact: patient.phone || '',
    },
  };
}

async function findOpenOrder(invoiceId) {
  return Payment.findOne({
    invoice: invoiceId,
    provider: 'razorpay',
    orderOpen: true,
    status: { $in: ['pending', 'authorized'] },
    razorpayOrderId: { $type: 'string' },
  }).sort({ createdAt: -1 });
}

/* ------------------------------ GET /payments/config ------------------------------ */

exports.config = async (_req, res) => {
  const enabled = razorpay.isConfigured();
  ok(res, {
    enabled,
    keyId: enabled ? env.razorpay.keyId : null,
    currency: 'INR',
    webhookConfigured: razorpay.isWebhookConfigured(),
    methods: ['upi', 'card', 'netbanking', 'wallet'],
    provider: 'razorpay',
  });
};

/* -------------------------- POST /payments/razorpay/order -------------------------- */

exports.createOrder = async (req, res) => {
  const { invoiceId, amount: requestedAmount, idempotencyKey } = req.valid.body;
  const invoice = await findInvoiceForPayer(req, invoiceId);
  if (!razorpay.isConfigured()) {
    throw new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Online payments are not configured on this server. Please pay at the facility.');
  }
  if (!invoice.finalized) throw ApiError.conflict('This invoice is still a draft. Finalize it before collecting payment.');
  if (invoice.status === 'refunded') throw ApiError.conflict('Refunded invoices cannot be paid');
  if (invoice.refundPendingAt) throw ApiError.conflict('A refund is pending for this invoice');
  if (invoice.status === 'paid' || invoice.balanceDue <= 0) throw ApiError.conflict('This invoice is already paid');

  // Online payments always settle the full outstanding balance; callers cannot choose an amount.
  const amount = round2(invoice.balanceDue);
  if (requestedAmount !== undefined && Math.abs(round2(requestedAmount) - amount) > 0.005) {
    throw ApiError.badRequest('The payment amount is calculated by the server and must equal the full balance due');
  }
  if (amount < 1) throw ApiError.badRequest('The minimum online payment is INR 1');

  await expireStaleOrders(invoice._id);
  const now = new Date();

  if (idempotencyKey) {
    // Idempotency keys are scoped to the organization + invoice, never global.
    const existing = await Payment.findOne({
      clinic: invoice.clinic._id, invoice: invoice._id, idempotencyKey,
    });
    if (existing) {
      if (round2(existing.amount) !== amount) {
        throw ApiError.conflict('This idempotency key was already used with a different amount');
      }
      if (existing.status === 'pending' && existing.orderOpen && existing.razorpayOrderId
        && existing.orderExpiresAt && existing.orderExpiresAt > now) {
        ok(res, orderResponse(invoice, existing, true));
        return;
      }
      throw ApiError.conflict('This idempotency key has already been used for a completed, failed or expired payment');
    }
  }

  // At most one open gateway order per invoice. Reuse it when no new key asks otherwise.
  const open = await findOpenOrder(invoice._id);
  if (open) {
    if (idempotencyKey) {
      if (open.idempotencyKey === idempotencyKey && open.status === 'pending' && open.amount === amount) {
        ok(res, orderResponse(invoice, open, true));
        return;
      }
      throw ApiError.conflict('Another payment order is already open for this invoice. Complete or wait for it to expire.');
    }
    if (open.status === 'pending' && round2(open.amount) === amount) {
      ok(res, orderResponse(invoice, open, true));
      return;
    }
    throw ApiError.conflict('A payment for this invoice is awaiting capture');
  }

  const receipt = `rcpt_${invoice.invoiceNo.replace(/[^A-Za-z0-9]/g, '').slice(-16)}_${Date.now().toString(36)}`.slice(0, 40);
  const expiresAt = new Date(Date.now() + env.payment.orderTtlMinutes * 60000);
  let payment;
  try {
    payment = await Payment.create({
      invoice: invoice._id,
      clinic: invoice.clinic._id,
      patient: invoice.patient._id,
      amount,
      method: 'razorpay',
      provider: 'razorpay',
      status: 'pending',
      receipt,
      orderOpen: true,
      orderExpiresAt: expiresAt,
      ...(idempotencyKey && { idempotencyKey }),
    });
  } catch (err) {
    if (err.code === 11000) {
      const existing = idempotencyKey
        ? await Payment.findOne({ clinic: invoice.clinic._id, invoice: invoice._id, idempotencyKey })
        : await findOpenOrder(invoice._id);
      if (existing && existing.status === 'pending' && existing.orderOpen && existing.razorpayOrderId
        && existing.orderExpiresAt && existing.orderExpiresAt > new Date() && round2(existing.amount) === amount) {
        ok(res, orderResponse(invoice, existing, true));
        return;
      }
      throw ApiError.conflict('A payment order is already being created for this invoice, please retry');
    }
    throw err;
  }

  let order;
  try {
    order = await razorpay.createOrder({
      amountPaise: toPaise(amount),
      receipt,
      notes: {
        invoiceId: String(invoice._id),
        invoiceNo: invoice.invoiceNo,
        clinicId: String(invoice.clinic._id),
        patientId: String(invoice.patient._id),
      },
    });
    if (!order?.id) throw Object.assign(new Error('The payment gateway did not return an order id'), { code: 'GATEWAY_ERROR' });
  } catch (err) {
    // No money moved; remove the pending attempt so the patient can retry cleanly.
    await Payment.deleteOne({ _id: payment._id }).catch(() => {});
    throw gatewayError(err);
  }

  payment.razorpayOrderId = order.id;
  payment.orderOpen = true;
  payment.orderExpiresAt = expiresAt;
  await payment.save();
  await markPaymentPendingForRetry(invoice._id);
  await audit(req, 'payment.order_created', 'Payment', payment._id, {
    patient: payment.patient,
    clinic: payment.clinic,
    metadata: { invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, amount, orderId: order.id },
  });
  ok(res, orderResponse(invoice, payment, false), 201);
};

/* ------------------------- POST /payments/razorpay/verify ------------------------- */

exports.verify = async (req, res) => {
  const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: signature } = req.valid.body;
  const payment = await Payment.findOne({ razorpayOrderId: orderId });
  if (!payment) throw ApiError.badRequest('Unknown payment order');
  await assertCanAccessPayment(req, payment);

  const invoiceWithPayments = async () => {
    const invoice = await Invoice.findById(payment.invoice).populate(INVOICE_POPULATE);
    const payments = await Payment.find({ invoice: payment.invoice }).sort({ createdAt: 1 }).lean();
    return invoice ? { ...invoice.toObject(), payments } : null;
  };

  // The signature is always verified before any replay/early return.
  if (!razorpay.verifyCheckoutSignature({ orderId, paymentId, signature })) {
    await audit(req, 'payment.signature_invalid', 'Payment', payment._id, {
      patient: payment.patient, clinic: payment.clinic, metadata: { orderId },
    });
    throw ApiError.badRequest('Payment signature verification failed');
  }

  // Replaying a successful verification is safe and returns the same result.
  if (payment.status === 'success' || payment.status === 'refunded') {
    ok(res, {
      verified: true, duplicate: true, payment, invoice: await invoiceWithPayments(),
    });
    return;
  }

  let gateway;
  try {
    gateway = await razorpay.fetchPayment(paymentId);
  } catch (err) {
    throw gatewayError(err);
  }
  if (!gateway || String(gateway.order_id) !== String(orderId)) {
    throw ApiError.badRequest('Payment does not belong to this order');
  }
  if (Number(gateway.amount) !== toPaise(payment.amount)) {
    await markPaymentFailed({ orderId, reason: 'Paid amount does not match the order amount' });
    throw ApiError.badRequest('Paid amount does not match the order amount');
  }

  // An authorized (not captured) payment is pending money: record it as authorized only.
  if (gateway.status === 'authorized') {
    await markPaymentAuthorized({
      orderId, paymentId, method: gateway.method, amountPaise: gateway.amount, source: 'checkout_verify',
    });
    const pending = await Payment.findById(payment._id);
    ok(res, {
      verified: false,
      pendingCapture: true,
      payment: pending,
      invoice: await invoiceWithPayments(),
    }, 202);
    return;
  }
  if (gateway.status !== 'captured') {
    await markPaymentFailed({ orderId, reason: `Gateway status: ${gateway.status || 'unknown'}` });
    throw ApiError.badRequest('The payment was not successful at the gateway');
  }

  const result = await confirmRazorpayPayment({
    orderId,
    paymentId,
    method: gateway.method,
    amountPaise: gateway.amount,
    source: 'checkout_verify',
  });
  if (result.mismatch) throw ApiError.badRequest('Paid amount does not match the order amount');
  if (result.ignored) throw ApiError.badRequest('Unknown payment order');
  if (result.rejected) throw ApiError.conflict('This payment could not be applied to the invoice');

  await audit(req, 'payment.verified', 'Payment', result.payment._id, {
    patient: result.payment.patient,
    clinic: result.payment.clinic,
    metadata: {
      orderId, paymentId, duplicate: Boolean(result.duplicate), method: result.payment.method, amount: result.payment.amount,
    },
  });
  ok(res, {
    verified: true, duplicate: Boolean(result.duplicate), payment: result.payment, invoice: await invoiceWithPayments(),
  });
};

/* -------------------------- POST /payments/razorpay/webhook -------------------------- */

exports.webhook = async (req, res) => {
  if (!razorpay.isWebhookConfigured()) {
    throw new ApiError(503, 'WEBHOOK_NOT_CONFIGURED', 'Razorpay webhooks are not configured on this server');
  }
  const signature = req.headers['x-razorpay-signature'];
  const rawBody = req.rawBody;
  // Signature verification always happens before any event processing (including replays).
  if (!razorpay.verifyWebhookSignature(rawBody, signature)) {
    throw new ApiError(400, 'INVALID_SIGNATURE', 'Invalid webhook signature');
  }
  const event = req.body || {};
  const eventName = String(event.event || '');

  if (eventName === 'payment.captured') {
    const entity = event.payload?.payment?.entity || {};
    if (!entity.order_id || !entity.id) {
      ok(res, { received: true, event: eventName, processed: false });
      return;
    }
    const result = await confirmRazorpayPayment({
      orderId: entity.order_id,
      paymentId: entity.id,
      method: entity.method,
      amountPaise: entity.amount,
      source: `razorpay_webhook:${eventName}`,
    });
    ok(res, {
      received: true,
      event: eventName,
      processed: !result.ignored,
      duplicate: Boolean(result.duplicate),
      mismatch: Boolean(result.mismatch),
      rejected: Boolean(result.rejected),
    });
    return;
  }

  if (eventName === 'payment.authorized') {
    const entity = event.payload?.payment?.entity || {};
    if (!entity.order_id || !entity.id) {
      ok(res, { received: true, event: eventName, processed: false });
      return;
    }
    const result = await markPaymentAuthorized({
      orderId: entity.order_id,
      paymentId: entity.id,
      method: entity.method,
      amountPaise: entity.amount,
      source: `razorpay_webhook:${eventName}`,
    });
    ok(res, {
      received: true,
      event: eventName,
      processed: !result.ignored,
      duplicate: Boolean(result.duplicate),
      mismatch: Boolean(result.mismatch),
      pendingCapture: true,
    });
    return;
  }

  if (eventName === 'payment.failed') {
    const entity = event.payload?.payment?.entity || {};
    if (entity.order_id) {
      const payment = await Payment.findOne({ razorpayOrderId: entity.order_id }).select('_id patient clinic').lean();
      const reason = entity.error_description || entity.error_reason || 'Payment failed at the gateway';
      await markPaymentFailed({ orderId: entity.order_id, reason });
      await audit(req, 'payment.webhook_failed', 'Payment', payment?._id || undefined, {
        patient: payment?.patient,
        clinic: payment?.clinic,
        metadata: { orderId: entity.order_id, reason },
      });
    }
    ok(res, { received: true, event: eventName, processed: true });
    return;
  }

  if (eventName === 'refund.processed' || eventName === 'refund.failed') {
    const entity = event.payload?.refund?.entity || {};
    const notes = entity.notes || {};
    const or = [];
    if (entity.id) or.push({ gatewayRefundId: entity.id });
    if (notes.refundId) or.push({ _id: notes.refundId });
    const refund = or.length ? await Refund.findOne({ $or: or }) : null;
    if (!refund) {
      ok(res, { received: true, event: eventName, processed: false });
      return;
    }
    if (eventName === 'refund.processed') {
      const result = await applyRefundProcessed(refund._id, {
        gatewayRefundId: entity.id,
        gatewayStatus: entity.status || 'processed',
        source: `razorpay_webhook:${eventName}`,
      });
      ok(res, {
        received: true, event: eventName, processed: true, duplicate: Boolean(result.duplicate),
      });
      return;
    }
    await markRefundFailed(
      refund._id,
      entity.error_description || entity.error_reason || 'Refund failed at the gateway',
      { gatewayStatus: entity.status || 'failed', gatewayRefundId: entity.id, source: `razorpay_webhook:${eventName}` },
    );
    ok(res, { received: true, event: eventName, processed: true });
    return;
  }

  ok(res, { received: true, event: eventName, ignored: true });
};

/* ------------------------------ GET /payments (list) ------------------------------ */

exports.list = async (req, res) => {
  const {
    invoiceId, patientId, clinicId, status, method, from, to, ...page
  } = req.valid.query;
  const base = {};
  if (req.user.role === 'patient') base.patient = req.user._id;
  else if (['receptionist', 'org_admin'].includes(req.user.role)) {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireClinicStaff(req.user, req.user.clinic);
    base.clinic = req.user.clinic;
  } else if (req.user.role === 'admin') {
    if (clinicId) base.clinic = clinicId;
    if (patientId) base.patient = patientId;
  } else {
    throw ApiError.forbidden();
  }
  const and = [];
  if (invoiceId) and.push({ invoice: invoiceId });
  if (status) and.push({ status });
  if (method) and.push({ method });
  if (from || to) {
    const createdAt = {};
    if (from) createdAt.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) createdAt.$lte = new Date(`${to}T23:59:59.999Z`);
    and.push({ createdAt });
  }
  const filter = and.length ? { $and: [base, ...and] } : base;
  const { items, meta } = await paginate(Payment, filter, page, {
    sort: { createdAt: -1 },
    populate: [
      { path: 'patient', select: 'name email phone' },
      { path: 'invoice', select: 'invoiceNo total balanceDue status' },
      { path: 'clinic', select: 'name city' },
    ],
  });
  ok(res, items, 200, meta);
};

// Shared helper for tests / other controllers.
exports._internal = { formatINR, STAFF, PAYER_ROLES };
