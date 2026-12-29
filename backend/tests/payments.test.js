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

const ORIGINALS = { createOrder: razorpay.createOrder, fetchPayment: razorpay.fetchPayment };
const TEST_KEYS = { keyId: 'rzp_test_abc123', keySecret: 'test_secret_key', webhookSecret: 'whsec_test_secret' };

let f;
let b;
let asha;
let ravi;
let desk;
let admin;
let bDesk;

beforeAll(h.startDb);
afterAll(h.stopDb);

beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  b = await h.makeOrg({
    name: 'Beta Skin Clinic', city: 'Thane',
    doctors: [{ specialization: 'Dermatology', consultationFee: 900 }],
  });
  asha = h.as(f.tokens.asha);
  ravi = h.as(f.tokens.ravi);
  desk = h.as(f.tokens.reception);
  admin = h.as(f.tokens.admin);
  bDesk = h.as(b.tokens.orgAdmin);
  Object.assign(env.razorpay, TEST_KEYS);
  razorpay.createOrder = ORIGINALS.createOrder;
  razorpay.fetchPayment = ORIGINALS.fetchPayment;
});

afterEach(() => {
  env.razorpay.keyId = '';
  env.razorpay.keySecret = '';
  env.razorpay.webhookSecret = '';
  razorpay.createOrder = ORIGINALS.createOrder;
  razorpay.fetchPayment = ORIGINALS.fetchPayment;
});

const checkoutSig = (orderId, paymentId, secret = TEST_KEYS.keySecret) => crypto
  .createHmac('sha256', secret).update(`${orderId}|${paymentId}`).digest('hex');
const webhookSig = (raw, secret = TEST_KEYS.webhookSecret) => crypto
  .createHmac('sha256', secret).update(raw).digest('hex');

const finalInvoice = async (items, { token = f.tokens.reception, patientId = f.users.asha.id, doctorId = f.doctor.id } = {}) => {
  const res = await h.as(token).post('/invoices').send({
    patientId, doctorId, items, finalize: true,
  });
  expect(res.status).toBe(201);
  return res.body.data;
};
const simpleItems = (amount, description = 'Consultation') => [
  { kind: 'consultation', description, quantity: 1, unitPrice: amount },
];

const order = (token, body) => h.as(token).post('/payments/razorpay/order').send(body);
const verify = (token, body) => h.as(token).post('/payments/razorpay/verify').send(body);
const sendWebhook = (raw, signature) => {
  let req = h.request(h.app).post('/api/payments/razorpay/webhook').set('Content-Type', 'application/json');
  if (signature !== undefined) req = req.set('x-razorpay-signature', signature);
  return req.send(raw);
};

