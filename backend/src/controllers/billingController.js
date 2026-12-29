const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const Refund = require('../models/Refund');
const Appointment = require('../models/Appointment');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const Clinic = require('../models/Clinic');
const ApiError = require('../utils/apiError');
const time = require('../utils/time');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { activeDoctor, requireApprovedOrg, requireClinicStaff, ownDoctorProfile } = require('../services/accessService');
const razorpay = require('../services/razorpayService');
const billing = require('../services/billingService');
const { buildInvoicePdf } = require('../services/pdfService');
const {
  round2, toPaise, formatINR, computeTotals, defaultItemsForDoctor, createInvoiceRecord, INVOICE_POPULATE,
  recalcInvoice, emitBillingUpdate, notifyPaymentReceived, applyRefundProcessed, markRefundFailed,
} = billing;

const STAFF = ['admin', 'receptionist', 'org_admin'];
const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);

async function scopeForUser(user) {
  if (user.role === 'patient') return { patient: user._id };
  if (user.role === 'doctor') {
    const doctor = await ownDoctorProfile(user);
    await requireApprovedOrg(user, doctor.clinic);
    return { doctor: doctor._id };
  }
  if (user.role === 'receptionist' || user.role === 'org_admin') {
    if (!user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireClinicStaff(user, user.clinic);
    return { clinic: user.clinic };
  }
  if (user.role === 'admin') return {};
  return { _id: null };
}

async function populateInvoice(invoiceOrId) {
  const id = invoiceOrId?._id || invoiceOrId;
  return Invoice.findById(id).populate(INVOICE_POPULATE);
}

async function withPayments(invoice) {
  const [payments, refunds] = await Promise.all([
    Payment.find({ invoice: invoice._id }).sort({ createdAt: 1 }).lean(),
    Refund.find({ invoice: invoice._id }).sort({ createdAt: 1 }).lean(),
  ]);
  return { ...invoice.toObject(), payments, refunds };
}

async function findInvoiceFor(req) {
  const scope = await scopeForUser(req.user);
  const invoice = await Invoice.findOne({ ...scope, _id: req.valid.params.id }).populate(INVOICE_POPULATE);
  if (!invoice) throw ApiError.notFound('Invoice');
  return invoice;
}

async function findInvoiceForStaff(req) {
  if (!STAFF.includes(req.user.role)) throw ApiError.forbidden();
  const filter = { _id: req.valid.params.id };
  if (req.user.role !== 'admin') {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    // Every organization-bound staff role needs an approved, active organization.
    await requireClinicStaff(req.user, req.user.clinic);
    filter.clinic = req.user.clinic;
  }
  const invoice = await Invoice.findOne(filter);
  if (!invoice) throw ApiError.notFound('Invoice');
  return invoice;
}

/* ---------------------------------- list ---------------------------------- */

exports.list = async (req, res) => {
  const {
    status, patientId, doctorId, clinicId, q, from, to, scope, ...page
  } = req.valid.query;
  const base = await scopeForUser(req.user);
  const and = [];
  if (req.user.role === 'admin' && clinicId) and.push({ clinic: clinicId });
  if (patientId && STAFF.includes(req.user.role)) and.push({ patient: patientId });
  if (doctorId && req.user.role !== 'doctor') and.push({ doctor: doctorId });
  if (status) and.push({ status });
  if (scope === 'pending') and.push({ status: { $in: ['pending', 'partially_paid', 'failed'] }, balanceDue: { $gt: 0 } });
  if (from || to) {
    const issuedAt = {};
    if (from) issuedAt.$gte = new Date(`${from}T00:00:00.000Z`);
    if (to) issuedAt.$lte = new Date(`${to}T23:59:59.999Z`);
    and.push({ issuedAt });
  }
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const patientIds = await User.find({ role: 'patient', name: re }).distinct('_id');
    and.push({ $or: [{ invoiceNo: re }, { patient: { $in: patientIds } }] });
  }
  const filter = and.length ? { $and: [base, ...and] } : base;
  const { items, meta } = await paginate(Invoice, filter, page, {
    sort: { issuedAt: -1, createdAt: -1 }, populate: INVOICE_POPULATE,
  });
  ok(res, items, 200, meta);
};

