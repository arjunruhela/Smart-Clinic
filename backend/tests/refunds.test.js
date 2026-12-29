const {
  test, before: beforeAll, after: afterAll, beforeEach, afterEach,
} = require('node:test');
const { expect } = require('expect');
const crypto = require('crypto');
const h = require('./helpers');
const env = require('../src/config/env');
const razorpay = require('../src/services/razorpayService');
const Payment = require('../src/models/Payment');
const Invoice = require('../src/models/Invoice');
const Refund = require('../src/models/Refund');

const ORIGINALS = {
  createOrder: razorpay.createOrder,
  fetchPayment: razorpay.fetchPayment,
  refundPayment: razorpay.refundPayment,
};
const TEST_KEYS = { keyId: 'rzp_test_refund1', keySecret: 'test_refund_secret', webhookSecret: 'whsec_refund_secret' };

let f;
let b;
let desk;
let admin;
let asha;
let bAdmin;

beforeAll(h.startDb);
afterAll(h.stopDb);

beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  b = await h.makeOrg({
    name: 'Beta Refund Clinic', city: 'Thane',
    doctors: [{ specialization: 'Dermatology', consultationFee: 900 }],
  });
  desk = h.as(f.tokens.reception);
  admin = h.as(f.tokens.admin);
  asha = h.as(f.tokens.asha);
  bAdmin = h.as(b.tokens.orgAdmin);
  Object.assign(env.razorpay, TEST_KEYS);
  razorpay.createOrder = ORIGINALS.createOrder;
  razorpay.fetchPayment = ORIGINALS.fetchPayment;
  razorpay.refundPayment = ORIGINALS.refundPayment;
});

afterEach(() => {
  env.razorpay.keyId = '';
  env.razorpay.keySecret = '';
  env.razorpay.webhookSecret = '';
  razorpay.createOrder = ORIGINALS.createOrder;
  razorpay.fetchPayment = ORIGINALS.fetchPayment;
  razorpay.refundPayment = ORIGINALS.refundPayment;
});

const checkoutSig = (orderId, paymentId, secret = TEST_KEYS.keySecret) => crypto
  .createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
const webhookSig = (raw, secret = TEST_KEYS.webhookSecret) => crypto
  .createHmac('sha256', secret).update(raw).digest('hex');

const simpleItems = (amount) => [
  { kind: 'consultation', description: 'Consultation', quantity: 1, unitPrice: amount },
];

const finalInvoice = async (amount, { patientId = f.users.asha.id, doctorId = f.doctor.id, token = f.tokens.reception } = {}) => {
  const res = await h.as(token).post('/invoices').send({
    patientId, doctorId, items: simpleItems(amount), finalize: true,
  });
  expect(res.status).toBe(201);
  return res.body.data;
};

// Creates an invoice with one captured online payment (gateway stubbed).
async function paidOnlineInvoice(amount, { orderId, paymentId, method = 'upi' } = {}) {
  const invoice = await finalInvoice(amount);
  razorpay.createOrder = async () => ({ id: orderId });
  const ordered = await asha.post('/payments/razorpay/order').send({ invoiceId: invoice._id });
  expect(ordered.status).toBe(201);
  razorpay.fetchPayment = async () => ({
    order_id: orderId, id: paymentId, status: 'captured', amount: Math.round(amount * 100), method,
  });
  const verified = await asha.post('/payments/razorpay/verify').send({
    razorpay_order_id: orderId,
    razorpay_payment_id: paymentId,
    razorpay_signature: checkoutSig(orderId, paymentId),
  });
  expect(verified.status).toBe(200);
  expect(verified.body.data.invoice).toMatchObject({ status: 'paid', amountPaid: amount, balanceDue: 0 });
  return invoice;
}

const sendWebhook = (raw, signature) => h.request(h.app)
  .post('/api/payments/razorpay/webhook')
  .set('Content-Type', 'application/json')
  .set('x-razorpay-signature', signature)
  .send(raw);

const captureEvent = (orderId, paymentId, amount, extra = {}) => JSON.stringify({
  event: 'payment.captured',
  payload: { payment: { entity: {
    id: paymentId, order_id: orderId, amount: Math.round(amount * 100), method: 'card', status: 'captured', ...extra,
  } } },
});