test('payment config exposes only the public key, and orders are created idempotently after access checks', async () => {
  // Disabled without keys.
  env.razorpay.keyId = '';
  env.razorpay.keySecret = '';
  const off = await asha.get('/payments/config');
  expect(off.status).toBe(200);
  expect(off.body.data).toEqual({
    enabled: false, keyId: null, currency: 'INR', webhookConfigured: true, methods: ['upi', 'card', 'netbanking', 'wallet'], provider: 'razorpay',
  });
  env.razorpay.webhookSecret = '';
  expect((await asha.get('/payments/config')).body.data.webhookConfigured).toBe(false);
  Object.assign(env.razorpay, TEST_KEYS);

  const on = await asha.get('/payments/config');
  expect(on.body.data).toMatchObject({ enabled: true, keyId: TEST_KEYS.keyId, currency: 'INR', webhookConfigured: true });
  expect(JSON.stringify(on.body)).not.toContain(TEST_KEYS.keySecret);
  expect(JSON.stringify(on.body)).not.toContain('keySecret');
  expect((await h.request(h.app).get('/api/payments/config')).status).toBe(401);

  // Draft invoice cannot be paid online.
  const draft = await desk.post('/invoices').send({
    patientId: f.users.asha.id, doctorId: f.doctor.id, items: simpleItems(1000),
  });
  expect(draft.status).toBe(201);
  const draftId = draft.body.data._id;
  expect((await order(f.tokens.asha, { invoiceId: draftId })).status).toBe(409);
  expect((await desk.post(`/invoices/${draftId}/finalize`)).status).toBe(200);
  const invoice = (await desk.get(`/invoices/${draftId}`)).body.data;
  expect(invoice.finalized).toBe(true);

  // Access checks.
  expect((await order(f.tokens.ravi, { invoiceId: draftId })).status).toBe(404);
  expect((await order(b.tokens.reception, { invoiceId: draftId })).status).toBe(403);
  expect((await order(f.tokens.doc, { invoiceId: draftId })).status).toBe(403);
  expect((await order(f.tokens.asha, { invoiceId: 'ffffffffffffffffffffffff' })).status).toBe(404);
  expect((await order(f.tokens.asha, { invoiceId: draftId, extra: 1 })).status).toBe(400);
  expect((await order(f.tokens.asha, {})).status).toBe(400);
  expect((await order(f.tokens.asha, { invoiceId: 'not-an-id' })).status).toBe(400);
  expect((await h.request(h.app).post('/api/payments/razorpay/order').send({ invoiceId: draftId })).status).toBe(401);

  // Not configured -> 503 with a clear code.
  env.razorpay.keyId = '';
  env.razorpay.keySecret = '';
  const notConfigured = await order(f.tokens.asha, { invoiceId: draftId });
  expect(notConfigured.status).toBe(503);
  expect(notConfigured.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
  Object.assign(env.razorpay, TEST_KEYS);

  // Successful order creation (gateway stubbed).
  const calls = [];
  razorpay.createOrder = async (input) => {
    calls.push(input);
    const id = `order_TEST_${calls.length}`;
    return { id, amount: input.amountPaise, currency: 'INR' };
  };
  const first = await order(f.tokens.asha, { invoiceId: draftId });
  expect(first.status).toBe(201);
  const o = first.body.data;
  expect(o).toMatchObject({
    orderId: 'order_TEST_1', keyId: TEST_KEYS.keyId, amount: 100000, currency: 'INR', invoiceId: draftId,
    invoiceNo: invoice.invoiceNo, reused: false, organizationName: 'Test Clinic', description: `Invoice ${invoice.invoiceNo}`,
  });
  expect(o.paymentId).toMatch(/^[a-f\d]{24}$/);
  expect(o.prefill).toEqual({ name: 'asha', email: 'asha@test.dev', contact: '' });
  expect(JSON.stringify(first.body)).not.toContain(TEST_KEYS.keySecret);
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ amountPaise: 100000, notes: {
    invoiceId: draftId, invoiceNo: invoice.invoiceNo, clinicId: String(f.clinic._id), patientId: String(f.users.asha._id),
  } });
  expect(calls[0].receipt).toMatch(/^rcpt_[A-Za-z0-9_]+$/);
  expect(calls[0].receipt.length).toBeLessThanOrEqual(40);
  const stored = await Payment.findById(o.paymentId).lean();
  expect(stored).toMatchObject({
    amount: 1000, method: 'razorpay', provider: 'razorpay', status: 'pending', razorpayOrderId: 'order_TEST_1',
    receipt: calls[0].receipt, invoice: stored.invoice, clinic: f.clinic._id, patient: f.users.asha._id,
  });
  expect((await admin.get('/admin/audit-logs?action=payment.order_created')).body.data).toHaveLength(1);

  // Retrying without a key reuses the recent open order instead of creating another.
  const again = await order(f.tokens.asha, { invoiceId: draftId });
  expect(again.status).toBe(200);
  expect(again.body.data).toMatchObject({ orderId: 'order_TEST_1', paymentId: o.paymentId, reused: true });
  expect(calls).toHaveLength(1);

  // The front desk and org admin can also start an order for their own invoice.
  const byDesk = await order(f.tokens.reception, { invoiceId: draftId });
  expect(byDesk.status).toBe(200);
  expect(byDesk.body.data).toMatchObject({ orderId: 'order_TEST_1', reused: true });

  // Client-chosen partial amounts are refused: the server always charges the full balance.
  expect((await order(f.tokens.asha, { invoiceId: draftId, amount: 250, idempotencyKey: 'key-partial-1' })).status).toBe(400);
  expect((await order(f.tokens.asha, { invoiceId: draftId, amount: 250 })).status).toBe(400);
  // Only one open order per invoice: a different key cannot open a second payable order.
  expect((await order(f.tokens.asha, { invoiceId: draftId, idempotencyKey: 'key-other-1' })).status).toBe(409);
  expect(calls).toHaveLength(1);

  // Idempotency keys are scoped to the invoice/organization, not global.
  const otherInvoice = await finalInvoice(simpleItems(400), { patientId: f.users.ravi.id });
  const raviOrder = await order(f.tokens.ravi, { invoiceId: otherInvoice._id, idempotencyKey: 'key-shared-1' });
  expect(raviOrder.status).toBe(201);
  expect(raviOrder.body.data).toMatchObject({ orderId: 'order_TEST_2', amount: 40000, reused: false });
  expect(calls[1].amountPaise).toBe(40000);
  const raviReplay = await order(f.tokens.ravi, { invoiceId: otherInvoice._id, idempotencyKey: 'key-shared-1' });
  expect(raviReplay.status).toBe(200);
  expect(raviReplay.body.data).toMatchObject({ orderId: 'order_TEST_2', paymentId: raviOrder.body.data.paymentId, reused: true });
  expect(calls).toHaveLength(2);
  // Same key with a mismatched amount is rejected by the server-side amount rule.
  expect((await order(f.tokens.ravi, { invoiceId: otherInvoice._id, amount: 300, idempotencyKey: 'key-shared-1' })).status).toBe(400);
  // A different invoice can reuse the same key without colliding.
  const siblingInvoice = await finalInvoice(simpleItems(300), { patientId: f.users.ravi.id });
  const sibling = await order(f.tokens.ravi, { invoiceId: siblingInvoice._id, idempotencyKey: 'key-shared-1' });
  expect(sibling.status).toBe(201);
  expect(sibling.body.data.orderId).toBe('order_TEST_3');
  // Another user cannot use the key against an invoice they do not own.
  expect((await order(f.tokens.asha, { invoiceId: otherInvoice._id, idempotencyKey: 'key-shared-1' })).status).toBe(404);

  // Pending orders do not reduce the balance and amounts are bounded by it.
  expect((await Invoice.findById(draftId).lean()).balanceDue).toBe(1000);
  expect((await order(f.tokens.asha, { invoiceId: draftId, amount: 5000 })).status).toBe(400);
  expect((await order(f.tokens.asha, { invoiceId: draftId, amount: 0.5 })).status).toBe(400);
  expect((await order(f.tokens.asha, { invoiceId: draftId, amount: -100 })).status).toBe(400);

  // Once the open order expires, a fresh order can be created for the invoice.
  await Payment.updateMany(
    { invoice: otherInvoice._id, status: 'pending' },
    { $set: { orderExpiresAt: new Date(Date.now() - 1000) } },
  );
  const afterExpiry = await order(f.tokens.ravi, { invoiceId: otherInvoice._id, idempotencyKey: 'key-after-expiry' });
  expect(afterExpiry.status).toBe(201);
  expect(afterExpiry.body.data).toMatchObject({ orderId: 'order_TEST_4', amount: 40000, reused: false });
  expect(await Payment.findById(raviOrder.body.data.paymentId).lean()).toMatchObject({ status: 'failed', orderOpen: false });

  // Gateway failures are mapped to clear status codes, and no stray pending payment is left behind.
  const gatewayInvoice = await finalInvoice(simpleItems(400), { patientId: f.users.ravi.id });
  razorpay.createOrder = async () => { throw Object.assign(new Error('down'), { code: 'GATEWAY_UNREACHABLE' }); };
  const unreachable = await order(f.tokens.ravi, { invoiceId: gatewayInvoice._id, idempotencyKey: 'key-fail-1' });
  expect(unreachable.status).toBe(502);
  expect(unreachable.body.error.code).toBe('PAYMENT_GATEWAY_UNREACHABLE');
  expect(await Payment.exists({ idempotencyKey: 'key-fail-1' })).toBeFalsy();
  razorpay.createOrder = async () => { throw Object.assign(new Error('Bad credentials'), { code: 'GATEWAY_ERROR' }); };
  const gatewayError = await order(f.tokens.ravi, { invoiceId: gatewayInvoice._id });
  expect(gatewayError.status).toBe(502);
  expect(gatewayError.body.error.code).toBe('PAYMENT_GATEWAY_ERROR');
  razorpay.createOrder = async () => { throw Object.assign(new Error('Razorpay is not configured'), { code: 'NOT_CONFIGURED' }); };
  const mapped = await order(f.tokens.ravi, { invoiceId: gatewayInvoice._id });
  expect(mapped.status).toBe(503);
  expect(mapped.body.error.code).toBe('PAYMENTS_NOT_CONFIGURED');
  expect(await Payment.countDocuments({ invoice: gatewayInvoice._id })).toBe(0);
});