exports.get = async (req, res) => {
  const invoice = await findInvoiceFor(req);
  ok(res, await withPayments(invoice));
};

/* --------------------------------- create --------------------------------- */

exports.create = async (req, res) => {
  if (!STAFF.includes(req.user.role)) throw ApiError.forbidden();
  if (req.user.role !== 'admin') {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireClinicStaff(req.user, req.user.clinic);
  }
  const body = req.valid.body;
  const actorClinic = req.user.role === 'admin' ? null : (req.user.clinic ?? null);

  let appointment = null;
  let patient;
  let doctorDoc;
  let clinicDoc;

  if (body.appointmentId) {
    appointment = await Appointment.findById(body.appointmentId);
    if (!appointment) throw ApiError.notFound('Appointment');
    if (body.patientId && String(body.patientId) !== String(appointment.patient)) {
      throw ApiError.badRequest('The appointment does not belong to this patient');
    }
    if (body.doctorId && String(body.doctorId) !== String(appointment.doctor)) {
      throw ApiError.badRequest('The appointment does not belong to this doctor');
    }
    if (actorClinic && String(appointment.clinic) !== String(actorClinic)) throw ApiError.forbidden();
    if (await Invoice.exists({ appointment: appointment._id })) {
      throw ApiError.conflict('An invoice already exists for this appointment');
    }
    [patient, doctorDoc, clinicDoc] = await Promise.all([
      User.findOne({ _id: appointment.patient, role: 'patient' }),
      Doctor.findById(appointment.doctor),
      Clinic.findById(appointment.clinic),
    ]);
    if (!patient) throw ApiError.notFound('Patient');
    if (!doctorDoc) throw ApiError.notFound('Doctor');
    if (!clinicDoc) throw ApiError.notFound('Organization');
  } else {
    patient = await User.findOne({ _id: body.patientId, role: 'patient' });
    if (!patient) throw ApiError.notFound('Patient');
    ({ doctor: doctorDoc, clinic: clinicDoc } = await activeDoctor(body.doctorId));
    if (actorClinic && String(clinicDoc._id) !== String(actorClinic)) throw ApiError.forbidden();
  }

  const source = appointment || { clinic: clinicDoc._id, patient: patient._id, doctor: doctorDoc._id };
  const invoice = await createInvoiceRecord({
    appointment: source,
    doctor: doctorDoc,
    actorId: req.user._id,
    items: body.items ?? defaultItemsForDoctor(doctorDoc),
    discountType: body.discountType,
    discountValue: body.discountValue,
    taxRate: body.taxRate,
    notes: body.notes,
    dueDate: body.dueDate,
    finalized: Boolean(body.finalize),
  });

  await audit(req, 'invoice.created', 'Invoice', invoice._id, {
    patient: invoice.patient,
    clinic: invoice.clinic,
    metadata: { invoiceNo: invoice.invoiceNo, total: invoice.total, finalized: invoice.finalized },
  });
  if (invoice.finalized) {
    await notifyInvoiceReady(invoice);
  }
  ok(res, await populateInvoice(invoice), 201);
};

async function notifyInvoiceReady(invoice) {
  const { notify } = require('../services/notificationService');
  await notify(invoice.patient, {
    type: 'billing',
    title: 'Invoice ready',
    message: `Invoice ${invoice.invoiceNo} for ${formatINR(invoice.total)} is ready. You can pay online or at the facility.`,
    ...(invoice.appointment && { appointment: invoice.appointment }),
    dedupeKey: `invoice-ready:${invoice._id}`,
  }, { link: '/billing' });
}

/* --------------------------------- update --------------------------------- */