const refundEvent = (name, entity) => JSON.stringify({
  event: name,
  payload: { refund: { entity } },
});

test('SC-002: gateway refund calls Razorpay once, settles the invoice and blocks resurrection', async () => {
  const invoice = await paidOnlineInvoice(1000, { orderId: 'order_RF1', paymentId: 'pay_RF1' });
  const calls = [];
  razorpay.refundPayment = async (paymentId, options) => {
    calls.push({ paymentId, options });
    return { id: 'rfnd_RF1', status: 'processed', amount: options.amountPaise };
  };

  // Only organization/platform admins may refund; receptionists and doctors are refused.
  expect((await desk.post(`/invoices/${invoice._id}/refund`).send({ reason: 'No' })).status).toBe(403);
  expect((await h.as(f.tokens.doc).post(`/invoices/${invoice._id}/refund`).send({ reason: 'No' })).status).toBe(403);
  expect((await asha.post(`/invoices/${invoice._id}/refund`).send({ reason: 'No' })).status).toBe(403);
  // Another organization cannot refund it.
  expect((await bAdmin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'No' })).status).toBe(404);

  const refunded = await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Patient cancelled' });
  expect(refunded.status).toBe(200);
  expect(refunded.body.data).toMatchObject({
    status: 'refunded', amountPaid: 0, balanceDue: 0, refundReason: 'Patient cancelled',
  });
  expect(refunded.body.data.refundPendingAt).toBeFalsy();
  expect(refunded.body.data.payments).toHaveLength(1);
  expect(refunded.body.data.payments[0]).toMatchObject({
    status: 'refunded', refundReason: 'Patient cancelled', razorpayPaymentId: 'pay_RF1',
  });
  expect(refunded.body.data.payments[0].refundedAt).toBeTruthy();
  expect(refunded.body.data.refunds).toHaveLength(1);
  const refund = refunded.body.data.refunds[0];
  expect(refund).toMatchObject({
    mode: 'gateway', status: 'processed', gatewayRefundId: 'rfnd_RF1', amount: 1000, reason: 'Patient cancelled',
  });
  expect(refund.gatewayRequestedAt).toBeTruthy();
  expect(refund.processedAt).toBeTruthy();
  expect(String(refund.requestedBy)).toBe(String(f.users.admin._id));
  // Razorpay was called for the exact captured amount, our refund id travels in notes.
  expect(calls).toHaveLength(1);
  expect(calls[0].paymentId).toBe('pay_RF1');
  expect(calls[0].options).toMatchObject({
    amountPaise: 100000,
    notes: { refundId: String(refund._id), invoiceId: String(invoice._id), paymentId: String(refund.payment) },
  });

  // Audit trail records the gateway request, processed refund and the invoice-level action.
  const logs = await admin.get('/admin/audit-logs?limit=100');
  const actions = logs.body.data.map((l) => l.action);
  expect(actions).toEqual(expect.arrayContaining(['refund.gateway_requested', 'refund.processed', 'invoice.refunded']));

  // A second refund is refused and never calls the gateway again.
  expect((await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Again' })).status).toBe(409);
  expect(calls).toHaveLength(1);

  // A late capture webhook for the refunded payment cannot resurrect it.
  const late = captureEvent('order_RF1', 'pay_RF1', 1000);
  const lateRes = await sendWebhook(late, webhookSig(late));
  expect(lateRes.status).toBe(200);
  expect(lateRes.body.data).toMatchObject({ duplicate: true, rejected: false });
  expect(await Payment.countDocuments({ invoice: invoice._id, status: 'success' })).toBe(0);
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({
    status: 'refunded', amountPaid: 0, balanceDue: 0,
  });

  // Cash cannot be sent to the gateway; a manual refund requires a reference.
  const cash = await finalInvoice(350);
  const paidCash = await desk.post(`/invoices/${cash._id}/payments`).send({ amount: 350, method: 'cash' });
  expect(paidCash.status).toBe(201);
  const cashGateway = await admin.post(`/invoices/${cash._id}/refund`).send({ reason: 'Cash refund' });
  expect(cashGateway.status).toBe(400);
  expect(cashGateway.body.error.message).toMatch(/manual|reference/i);
  expect((await admin.post(`/invoices/${cash._id}/refund`).send({ reason: 'Cash refund', mode: 'manual' })).status).toBe(400);
  const manual = await admin.post(`/invoices/${cash._id}/refund`).send({
    reason: 'Cash refund', mode: 'manual', reference: 'CASH-OUT-77',
  });
  expect(manual.status).toBe(200);
  expect(manual.body.data.refunds[0]).toMatchObject({ mode: 'manual', status: 'processed', reference: 'CASH-OUT-77' });
  expect(calls).toHaveLength(1); // no gateway call for cash
});