test('checkout verification checks signature, gateway status and amount, credits the invoice once and audits failures', async () => {
  const invoice = await finalInvoice(simpleItems(1000));
  const gatewayCalls = [];
  razorpay.createOrder = async () => ({ id: 'order_V1' });
  let fetchResult = null;
  let failFetch = null;
  razorpay.fetchPayment = async (paymentId) => {
    gatewayCalls.push(paymentId);
    if (failFetch) throw failFetch;
    return fetchResult;
  };

  // Order 1: bad signature, unknown order, wrong order, gateway errors, failed payment.
  const ordered = await order(f.tokens.asha, { invoiceId: invoice._id });
  expect(ordered.status).toBe(201);
  const { paymentId } = ordered.body.data;

  const badSig = await verify(f.tokens.asha, {
    razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: 'deadbeef',
  });
  expect(badSig.status).toBe(400);
  expect(gatewayCalls).toHaveLength(0);
  expect((await admin.get('/admin/audit-logs?action=payment.signature_invalid')).body.data).toHaveLength(1);

  const unknownOrder = await verify(f.tokens.asha, {
    razorpay_order_id: 'order_missing', razorpay_payment_id: 'pay_V1', razorpay_signature: checkoutSig('order_missing', 'pay_V1'),
  });
  expect(unknownOrder.status).toBe(400);
  expect((await admin.get('/admin/audit-logs?action=payment.signature_invalid')).body.data).toHaveLength(1);

  // Other users cannot verify someone else's payment.
  const goodSig1 = checkoutSig('order_V1', 'pay_V1');
  expect((await verify(f.tokens.ravi, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 })).status).toBe(404);
  expect((await verify(b.tokens.reception, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 })).status).toBe(403);
  expect((await verify(f.tokens.doc, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 })).status).toBe(403);
  expect((await verify(f.tokens.asha, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1, extra: 1 })).status).toBe(400);
  expect((await verify(f.tokens.asha, { razorpay_order_id: 'order_V1' })).status).toBe(400);
  expect((await h.request(h.app).post('/api/payments/razorpay/verify').send({})).status).toBe(401);

  // Wrong order at the gateway.
  fetchResult = { order_id: 'order_other', id: 'pay_V1', status: 'captured', amount: 100000, method: 'upi' };
  expect((await verify(f.tokens.asha, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 })).status).toBe(400);
  expect((await Payment.findById(paymentId).lean()).status).toBe('pending');

  // Gateway unreachable.
  failFetch = Object.assign(new Error('down'), { code: 'GATEWAY_UNREACHABLE' });
  const unreachable = await verify(f.tokens.asha, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 });
  expect(unreachable.status).toBe(502);
  expect(unreachable.body.error.code).toBe('PAYMENT_GATEWAY_UNREACHABLE');
  failFetch = null;
  expect((await Payment.findById(paymentId).lean()).status).toBe('pending');

  // Gateway says the payment failed: the attempt and the invoice are marked failed.
  fetchResult = { order_id: 'order_V1', id: 'pay_V1', status: 'failed', amount: 100000, method: 'upi' };
  expect((await verify(f.tokens.asha, { razorpay_order_id: 'order_V1', razorpay_payment_id: 'pay_V1', razorpay_signature: goodSig1 })).status).toBe(400);
  expect(await Payment.findById(paymentId).lean()).toMatchObject({ status: 'failed', failureReason: 'Gateway status: failed' });
  expect((await Invoice.findById(invoice._id).lean()).status).toBe('failed');

  // Order 2: retrying puts the invoice back to pending; amount mismatch fails again.
  razorpay.createOrder = async () => ({ id: 'order_V2' });
  const retry = await order(f.tokens.asha, { invoiceId: invoice._id });
  expect(retry.status).toBe(201);
  expect(retry.body.data.orderId).toBe('order_V2');
  expect((await Invoice.findById(invoice._id).lean()).status).toBe('pending');
  const sig2 = checkoutSig('order_V2', 'pay_V2');
  fetchResult = { order_id: 'order_V2', id: 'pay_V2', status: 'captured', amount: 99900, method: 'card' };
  const mismatch = await verify(f.tokens.asha, { razorpay_order_id: 'order_V2', razorpay_payment_id: 'pay_V2', razorpay_signature: sig2 });
  expect(mismatch.status).toBe(400);
  expect(mismatch.body.error.message).toMatch(/amount/i);
  const failed2 = await Payment.findOne({ razorpayOrderId: 'order_V2' }).lean();
  expect(failed2.status).toBe('failed');
  expect(failed2.failureReason).toMatch(/amount/i);
  expect((await Invoice.findById(invoice._id).lean()).status).toBe('failed');
  expect((await Invoice.findById(invoice._id).lean()).amountPaid).toBe(0);

  // Order 3: gateway error then success; the invoice is credited exactly once.
  razorpay.createOrder = async () => ({ id: 'order_V3' });
  const third = await order(f.tokens.asha, { invoiceId: invoice._id, idempotencyKey: 'pay-key-3' });
  expect(third.status).toBe(201);
  const sig3 = checkoutSig('order_V3', 'pay_V3');
  failFetch = Object.assign(new Error('Bad credentials'), { code: 'GATEWAY_ERROR' });
  const gwError = await verify(f.tokens.asha, { razorpay_order_id: 'order_V3', razorpay_payment_id: 'pay_V3', razorpay_signature: sig3 });
  expect(gwError.status).toBe(502);
  expect(gwError.body.error.code).toBe('PAYMENT_GATEWAY_ERROR');
  failFetch = null;
  fetchResult = { order_id: 'order_V3', id: 'pay_V3', status: 'captured', amount: 100000, method: 'upi' };
  const okVerify = await verify(f.tokens.asha, { razorpay_order_id: 'order_V3', razorpay_payment_id: 'pay_V3', razorpay_signature: sig3 });
  expect(okVerify.status).toBe(200);
  expect(okVerify.body.data.verified).toBe(true);
  expect(okVerify.body.data.duplicate).toBe(false);
  expect(okVerify.body.data.payment).toMatchObject({
    status: 'success', method: 'upi', provider: 'razorpay', razorpayPaymentId: 'pay_V3', amount: 1000,
  });
  expect(okVerify.body.data.payment.paidAt).toBeTruthy();
  expect(okVerify.body.data.payment.failureReason).toBeUndefined();
  expect(okVerify.body.data.invoice).toMatchObject({
    status: 'paid', amountPaid: 1000, balanceDue: 0, method: 'upi', finalized: true,
  });
  expect(okVerify.body.data.invoice.payments).toHaveLength(3);
  expect(okVerify.body.data.invoice.payments.map((p) => p.status).sort()).toEqual(['failed', 'failed', 'success']);

  const paidLogs = await admin.get('/admin/audit-logs?action=payment.verified');
  expect(paidLogs.body.data).toHaveLength(1);
  expect(paidLogs.body.data[0].metadata).toMatchObject({ orderId: 'order_V3', paymentId: 'pay_V3', duplicate: false, method: 'upi', amount: 1000 });
  const notes = await asha.get('/notifications?type=billing');
  expect(notes.body.data.filter((n) => n.title === 'Payment received')).toHaveLength(1);
  expect(notes.body.data[0].message).toContain('INR 1,000.00');
  expect(notes.body.data[0].message).toContain(invoice.invoiceNo);

  // Replaying verification returns the same result without calling the gateway or double-crediting.
  const callsBefore = gatewayCalls.length;
  razorpay.fetchPayment = async () => { throw new Error('fetchPayment must not be called for a completed payment'); };
  const replay = await verify(f.tokens.asha, { razorpay_order_id: 'order_V3', razorpay_payment_id: 'pay_V3', razorpay_signature: sig3 });
  expect(replay.status).toBe(200);
  expect(replay.body.data.duplicate).toBe(true);
  expect(replay.body.data.invoice.amountPaid).toBe(1000);
  expect(gatewayCalls.length).toBe(callsBefore);
  expect(await Payment.countDocuments({ invoice: invoice._id, status: 'success' })).toBe(1);
  expect(await Payment.countDocuments({ razorpayPaymentId: 'pay_V3' })).toBe(1);
  expect((await Invoice.findById(invoice._id).lean()).amountPaid).toBe(1000);

  // Order on a fresh invoice: 'authorized' is only an authorization hold, never a settled payment.
  razorpay.fetchPayment = async () => ({ order_id: 'order_V4', id: 'pay_V4', status: 'authorized', amount: 60000, method: 'netbanking' });
  razorpay.createOrder = async () => ({ id: 'order_V4' });
  const secondInvoice = await finalInvoice(simpleItems(600));
  const fourth = await order(f.tokens.asha, { invoiceId: secondInvoice._id });
  expect(fourth.status).toBe(201);
  const byDesk = await verify(f.tokens.reception, {
    razorpay_order_id: 'order_V4', razorpay_payment_id: 'pay_V4', razorpay_signature: checkoutSig('order_V4', 'pay_V4'),
  });
  expect(byDesk.status).toBe(202);
  expect(byDesk.body.data).toMatchObject({ verified: false, pendingCapture: true });
  expect(byDesk.body.data.payment).toMatchObject({ status: 'authorized', method: 'netbanking', amount: 600, razorpayPaymentId: 'pay_V4' });
  expect(byDesk.body.data.invoice).toMatchObject({ status: 'pending', amountPaid: 0, balanceDue: 600 });
  // No second order may be opened while a payment awaits capture.
  expect((await order(f.tokens.asha, { invoiceId: secondInvoice._id })).status).toBe(409);

  // Capture settles it; the front desk can verify on the patient's behalf.
  razorpay.fetchPayment = async () => ({ order_id: 'order_V4', id: 'pay_V4', status: 'captured', amount: 60000, method: 'netbanking' });
  const capturedByDesk = await verify(f.tokens.reception, {
    razorpay_order_id: 'order_V4', razorpay_payment_id: 'pay_V4', razorpay_signature: checkoutSig('order_V4', 'pay_V4'),
  });
  expect(capturedByDesk.status).toBe(200);
  expect(capturedByDesk.body.data).toMatchObject({ verified: true, duplicate: false });
  expect(capturedByDesk.body.data.payment).toMatchObject({ status: 'success', method: 'netbanking', amount: 600 });
  expect(capturedByDesk.body.data.invoice).toMatchObject({ status: 'paid', amountPaid: 600, balanceDue: 0, method: 'netbanking' });

  // A paid invoice can no longer start a new order.
  expect((await order(f.tokens.asha, { invoiceId: secondInvoice._id })).status).toBe(409);
});