exports.update = async (req, res) => {
  const invoice = await findInvoiceForStaff(req);
  if (invoice.finalized) throw ApiError.conflict('Finalized invoices cannot be edited');
  if (await Payment.exists({ invoice: invoice._id, status: { $in: ['success', 'refunded'] } })) {
    throw ApiError.conflict('Invoices with recorded payments cannot be edited');
  }
  const body = req.valid.body;
  const items = body.items ?? invoice.items.map((item) => ({
    kind: item.kind, description: item.description, quantity: item.quantity, unitPrice: item.unitPrice,
  }));
  const totals = computeTotals({
    items,
    discountType: body.discountType ?? invoice.discountType,
    discountValue: body.discountValue ?? invoice.discountValue,
    taxRate: body.taxRate ?? invoice.taxRate,
  });
  invoice.set({
    ...totals,
    balanceDue: totals.total,
    status: invoice.status === 'refunded' ? 'refunded' : (invoice.status === 'failed' ? 'failed' : 'pending'),
  });
  if (body.notes !== undefined) invoice.notes = body.notes || undefined;
  if (body.dueDate !== undefined) invoice.dueDate = new Date(`${body.dueDate}T00:00:00.000Z`);
  await invoice.save();
  await audit(req, 'invoice.updated', 'Invoice', invoice._id, {
    patient: invoice.patient,
    clinic: invoice.clinic,
    metadata: { invoiceNo: invoice.invoiceNo, fields: Object.keys(body), total: invoice.total },
  });
  ok(res, await populateInvoice(invoice));
};

exports.finalize = async (req, res) => {
  const invoice = await findInvoiceForStaff(req);
  if (invoice.finalized) throw ApiError.conflict('This invoice is already finalized');
  invoice.finalized = true;
  invoice.finalizedAt = new Date();
  await invoice.save();
  await audit(req, 'invoice.finalized', 'Invoice', invoice._id, {
    patient: invoice.patient,
    clinic: invoice.clinic,
    metadata: { invoiceNo: invoice.invoiceNo, total: invoice.total },
  });
  await notifyInvoiceReady(invoice);
  ok(res, await populateInvoice(invoice));
};

/* ----------------------------- record payment ----------------------------- */

exports.recordPayment = async (req, res) => {
  if (!STAFF.includes(req.user.role)) throw ApiError.forbidden();
  const invoice = await findInvoiceForStaff(req);
  if (!invoice.finalized) throw ApiError.conflict('Finalize the invoice before recording a payment');
  if (invoice.status === 'refunded') throw ApiError.conflict('Refunded invoices cannot accept payments');
  if (invoice.refundPendingAt) throw ApiError.conflict('A refund is pending for this invoice');

  const { amount, method, notes, idempotencyKey } = req.valid.body;
  const amountRounded = round2(amount);
  if (idempotencyKey) {
    // Idempotency keys are scoped to the organization + invoice, not global.
    const existing = await Payment.findOne({ clinic: invoice.clinic, invoice: invoice._id, idempotencyKey });
    if (existing) {
      if (existing.status !== 'success' || round2(existing.amount) !== amountRounded) {
        throw ApiError.conflict('This idempotency key was already used for another or incomplete payment');
      }
      ok(res, { payment: existing, invoice: await populateInvoice(invoice), duplicate: true });
      return;
    }
  }
  if (invoice.balanceDue <= 0) throw ApiError.conflict('This invoice is fully paid');
  if (amountRounded > round2(invoice.balanceDue) + 0.005) throw ApiError.badRequest('Amount exceeds the balance due');

  // Atomically reserve the amount against the balance so two concurrent payments cannot overpay.
  const reserved = await Invoice.findOneAndUpdate(
    {
      _id: invoice._id, status: { $ne: 'refunded' }, refundPendingAt: { $exists: false }, balanceDue: { $gte: round2(amountRounded - 0.005) },
    },
    { $inc: { balanceDue: -amountRounded } },
    { returnDocument: 'after' },
  );
  if (!reserved) throw ApiError.conflict('Amount exceeds the balance due');

  let payment;
  try {
    payment = await Payment.create({
      invoice: invoice._id,
      clinic: invoice.clinic,
      patient: invoice.patient,
      amount: amountRounded,
      method,
      status: 'success',
      provider: method === 'cash' ? 'cash' : 'manual',
      collectedBy: req.user._id,
      paidAt: new Date(),
      ...(notes && { notes }),
      ...(idempotencyKey && { idempotencyKey }),
    });
  } catch (err) {
    await recalcInvoice(invoice._id);
    if (err.code === 11000 && idempotencyKey) {
      const existing = await Payment.findOne({ clinic: invoice.clinic, invoice: invoice._id, idempotencyKey });
      if (existing && existing.status === 'success' && round2(existing.amount) === amountRounded) {
        ok(res, { payment: existing, invoice: await populateInvoice(invoice), duplicate: true });
        return;
      }
      throw ApiError.conflict('This idempotency key was already used for another payment');
    }
    throw err;
  }

  const updated = await recalcInvoice(invoice._id);
  emitBillingUpdate(updated);
  await notifyPaymentReceived(payment, updated, `staff:${method}`);
  if (method === 'cash') {
    await audit(req, 'billing.cash_recorded', 'Payment', payment._id, {
      patient: payment.patient,
      clinic: payment.clinic,
      metadata: {
        invoiceId: String(invoice._id), invoiceNo: invoice.invoiceNo, amount: amountRounded,
      },
    });
  }
  ok(res, { payment, invoice: await populateInvoice(invoice) }, 201);
};