test('SC-002: pending gateway refund locks the invoice, and refund webhooks settle or release it', async () => {
  const invoice = await paidOnlineInvoice(700, { orderId: 'order_RF2', paymentId: 'pay_RF2' });
  razorpay.refundPayment = async () => ({ id: 'rfnd_RF2', status: 'pending', amount: 70000 });

  const requested = await bAdmin.post('/invoices/ffffffffffffffffffffffff/refund').send({ reason: 'X' });
  expect(requested.status).toBe(404);
  const pending = await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Duplicate payment' });
  expect(pending.status).toBe(202);
  expect(pending.body.data.refundPending).toBe(true);
  expect(pending.body.data.status).toBe('paid'); // money not returned yet
  expect(pending.body.data.refundPendingAt).toBeTruthy();
  expect(pending.body.data.payments[0].status).toBe('success');
  expect(pending.body.data.refunds).toHaveLength(1);
  const refund = pending.body.data.refunds[0];
  expect(refund).toMatchObject({ status: 'pending', mode: 'gateway', gatewayRefundId: 'rfnd_RF2', gatewayStatus: 'pending' });

  // While the refund is pending: no second refund, no new payment record, no new gateway order.
  expect((await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Again' })).status).toBe(409);
  expect((await desk.post(`/invoices/${invoice._id}/payments`).send({ amount: 100, method: 'cash' })).status).toBe(409);
  expect((await asha.post('/payments/razorpay/order').send({ invoiceId: invoice._id })).status).toBe(409);

  // A capture on the original order while refunding must not credit the invoice.
  const captureRaw = captureEvent('order_RF2', 'pay_RF2', 700);
  const captureRes = await sendWebhook(captureRaw, webhookSig(captureRaw));
  expect(captureRes.status).toBe(200);
  expect(captureRes.body.data).toMatchObject({ duplicate: true });
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 700 });

  // refund.failed releases the lock while leaving the payment intact.
  const failedRaw = refundEvent('refund.failed', {
    id: 'rfnd_RF2', status: 'failed', error_description: 'Bank declined refund', notes: { refundId: String(refund._id) },
  });
  const failedRes = await sendWebhook(failedRaw, webhookSig(failedRaw));
  expect(failedRes.status).toBe(200);
  expect(failedRes.body.data).toEqual({ received: true, event: 'refund.failed', processed: true });
  const failedRefund = await Refund.findById(refund._id).lean();
  expect(failedRefund).toMatchObject({ status: 'failed', failureReason: 'Bank declined refund' });
  expect(failedRefund.activeKey).toBeUndefined();
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 700, balanceDue: 0 });
  expect((await Invoice.findById(invoice._id).lean()).refundPendingAt).toBeUndefined();
  expect(await Payment.findOne({ razorpayOrderId: 'order_RF2' }).lean()).toMatchObject({ status: 'success' });

  // A retry can be requested; this time the gateway accepts and later reports processed via webhook.
  razorpay.refundPayment = async () => ({ id: 'rfnd_RF2B', status: 'pending', amount: 70000 });
  const retried = await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Duplicate payment' });
  expect(retried.status).toBe(202);
  const secondRefund = retried.body.data.refunds.find((r) => r.status === 'pending');
  expect(secondRefund).toMatchObject({ gatewayRefundId: 'rfnd_RF2B', status: 'pending' });
  expect(await Refund.countDocuments({ invoice: invoice._id })).toBe(2);

  // Duplicate / mismatched webhooks: unknown refund is acknowledged without effect.
  const unknownRaw = refundEvent('refund.processed', { id: 'rfnd_UNKNOWN', status: 'processed', notes: {} });
  const unknown = await sendWebhook(unknownRaw, webhookSig(unknownRaw) + 'x');
  expect(unknown.status).toBe(400); // invalid signature still rejected first
  const unknownSigned = await sendWebhook(unknownRaw, webhookSig(unknownRaw));
  expect(unknownSigned.status).toBe(200);
  expect(unknownSigned.body.data).toMatchObject({ processed: false });

  const processedRaw = refundEvent('refund.processed', {
    id: 'rfnd_RF2B', status: 'processed', notes: { refundId: String(secondRefund._id) },
  });
  const processed = await sendWebhook(processedRaw, webhookSig(processedRaw));
  expect(processed.status).toBe(200);
  expect(processed.body.data).toMatchObject({ event: 'refund.processed', processed: true, duplicate: false });
  const replay = await sendWebhook(processedRaw, webhookSig(processedRaw));
  expect(replay.status).toBe(200);
  expect(replay.body.data).toMatchObject({ processed: true, duplicate: true });

  const settled = await Invoice.findById(invoice._id).lean();
  expect(settled).toMatchObject({ status: 'refunded', amountPaid: 0, balanceDue: 0 });
  expect(settled.refundPendingAt).toBeUndefined();
  expect(await Payment.findOne({ razorpayOrderId: 'order_RF2' }).lean()).toMatchObject({ status: 'refunded' });
  expect((await Refund.findById(secondRefund._id).lean())).toMatchObject({ status: 'processed', gatewayRefundId: 'rfnd_RF2B' });
  expect((await Refund.findById(refund._id).lean()).status).toBe('failed');

  // Refunded invoice refuses new payments and orders.
  expect((await desk.post(`/invoices/${invoice._id}/payments`).send({ amount: 1, method: 'cash' })).status).toBe(409);
  expect((await asha.post('/payments/razorpay/order').send({ invoiceId: invoice._id })).status).toBe(409);
});