test('Razorpay webhooks are signature-verified on the raw body and are idempotent', async () => {
  const event = (name, entity) => JSON.stringify({ entity: 'event', event: name, payload: { payment: { entity } } });

  const invoice = await finalInvoice(simpleItems(1000));
  razorpay.createOrder = async () => ({ id: 'order_W1' });
  const firstOrder = await order(f.tokens.asha, { invoiceId: invoice._id });
  expect(firstOrder.status).toBe(201);

  // Webhook secret missing.
  env.razorpay.webhookSecret = '';
  const rawCapture = event('payment.captured', {
    id: 'pay_W1', order_id: 'order_W1', amount: 100000, method: 'card', status: 'captured',
  });
  const notConfigured = await sendWebhook(rawCapture, 'whatever');
  expect(notConfigured.status).toBe(503);
  expect(notConfigured.body.error.code).toBe('WEBHOOK_NOT_CONFIGURED');
  env.razorpay.webhookSecret = TEST_KEYS.webhookSecret;

  // Missing or invalid signature.
  expect((await sendWebhook(rawCapture)).status).toBe(400);
  const bad = await sendWebhook(rawCapture, webhookSig(rawCapture, 'wrong_secret'));
  expect(bad.status).toBe(400);
  expect(bad.body.error.code).toBe('INVALID_SIGNATURE');
  expect((await Payment.findOne({ razorpayOrderId: 'order_W1' }).lean()).status).toBe('pending');

  // A signature for a different payload does not verify.
  const tampered = rawCapture.replace('100000', '100001');
  expect((await sendWebhook(tampered, webhookSig(rawCapture))).status).toBe(400);

  // Valid capture.
  const captured = await sendWebhook(rawCapture, webhookSig(rawCapture));
  expect(captured.status).toBe(200);
  expect(captured.body.data).toEqual({
    received: true, event: 'payment.captured', processed: true, duplicate: false, mismatch: false, rejected: false,
  });
  const paid = await Payment.findOne({ razorpayOrderId: 'order_W1' }).lean();
  expect(paid).toMatchObject({
    status: 'success', method: 'card', provider: 'razorpay', razorpayPaymentId: 'pay_W1', amount: 1000, paidAt: paid.paidAt,
  });
  expect(paid.paidAt).toBeTruthy();
  expect(await Invoice.findById(invoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 1000, balanceDue: 0, method: 'card' });

  // Replaying the same event is a no-op.
  const replayed = await sendWebhook(rawCapture, webhookSig(rawCapture));
  expect(replayed.status).toBe(200);
  expect(replayed.body.data).toEqual({
    received: true, event: 'payment.captured', processed: true, duplicate: true, mismatch: false, rejected: false,
  });
  expect(await Payment.countDocuments({ invoice: invoice._id, status: 'success' })).toBe(1);
  expect((await Invoice.findById(invoice._id).lean()).amountPaid).toBe(1000);
  const ashaNotes = await asha.get('/notifications?type=billing');
  expect(ashaNotes.body.data.filter((n) => n.title === 'Payment received')).toHaveLength(1);

  // payment.failed marks the attempt and the invoice failed; a later capture recovers it.
  const secondInvoice = await finalInvoice(simpleItems(500));
  razorpay.createOrder = async () => ({ id: 'order_W2' });
  expect((await order(f.tokens.asha, { invoiceId: secondInvoice._id })).status).toBe(201);
  const rawFailed = event('payment.failed', {
    id: 'pay_W2', order_id: 'order_W2', amount: 50000, method: 'upi', error_description: 'Insufficient funds',
  });
  const failed = await sendWebhook(rawFailed, webhookSig(rawFailed));
  expect(failed.status).toBe(200);
  expect(failed.body.data).toEqual({ received: true, event: 'payment.failed', processed: true });
  expect(await Payment.findOne({ razorpayOrderId: 'order_W2' }).lean()).toMatchObject({
    status: 'failed', failureReason: 'Insufficient funds',
  });
  expect((await Invoice.findById(secondInvoice._id).lean()).status).toBe('failed');
  expect((await admin.get('/admin/audit-logs?action=payment.webhook_failed')).body.data).toHaveLength(1);

  const rawRecover = event('payment.captured', {
    id: 'pay_W2', order_id: 'order_W2', amount: 50000, method: 'upi', status: 'captured',
  });
  const recovered = await sendWebhook(rawRecover, webhookSig(rawRecover));
  expect(recovered.status).toBe(200);
  expect(recovered.body.data).toMatchObject({ processed: true, duplicate: false, mismatch: false });
  expect(await Payment.findOne({ razorpayOrderId: 'order_W2' }).lean()).toMatchObject({ status: 'success', method: 'upi' });
  expect(await Invoice.findById(secondInvoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 500, balanceDue: 0 });

  // amount mismatch in a webhook fails the attempt safely.
  const thirdInvoice = await finalInvoice(simpleItems(700));
  razorpay.createOrder = async () => ({ id: 'order_W3' });
  expect((await order(f.tokens.ravi, { invoiceId: thirdInvoice._id, amount: 700 })).status).toBe(404); // not ravi's invoice
  expect((await order(f.tokens.asha, { invoiceId: thirdInvoice._id })).status).toBe(201);
  const rawMismatch = event('payment.captured', { id: 'pay_W3', order_id: 'order_W3', amount: 60000, method: 'card' });
  const mismatch = await sendWebhook(rawMismatch, webhookSig(rawMismatch));
  expect(mismatch.status).toBe(200);
  expect(mismatch.body.data).toMatchObject({ processed: true, mismatch: true });
  expect(await Payment.findOne({ razorpayOrderId: 'order_W3' }).lean()).toMatchObject({ status: 'failed' });
  expect(await Invoice.findById(thirdInvoice._id).lean()).toMatchObject({ status: 'failed', amountPaid: 0 });

  // Unrecognised and malformed events are acknowledged without side effects.
  const unknownEvent = JSON.stringify({ event: 'refund.created', payload: {} });
  const unknown = await sendWebhook(unknownEvent, webhookSig(unknownEvent));
  expect(unknown.status).toBe(200);
  expect(unknown.body.data).toMatchObject({ received: true, ignored: true });
  const noEntity = event('payment.captured', {});
  const skipped = await sendWebhook(noEntity, webhookSig(noEntity));
  expect(skipped.status).toBe(200);
  expect(skipped.body.data).toMatchObject({ processed: false });
  const unknownOrder = event('payment.captured', { id: 'pay_ZZ', order_id: 'order_UNKNOWN', amount: 100, method: 'upi' });
  const unknownOrderRes = await sendWebhook(unknownOrder, webhookSig(unknownOrder));
  expect(unknownOrderRes.status).toBe(200);
  expect(unknownOrderRes.body.data).toMatchObject({ processed: false });

  // payment.authorized only records the hold; capture (not authorization) settles the invoice.
  const authInvoice = await finalInvoice(simpleItems(800));
  razorpay.createOrder = async () => ({ id: 'order_WA' });
  expect((await order(f.tokens.asha, { invoiceId: authInvoice._id })).status).toBe(201);
  const rawAuth = event('payment.authorized', { id: 'pay_WA', order_id: 'order_WA', amount: 80000, method: 'card', status: 'authorized' });
  const authorized = await sendWebhook(rawAuth, webhookSig(rawAuth));
  expect(authorized.status).toBe(200);
  expect(authorized.body.data).toMatchObject({
    received: true, event: 'payment.authorized', processed: true, pendingCapture: true,
  });
  expect(await Payment.findOne({ razorpayOrderId: 'order_WA' }).lean()).toMatchObject({
    status: 'authorized', gatewayStatus: 'authorized',
  });
  expect(await Invoice.findById(authInvoice._id).lean()).toMatchObject({ status: 'pending', amountPaid: 0, balanceDue: 800 });
  const rawAuthCapture = event('payment.captured', { id: 'pay_WA', order_id: 'order_WA', amount: 80000, method: 'card', status: 'captured' });
  const authCaptured = await sendWebhook(rawAuthCapture, webhookSig(rawAuthCapture));
  expect(authCaptured.status).toBe(200);
  expect(authCaptured.body.data).toMatchObject({ processed: true, duplicate: false, rejected: false });
  expect(await Invoice.findById(authInvoice._id).lean()).toMatchObject({ status: 'paid', amountPaid: 800, balanceDue: 0 });

  // The webhook handler requires no bearer token.
  expect((await h.request(h.app).get('/api/payments')).status).toBe(401);
});