/* --------------------------------- refund --------------------------------- */

exports.refund = async (req, res) => {
  if (!['admin', 'org_admin'].includes(req.user.role)) throw ApiError.forbidden();
  const invoice = await findInvoiceForStaff(req);
  const {
    reason, mode: requestedMode, reference, idempotencyKey,
  } = req.valid.body;

  if (idempotencyKey) {
    const earlier = await Refund.findOne({ invoice: invoice._id, idempotencyKey });
    if (earlier) {
      const current = await populateInvoice(invoice._id);
      ok(res, { ...(await withPayments(current)), duplicate: true });
      return;
    }
  }
  if (invoice.status === 'refunded') throw ApiError.conflict('This invoice is already refunded');
  if (invoice.refundPendingAt || await Refund.exists({ invoice: invoice._id, status: 'pending' })) {
    throw ApiError.conflict('A refund is already pending for this invoice');
  }
  const successful = await Payment.find({ invoice: invoice._id, status: 'success' }).sort({ createdAt: 1 });
  if (!successful.length) throw ApiError.conflict('There are no payments to refund');

  const plan = successful.map((payment) => {
    const online = payment.provider === 'razorpay' && Boolean(payment.razorpayPaymentId);
    const mode = requestedMode || (online ? 'gateway' : 'manual');
    if (mode === 'gateway' && !online) {
      throw ApiError.badRequest('Cash or offline payments must be refunded manually with a reference');
    }
    if (mode === 'manual' && !reference) {
      throw ApiError.badRequest('A payment reference is required for manual refunds');
    }
    return { payment, mode };
  });
  const usesGateway = plan.some((entry) => entry.mode === 'gateway');
  if (usesGateway && !razorpay.isConfigured()) {
    throw new ApiError(503, 'PAYMENTS_NOT_CONFIGURED', 'Online payments are not configured on this server; record a manual refund with a reference instead');
  }

  // Lock the invoice against new payments while any refund is pending or processed.
  invoice.refundPendingAt = new Date();
  await invoice.save();
  // Pending online orders are cancelled locally; they can no longer be captured and credited.
  await Payment.updateMany(
    { invoice: invoice._id, status: { $in: ['pending', 'authorized'] }, orderOpen: true },
    { $set: { status: 'failed', orderOpen: false, failureReason: 'Invoice refund in progress' } },
  );

  let pendingGateway = 0;
  let gatewayFailure = null;
  for (const { payment, mode } of plan) {
    let refund;
    try {
      refund = await Refund.create({
        invoice: invoice._id,
        clinic: invoice.clinic,
        patient: invoice.patient,
        payment: payment._id,
        amount: payment.amount,
        mode,
        status: 'pending',
        activeKey: String(payment._id),
        ...(idempotencyKey && { idempotencyKey }),
        reason,
        ...(reference && { reference }),
        requestedBy: req.user._id,
        ...(mode === 'manual' && { processedBy: req.user._id }),
      });
    } catch (err) {
      if (err.code === 11000) throw ApiError.conflict('A refund for this payment is already pending or processed');
      throw err;
    }

    if (mode === 'manual') {
      await applyRefundProcessed(refund._id, { source: `manual:${req.user.role}` });
      await audit(req, 'invoice.refund_recorded', 'Invoice', invoice._id, {
        patient: invoice.patient,
        clinic: invoice.clinic,
        metadata: {
          invoiceNo: invoice.invoiceNo, paymentId: String(payment._id), refundId: String(refund._id), amount: payment.amount, mode, reference,
        },
      });
      continue;
    }

    // Gateway refund: call Razorpay for the exact captured amount, carrying our refund id in notes
    // so webhook callbacks can be matched even if the HTTP response is lost.
    refund.gatewayRequestedAt = new Date();
    await refund.save();
    let gatewayRefund;
    try {
      gatewayRefund = await razorpay.refundPayment(payment.razorpayPaymentId, {
        amountPaise: toPaise(payment.amount),
        notes: {
          refundId: String(refund._id), invoiceId: String(invoice._id), paymentId: String(payment._id),
        },
      });
    } catch (err) {
      if (err.code === 'GATEWAY_UNREACHABLE') {
        // Outcome is unknown: keep the refund pending for webhook/reconciliation rather than risk
        // issuing a duplicate refund on retry.
        pendingGateway += 1;
        gatewayFailure = err;
        continue;
      }
      // A definite gateway rejection (e.g. validation/auth error) leaves the payment unrefunded.
      await markRefundFailed(refund._id, err.message || 'Refund failed at the gateway', { source: 'gateway' });
      gatewayFailure = err;
      continue;
    }
    if (!gatewayRefund?.id) {
      await markRefundFailed(refund._id, 'The payment gateway did not return a refund id', { source: 'gateway' });
      gatewayFailure = Object.assign(new Error('The payment gateway did not return a refund id'), { code: 'GATEWAY_ERROR' });
      continue;
    }
    if (String(gatewayRefund.status || '').toLowerCase() === 'failed') {
      await markRefundFailed(refund._id, gatewayRefund.error_description || 'Refund failed at the gateway', {
        gatewayStatus: gatewayRefund.status, gatewayRefundId: gatewayRefund.id, source: 'gateway',
      });
      gatewayFailure = Object.assign(new Error('Refund failed at the payment gateway'), { code: 'GATEWAY_ERROR' });
      continue;
    }
    refund.gatewayRefundId = gatewayRefund.id;
    refund.gatewayStatus = gatewayRefund.status || 'pending';
    await refund.save();
    await audit(req, 'refund.gateway_requested', 'Refund', refund._id, {
      patient: invoice.patient,
      clinic: invoice.clinic,
      metadata: {
        invoiceId: String(invoice._id), paymentId: String(payment._id), amount: payment.amount, gatewayRefundId: gatewayRefund.id, status: gatewayRefund.status,
      },
    });
    if (['processed', 'pending'].includes(String(gatewayRefund.status || '').toLowerCase())) {
      if (String(gatewayRefund.status || '').toLowerCase() === 'processed') {
        await applyRefundProcessed(refund._id, {
          gatewayRefundId: gatewayRefund.id, gatewayStatus: gatewayRefund.status, source: 'gateway',
        });
      } else {
        pendingGateway += 1;
      }
    }
  }

  const refreshed = await Invoice.findById(invoice._id);
  const hasPending = await Refund.exists({ invoice: invoice._id, status: 'pending' });
  if (!hasPending) {
    refreshed.refundPendingAt = undefined;
    await Invoice.updateOne({ _id: invoice._id }, { $unset: { refundPendingAt: 1 } });
  }
  const finalInvoice = await populateInvoice(invoice._id);
  const payload = await withPayments(finalInvoice);

  if (gatewayFailure && plan.every((entry) => entry.mode === 'gateway')) {
    if (gatewayFailure.code === 'GATEWAY_UNREACHABLE' || pendingGateway) {
      throw new ApiError(502, 'PAYMENT_GATEWAY_UNREACHABLE', 'Could not confirm the refund with the payment gateway. It is marked pending and will be reconciled by webhook.');
    }
    throw new ApiError(502, 'PAYMENT_GATEWAY_ERROR', gatewayFailure.message || 'Refund failed at the payment gateway');
  }

  ok(res, { ...payload, ...(pendingGateway ? { refundPending: true } : {}) }, pendingGateway ? 202 : 200);
};