test('SC-002: unknown gateway outcomes stay pending for reconciliation; definite errors fail cleanly', async () => {
  const invoice = await paidOnlineInvoice(300, { orderId: 'order_RF3', paymentId: 'pay_RF3' });
  razorpay.refundPayment = async () => { throw Object.assign(new Error('down'), { code: 'GATEWAY_UNREACHABLE' }); };

  const unreachable = await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Unreachable test' });
  expect(unreachable.status).toBe(502);
  expect(unreachable.body.error.code).toBe('PAYMENT_GATEWAY_UNREACHABLE');
  // The refund is left pending because the gateway may have accepted it; the payment is untouched.
  const pendingRefund = await Refund.findOne({ invoice: invoice._id }).lean();
  expect(pendingRefund).toMatchObject({ status: 'pending', mode: 'gateway', reason: 'Unreachable test' });
  expect(pendingRefund.gatewayRequestedAt).toBeTruthy();
  expect(await Payment.findOne({ razorpayOrderId: 'order_RF3' }).lean()).toMatchObject({ status: 'success' });
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 300 });
  expect(await Invoice.exists({ _id: invoice._id, refundPendingAt: { $exists: true } })).toBeTruthy();
  // Retrying immediately is blocked to avoid duplicate refunds; webhook resolves it.
  expect((await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Retry' })).status).toBe(409);
  const resolvedRaw = refundEvent('refund.processed', {
    id: 'rfnd_RF3', status: 'processed', notes: { refundId: String(pendingRefund._id) },
  });
  expect((await sendWebhook(resolvedRaw, webhookSig(resolvedRaw))).status).toBe(200);
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'refunded', amountPaid: 0, balanceDue: 0 });

  // Definite gateway rejection: refund fails, invoice stays paid and unlocked.
  const other = await paidOnlineInvoice(420, { orderId: 'order_RF4', paymentId: 'pay_RF4' });
  razorpay.refundPayment = async () => { throw Object.assign(new Error('Refund window closed'), { code: 'GATEWAY_ERROR' }); };
  const rejected = await admin.post(`/invoices/${other._id}/refund`).send({ reason: 'Too late' });
  expect(rejected.status).toBe(502);
  expect(rejected.body.error.code).toBe('PAYMENT_GATEWAY_ERROR');
  const dead = await Refund.findOne({ invoice: other._id }).lean();
  expect(dead).toMatchObject({ status: 'failed', failureReason: 'Refund window closed' });
  expect(await Invoice.findById(other._id).lean()).toMatchObject({ status: 'paid', amountPaid: 420, balanceDue: 0 });
  expect((await Invoice.findById(other._id).lean()).refundPendingAt).toBeUndefined();
  expect(await Payment.findOne({ razorpayOrderId: 'order_RF4' }).lean()).toMatchObject({ status: 'success' });
});