test('payment history is role-scoped and filterable', async () => {
  // Clinic A (f): cash 200 for asha (invoice 1), online 500 for asha (invoice 2), failed + pending attempts for ravi (invoice 3).
  const inv1 = await finalInvoice(simpleItems(200));
  const cash = await desk.post(`/invoices/${inv1._id}/payments`).send({ amount: 200, method: 'cash' });
  expect(cash.status).toBe(201);

  const inv2 = await finalInvoice(simpleItems(500));
  razorpay.createOrder = async () => ({ id: 'order_L2' });
  razorpay.fetchPayment = async () => ({ order_id: 'order_L2', id: 'pay_L2', status: 'captured', amount: 50000, method: 'upi' });
  const onlineOrder = await order(f.tokens.asha, { invoiceId: inv2._id });
  expect(onlineOrder.status).toBe(201);
  const verified = await verify(f.tokens.asha, {
    razorpay_order_id: 'order_L2', razorpay_payment_id: 'pay_L2', razorpay_signature: checkoutSig('order_L2', 'pay_L2'),
  });
  expect(verified.status).toBe(200);

  const inv3 = await finalInvoice(simpleItems(800), { patientId: f.users.ravi.id });
  razorpay.createOrder = async () => ({ id: 'order_L3' });
  expect((await order(f.tokens.ravi, { invoiceId: inv3._id })).status).toBe(201);
  const rawFailed = JSON.stringify({ event: 'payment.failed', payload: { payment: { entity: { order_id: 'order_L3', error_description: 'Declined' } } } });
  expect((await sendWebhook(rawFailed, webhookSig(rawFailed))).status).toBe(200);
  // A retry for ravi stays pending (invoice 3 is still unpaid).
  razorpay.createOrder = async () => ({ id: 'order_L4' });
  expect((await order(f.tokens.ravi, { invoiceId: inv3._id })).status).toBe(201);

  // Clinic B: cash 300 for asha.
  const bInvoice = await finalInvoice(simpleItems(300), {
    token: b.tokens.orgAdmin, patientId: f.users.asha.id, doctorId: b.doctors[0].doctor._id,
  });
  const bCash = await bDesk.post(`/invoices/${bInvoice._id}/payments`).send({ amount: 300, method: 'cash' });
  expect(bCash.status).toBe(201);

  const ids = async (client, query = '') => {
    const res = await client.get(`/payments${query}`);
    expect(res.status).toBe(200);
    return res.body.data.map((p) => p._id).sort();
  };
  const all = (await admin.get('/payments')).body;
  expect(all.data).toHaveLength(5);
  expect(all.meta.total).toBe(5);
  const byMethod = new Map((await Payment.find({}).lean()).map((p) => [String(p._id), p]));
  const idOf = (predicate) => [...byMethod.values()].filter(predicate).map((p) => String(p._id)).sort();
  const ashaOnline = idOf((p) => p.status === 'success' && p.method === 'upi');
  const ashaCash = idOf((p) => p.status === 'success' && p.method === 'cash' && String(p.clinic) === String(f.clinic._id));
  const bCashId = idOf((p) => p.status === 'success' && String(p.clinic) === String(b.clinic._id));
  const raviFailed = idOf((p) => p.status === 'failed');
  const raviPending = idOf((p) => p.status === 'pending');
  expect([ashaOnline, ashaCash, bCashId, raviFailed, raviPending].every((arr) => arr.length === 1)).toBe(true);

  // Populated fields for display; no secrets or gateway internals beyond the payment identifiers.
  const first = all.data[0];
  expect(first.patient.name).toBeTruthy();
  expect(first.invoice.invoiceNo).toMatch(/^INV-/);
  expect(first.clinic.name).toBeTruthy();
  expect(first.clinic.utcOffsetMinutes).toBeUndefined();

  // Patient: own payments only.
  expect(await ids(asha)).toEqual([...ashaOnline, ...ashaCash, ...bCashId].sort());
  expect(await ids(ravi)).toEqual([...raviFailed, ...raviPending].sort());
  expect(await ids(asha, `?patientId=${f.users.ravi.id}`)).toEqual([...ashaOnline, ...ashaCash, ...bCashId].sort());
  expect(await ids(asha, `?clinicId=${b.clinic._id}`)).toEqual([...ashaOnline, ...ashaCash, ...bCashId].sort());

  // Front desk / org admin: own organization only, regardless of clinicId.
  expect(await ids(desk)).toEqual([...ashaOnline, ...ashaCash, ...raviFailed, ...raviPending].sort());
  expect(await ids(desk, `?clinicId=${b.clinic._id}`)).toEqual([...ashaOnline, ...ashaCash, ...raviFailed, ...raviPending].sort());
  expect(await ids(bDesk)).toEqual(bCashId);
  expect(await ids(bDesk, `?clinicId=${f.clinic._id}`)).toEqual(bCashId);

  // Platform admin: everything with filters.
  expect(await ids(admin, `?clinicId=${b.clinic._id}`)).toEqual(bCashId);
  expect(await ids(admin, `?patientId=${f.users.asha.id}`)).toEqual([...ashaOnline, ...ashaCash, ...bCashId].sort());
  expect(await ids(admin, '?status=success')).toEqual([...ashaOnline, ...ashaCash, ...bCashId].sort());
  expect(await ids(admin, '?status=failed')).toEqual(raviFailed);
  expect(await ids(admin, '?status=pending')).toEqual(raviPending);
  expect(await ids(admin, '?method=cash')).toEqual([...ashaCash, ...bCashId].sort());
  expect(await ids(admin, '?method=upi')).toEqual(ashaOnline);
  expect(await ids(admin, `?invoiceId=${inv1._id}`)).toEqual(ashaCash);
  expect(await ids(admin, `?invoiceId=${inv3._id}`)).toEqual([...raviFailed, ...raviPending].sort());
  const todayUtc = new Date().toISOString().slice(0, 10);
  expect(await ids(admin, `?from=${todayUtc}&to=${todayUtc}`)).toHaveLength(5);
  expect(await ids(admin, '?from=2000-01-01&to=2000-01-02')).toEqual([]);
  expect((await admin.get('/payments?limit=2&page=2')).body.data).toHaveLength(2);
  expect((await admin.get('/payments?limit=2&page=2')).body.meta.total).toBe(5);

  // Doctors cannot list payments; invalid filters are rejected.
  expect((await h.as(f.tokens.doc).get('/payments')).status).toBe(403);
  expect((await admin.get('/payments?status=bogus')).status).toBe(400);
  expect((await admin.get('/payments?method=bitcoin')).status).toBe(400);
  expect((await admin.get('/payments?unknown=1')).status).toBe(400);
  expect((await admin.get('/payments?from=not-a-date')).status).toBe(400);
  expect((await admin.get('/payments?invoiceId=nope')).status).toBe(400);

  // A pending organization's admin cannot read payments or create orders.
  b.clinic.approvalStatus = 'pending';
  await b.clinic.save();
  expect((await bDesk.get('/payments')).status).toBe(403);
  expect((await bDesk.get('/payments/config')).status).toBe(200);
});