/* ----------------------------------- PDF ---------------------------------- */

exports.pdf = async (req, res) => {
  const invoice = await findInvoiceFor(req);
  const payments = await Payment.find({ invoice: invoice._id }).sort({ createdAt: 1 }).lean();
  const plain = { ...invoice.toObject(), payments };
  const buffer = await buildInvoicePdf(plain);
  await audit(req, 'invoice.pdf_downloaded', 'Invoice', invoice._id, { patient: invoice.patient, clinic: invoice.clinic });
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="invoice-${invoice.invoiceNo}.pdf"`,
    'Content-Length': String(buffer.length),
  });
  res.send(buffer);
};

/* --------------------------------- reports -------------------------------- */

exports.reports = async (req, res) => {
  let clinicId = null;
  if (req.user.role !== 'admin') {
    if (!req.user.clinic) throw ApiError.forbidden('No organization is linked to this account');
    await requireClinicStaff(req.user, req.user.clinic);
    clinicId = req.user.clinic;
  } else if (req.valid.query.clinicId) {
    clinicId = req.valid.query.clinicId;
  }
  const clinic = clinicId ? await Clinic.findById(clinicId).select('utcOffsetMinutes timezone name') : null;
  if (clinicId && !clinic) throw ApiError.notFound('Organization');
  const zoneRef = clinic || { utcOffsetMinutes: 330, timezone: 'Asia/Kolkata' };
  const to = req.valid.query.to || time.localDateFor(new Date(), zoneRef);
  const from = req.valid.query.from || shiftDate(to, -29);
  if (from > to) throw ApiError.badRequest('from must not be after to');
  const spanDays = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000);
  if (spanDays > 366) throw ApiError.badRequest('Report range cannot exceed 366 days');

  const start = time.zonedToUtcFor(from, 0, zoneRef);
  const end = time.zonedToUtcFor(shiftDate(to, 1), 0, zoneRef);
  const tz = time.mongoTimeZone(zoneRef);
  const clinicObjectId = clinicId ? new (require('mongoose').Types.ObjectId)(String(clinicId)) : null;
  const clinicMatch = clinicObjectId ? { clinic: clinicObjectId } : {};

  const payMatch = { ...clinicMatch, status: 'success', paidAt: { $gte: start, $lt: end } };
  const refundMatch = { ...clinicMatch, status: 'processed', processedAt: { $gte: start, $lt: end } };
  const invMatch = { ...clinicMatch, issuedAt: { $gte: start, $lt: end } };
  const outstandingMatch = {
    ...clinicMatch, status: { $in: ['pending', 'partially_paid', 'failed'] }, balanceDue: { $gt: 0 },
  };

  const [
    revenueAgg, refundAgg, byMethod, invoiceAgg, outstandingAgg, byDoctor, statusCounts,
    payDaily, invDaily, refundDaily, recentPayments,
  ] = await Promise.all([
    Payment.aggregate([{ $match: payMatch }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Refund.aggregate([{ $match: refundMatch }, { $group: { _id: null, total: { $sum: '$amount' }, count: { $sum: 1 } } }]),
    Payment.aggregate([
      { $match: payMatch },
      { $group: { _id: '$method', amount: { $sum: '$amount' }, count: { $sum: 1 } } },
      { $sort: { amount: -1 } },
    ]),
    Invoice.aggregate([
      { $match: invMatch },
      { $group: {
        _id: null,
        invoiced: { $sum: '$total' },
        collected: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 0, '$amountPaid'] } },
        outstanding: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 0, '$balanceDue'] } },
        count: { $sum: 1 },
      } },
    ]),
    Invoice.aggregate([
      { $match: outstandingMatch },
      { $group: { _id: null, amount: { $sum: '$balanceDue' }, count: { $sum: 1 } } },
    ]),
    Invoice.aggregate([
      { $match: invMatch },
      { $group: {
        _id: '$doctor',
        invoiced: { $sum: '$total' },
        collected: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 0, '$amountPaid'] } },
        outstanding: { $sum: { $cond: [{ $eq: ['$status', 'refunded'] }, 0, '$balanceDue'] } },
        invoices: { $sum: 1 },
      } },
      { $sort: { invoiced: -1 } },
      { $lookup: { from: Doctor.collection.name, localField: '_id', foreignField: '_id', as: 'doctor' } },
      { $unwind: { path: '$doctor', preserveNullAndEmptyArrays: true } },
      { $lookup: { from: User.collection.name, localField: 'doctor.user', foreignField: '_id', as: 'user' } },
      { $unwind: { path: '$user', preserveNullAndEmptyArrays: true } },
    ]),
    Invoice.aggregate([
      { $match: clinicMatch },
      { $group: { _id: '$status', count: { $sum: 1 }, amount: { $sum: '$total' } } },
    ]),
    Payment.aggregate([
      { $match: payMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$paidAt', timezone: tz } }, total: { $sum: '$amount' } } },
    ]),
    Invoice.aggregate([
      { $match: invMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$issuedAt', timezone: tz } }, total: { $sum: '$total' } } },
    ]),
    Refund.aggregate([
      { $match: refundMatch },
      { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$processedAt', timezone: tz } }, total: { $sum: '$amount' } } },
    ]),
    Payment.find({ ...clinicMatch, status: { $in: ['success', 'refunded'] } })
      .sort({ paidAt: -1, createdAt: -1 }).limit(8)
      .populate('patient', 'name').populate('invoice', 'invoiceNo total').lean(),
  ]);

  const collectedMap = new Map(payDaily.map((row) => [row._id, round2(row.total)]));
  const invoicedMap = new Map(invDaily.map((row) => [row._id, round2(row.total)]));
  const refundedMap = new Map(refundDaily.map((row) => [row._id, round2(row.total)]));
  const dailyTrend = [];
  for (let date = from; date <= to; date = shiftDate(date, 1)) {
    dailyTrend.push({
      date,
      collected: collectedMap.get(date) ?? 0,
      invoiced: invoicedMap.get(date) ?? 0,
      refunded: refundedMap.get(date) ?? 0,
    });
  }

  const counts = Object.fromEntries(Invoice.INVOICE_STATUS.map((st) => [st, 0]));
  for (const row of statusCounts) counts[row._id] = row.count;

  ok(res, {
    range: { from, to, timezone: tz },
    summary: {
      revenueCollected: round2(revenueAgg[0]?.total || 0),
      paymentsReceived: revenueAgg[0]?.count || 0,
      refundedAmount: round2(refundAgg[0]?.total || 0),
      refunds: refundAgg[0]?.count || 0,
      invoicedTotal: round2(invoiceAgg[0]?.invoiced || 0),
      invoicedInRange: invoiceAgg[0]?.count || 0,
      collectedAgainstRangeInvoices: round2(invoiceAgg[0]?.collected || 0),
      outstandingInRangeInvoices: round2(invoiceAgg[0]?.outstanding || 0),
      outstandingAmount: round2(outstandingAgg[0]?.amount || 0),
      outstandingInvoices: outstandingAgg[0]?.count || 0,
      invoiceStatusCounts: counts,
    },
    byMethod: byMethod.map((row) => ({ method: row._id, amount: round2(row.amount), count: row.count })),
    byDoctor: byDoctor.map((row) => ({
      doctorId: String(row._id),
      name: row.user?.name || 'Doctor',
      specialization: row.doctor?.specialization || '',
      invoiced: round2(row.invoiced),
      collected: round2(row.collected),
      outstanding: round2(row.outstanding),
      invoices: row.invoices,
    })),
    dailyTrend,
    recentPayments,
  });
};