test('SC-002: mixed cash + online invoice refunds each payment by its own mode', async () => {
  const invoice = await finalInvoice(1000);
  // Cash 400 first, then the remaining 600 online.
  expect((await desk.post(`/invoices/${invoice._id}/payments`).send({ amount: 400, method: 'cash' })).status).toBe(201);
  razorpay.createOrder = async () => ({ id: 'order_MIX1' });
  const ordered = await asha.post('/payments/razorpay/order').send({ invoiceId: invoice._id });
  expect(ordered.status).toBe(201);
  expect(ordered.body.data.amount).toBe(60000); // server computes the remaining balance
  razorpay.fetchPayment = async () => ({ order_id: 'order_MIX1', id: 'pay_MIX1', status: 'captured', amount: 60000, method: 'card' });
  const verified = await asha.post('/payments/razorpay/verify').send({
    razorpay_order_id: 'order_MIX1', razorpay_payment_id: 'pay_MIX1',
    razorpay_signature: checkoutSig('order_MIX1', 'pay_MIX1'),
  });
  expect(verified.status).toBe(200);
  expect(verified.body.data.invoice).toMatchObject({ status: 'paid', amountPaid: 1000, balanceDue: 0 });

  const calls = [];
  razorpay.refundPayment = async (paymentId, options) => {
    calls.push({ paymentId, options });
    return { id: 'rfnd_MIX1', status: 'processed', amount: options.amountPaise };
  };
  // Without a reference the manual (cash) leg is refused before anything changes.
  const noRef = await admin.post(`/invoices/${invoice._id}/refund`).send({ reason: 'Mixed refund' });
  expect(noRef.status).toBe(400);
  expect(calls).toHaveLength(0);
  expect(await Refund.countDocuments({ invoice: invoice._id })).toBe(0);
  expect((await Invoice.findById(invoice._id).lean()).refundPendingAt).toBeUndefined();

  const refunded = await admin.post(`/invoices/${invoice._id}/refund`).send({
    reason: 'Mixed refund', reference: 'CASH-OUT-9',
  });
  expect(refunded.status).toBe(200);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ paymentId: 'pay_MIX1', options: { amountPaise: 60000 } });
  expect(refunded.body.data).toMatchObject({ status: 'refunded', amountPaid: 0, balanceDue: 0 });
  expect(refunded.body.data.refunds).toHaveLength(2);
  const manual = refunded.body.data.refunds.find((r) => r.mode === 'manual');
  const gateway = refunded.body.data.refunds.find((r) => r.mode === 'gateway');
  expect(manual).toMatchObject({ amount: 400, status: 'processed', reference: 'CASH-OUT-9' });
  expect(gateway).toMatchObject({ amount: 600, status: 'processed', gatewayRefundId: 'rfnd_MIX1' });
  expect(refunded.body.data.payments.every((p) => p.status === 'refunded')).toBe(true);
  expect(refunded.body.data.refundPendingAt).toBeFalsy();
});

test('SC-003/SC-022: over-total captures and captures against refunded invoices are rejected, and verify revalidates signatures', async () => {
  // Part A: a second captured payment for a paid invoice cannot overpay it.
  const invoice = await paidOnlineInvoice(900, { orderId: 'order_OV1', paymentId: 'pay_OV1' });
  // Simulate a duplicate pending attempt that was created before the invoice was settled.
  const first = await Payment.findOne({ razorpayOrderId: 'order_OV1' });
  await Invoice.updateOne({ _id: invoice._id }, { $set: { balanceDue: 900 } }); // enough to insert a pending duplicate
  const duplicate = await Payment.create({
    invoice: invoice._id, clinic: invoice.clinic, patient: invoice.patient, amount: 900,
    method: 'razorpay', provider: 'razorpay', status: 'pending', receipt: 'rcpt_dup', orderOpen: true,
    razorpayOrderId: 'order_OV2', orderExpiresAt: new Date(Date.now() + 600000),
  });
  await Invoice.updateOne({ _id: invoice._id }, { $set: { balanceDue: 0 } });

  const overpayRaw = captureEvent('order_OV2', 'pay_OV2', 900);
  const overpay = await sendWebhook(overpayRaw, webhookSig(overpayRaw));
  expect(overpay.status).toBe(200);
  expect(overpay.body.data).toMatchObject({ processed: true, rejected: true, duplicate: false });
  expect(await Payment.findById(duplicate._id).lean()).toMatchObject({
    status: 'failed', failureReason: 'Invoice is already paid', orderOpen: false,
  });
  expect(await Payment.countDocuments({ invoice: invoice._id, status: 'success' })).toBe(1);
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 900, balanceDue: 0 });
  expect(String((await Payment.findOne({ invoice: invoice._id, status: 'success' }))._id)).toBe(String(first._id));

  // Part B: a capture that arrives after the invoice entered refund processing is rejected.
  const refundable = await paidOnlineInvoice(500, { orderId: 'order_OV3', paymentId: 'pay_OV3' });
  await Invoice.updateOne({ _id: refundable._id }, { $set: { balanceDue: 500 } });
  const stalePending = await Payment.create({
    invoice: refundable._id, clinic: refundable.clinic, patient: refundable.patient, amount: 500,
    method: 'razorpay', provider: 'razorpay', status: 'pending', receipt: 'rcpt_stale', orderOpen: true,
    razorpayOrderId: 'order_OV4', orderExpiresAt: new Date(Date.now() + 600000),
  });
  await Invoice.updateOne({ _id: refundable._id }, { $set: { balanceDue: 0 } });
  razorpay.refundPayment = async () => ({ id: 'rfnd_OV3', status: 'pending', amount: 50000 });
  const pendingRefund = await admin.post(`/invoices/${refundable._id}/refund`).send({ reason: 'Refund then capture' });
  expect(pendingRefund.status).toBe(202);
  expect(pendingRefund.body.data.status).toBe('paid');
  // Pending orders were cancelled locally by the refund; recreate a stale pending attempt as if a webhook were delayed.
  await Payment.updateOne({ _id: stalePending._id }, { $set: { status: 'pending', orderOpen: true, failureReason: undefined } });
  await Payment.updateOne({ _id: stalePending._id }, { $unset: { failureReason: 1 } });
  const lateRaw = captureEvent('order_OV4', 'pay_OV4', 500);
  const late = await sendWebhook(lateRaw, webhookSig(lateRaw));
  expect(late.status).toBe(200);
  expect(late.body.data).toMatchObject({ processed: true, rejected: true });
  expect(await Payment.findById(stalePending._id).lean()).toMatchObject({
    status: 'failed', failureReason: 'Invoice is being refunded or already refunded',
  });
  expect(await Payment.countDocuments({ invoice: refundable._id, status: 'success' })).toBe(1);
  expect((await Invoice.findById(refundable._id).lean()).amountPaid).toBe(500);

  // Part C: verify always checks the signature before replaying a settled payment; tampered replay is rejected.
  const orderId = 'order_OV1';
  const paymentId = 'pay_OV1';
  const badReplay = await asha.post('/payments/razorpay/verify').send({
    razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: 'deadbeef',
  });
  expect(badReplay.status).toBe(400);
  expect((await admin.get('/admin/audit-logs?action=payment.signature_invalid')).body.data.length).toBeGreaterThanOrEqual(1);
  // Replay with the right signature is a safe duplicate.
  const goodReplay = await asha.post('/payments/razorpay/verify').send({
    razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: checkoutSig(orderId, paymentId),
  });
  expect(goodReplay.status).toBe(200);
  expect(goodReplay.body.data).toMatchObject({ verified: true, duplicate: true });
  expect(await Payment.countDocuments({ invoice: invoice._id, status: 'success' })).toBe(1);
});
