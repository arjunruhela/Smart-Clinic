const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const time = require('../src/utils/time');
const Invoice = require('../src/models/Invoice');
const Payment = require('../src/models/Payment');

let f;
let b; // second organization for isolation checks
let desk;
let asha;
let ravi;
let admin;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  b = await h.makeOrg({
    name: 'Beta Skin Clinic', city: 'Thane',
    doctors: [{ specialization: 'Dermatology', consultationFee: 900 }],
  });
  desk = h.as(f.tokens.reception);
  asha = h.as(f.tokens.asha);
  ravi = h.as(f.tokens.ravi);
  admin = h.as(f.tokens.admin);
});

const ITEMS = [
  { kind: 'consultation', description: 'Consultation', quantity: 1, unitPrice: 500 },
  { kind: 'diagnostic', description: 'Complete blood count', quantity: 1, unitPrice: 1200 },
  { kind: 'medicine', description: 'Antibiotics', quantity: 2, unitPrice: 150 },
];

const createInvoice = async (body, token = f.tokens.reception) => {
  const res = await h.as(token).post('/invoices').send(body);
  expect(res.status).toBe(201);
  return res.body.data;
};
const finalize = (id, token = f.tokens.reception) => h.as(token).post(`/invoices/${id}/finalize`);
const pay = (id, body, token = f.tokens.reception) => h.as(token).post(`/invoices/${id}/payments`).send(body);

const paidInvoice = async (body, { method = 'cash', token = f.tokens.reception } = {}) => {
  const inv = await createInvoice(body, token);
  expect((await finalize(inv._id, token)).status).toBe(200);
  const res = await pay(inv._id, { amount: inv.total, method }, token);
  expect(res.status).toBe(201);
  return res.body.data.invoice;
};

test('completing an appointment creates one draft invoice with the consultation fee', async () => {
  const walk = await desk.post('/appointments/walk-in').send({ doctorId: f.doctor.id, patientId: f.users.asha.id });
  expect(walk.status).toBe(201);
  const appointmentId = walk.body.data._id;
  expect((await h.as(f.tokens.doc).post(`/appointments/${appointmentId}/start`)).status).toBe(200);
  expect((await h.as(f.tokens.doc).put(`/appointments/${appointmentId}/consultation`).send({ notes: 'Fever' })).status).toBe(201);
  expect((await h.as(f.tokens.doc).post(`/appointments/${appointmentId}/complete`)).status).toBe(200);

  const list = await desk.get('/invoices');
  expect(list.status).toBe(200);
  expect(list.body.data).toHaveLength(1);
  const inv = list.body.data[0];
  expect(inv.invoiceNo).toMatch(/^INV-\d{8}-00001$/);
  expect(inv.total).toBe(500);
  expect(inv.consultationFee).toBe(500);
  expect(inv.additionalCharges).toBe(0);
  expect(inv.subtotal).toBe(500);
  expect(inv.taxAmount).toBe(0);
  expect(inv.amountPaid).toBe(0);
  expect(inv.balanceDue).toBe(500);
  expect(inv.status).toBe('pending');
  expect(inv.finalized).toBe(false);
  expect(inv.currency).toBe('INR');
  expect(inv.issuedAt).toBeTruthy();
  expect(inv.items).toHaveLength(1);
  expect(inv.items[0]).toMatchObject({ kind: 'consultation', quantity: 1, unitPrice: 500, amount: 500 });
  expect(inv.patient.name).toBe('asha');
  expect(inv.doctor.user.name).toBe('doc');
  expect(inv.clinic.name).toBe('Test Clinic');
  expect(String(inv.appointment._id || inv.appointment)).toBe(String(appointmentId));
  expect(String(inv.createdBy)).toBe(String((await require('../src/models/Doctor').findById(f.doctor._id).lean()).user));

  // Completing again or creating a second invoice for the same appointment is refused.
  expect((await h.as(f.tokens.doc).post(`/appointments/${appointmentId}/complete`)).status).toBe(409);
  const duplicate = await desk.post('/invoices').send({
    patientId: f.users.asha.id, doctorId: f.doctor.id, appointmentId, items: ITEMS,
  });
  expect(duplicate.status).toBe(409);
  expect(await Invoice.countDocuments({ appointment: appointmentId })).toBe(1);

  const logs = await admin.get('/admin/audit-logs?action=invoice.auto_created');
  expect(logs.body.data).toHaveLength(1);
  expect(logs.body.data[0].metadata.total).toBe(500);

  // Payments are refused while the invoice is still a draft.
  expect((await pay(inv._id, { amount: 100, method: 'cash' })).status).toBe(409);
});

test('invoice totals handle items, discount and tax; drafts are editable and finalized invoices immutable', async () => {
  const inv = await createInvoice({
    patientId: f.users.asha.id,
    doctorId: f.doctor.id,
    items: ITEMS,
    discountType: 'percent',
    discountValue: 10,
    taxRate: 5,
    notes: 'First visit',
    dueDate: h.dateIn(7),
  });
  expect(inv.invoiceNo).toMatch(/^INV-\d{8}-00001$/);
  expect(inv.items.map((i) => i.amount)).toEqual([500, 1200, 300]);
  expect(inv.subtotal).toBe(2000);
  expect(inv.consultationFee).toBe(500);
  expect(inv.additionalCharges).toBe(1500);
  expect(inv.discountAmount).toBe(200);
  expect(inv.taxAmount).toBe(90);
  expect(inv.total).toBe(1890);
  expect(inv.balanceDue).toBe(1890);
  expect(inv.amountPaid).toBe(0);
  expect(inv.status).toBe('pending');
  expect(inv.finalized).toBe(false);
  expect(inv.notes).toBe('First visit');
  expect(new Date(inv.dueDate).toISOString().slice(0, 10)).toBe(h.dateIn(7));

  // Draft edits recompute every derived amount.
  const draft = await desk.patch(`/invoices/${inv._id}`).send({
    items: [{ kind: 'consultation', description: 'Follow-up', quantity: 1, unitPrice: 500 }],
    discountType: 'amount',
    discountValue: 100,
    taxRate: 5,
  });
  expect(draft.status).toBe(200);
  expect(draft.body.data.subtotal).toBe(500);
  expect(draft.body.data.discountAmount).toBe(100);
  expect(draft.body.data.taxAmount).toBe(20);
  expect(draft.body.data.total).toBe(420);
  expect(draft.body.data.balanceDue).toBe(420);
  expect(draft.body.data.notes).toBe('First visit');
  expect(draft.body.data.items[0].description).toBe('Follow-up');

  // Invalid edits are rejected and leave the invoice unchanged.
  expect((await desk.patch(`/invoices/${inv._id}`).send({})).status).toBe(400);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ discountValue: 600, discountType: 'amount' })).status).toBe(400);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ taxRate: 150 })).status).toBe(400);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ items: [] })).status).toBe(400);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ status: 'paid' })).status).toBe(400);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ items: [{ description: 'No price' }] })).status).toBe(400);
  expect((await Invoice.findById(inv._id).lean()).total).toBe(420);

  // Finalize, then nothing on the commercial terms can change again.
  const finalized = await finalize(inv._id);
  expect(finalized.status).toBe(200);
  expect(finalized.body.data.finalized).toBe(true);
  expect(finalized.body.data.finalizedAt).toBeTruthy();
  expect((await finalize(inv._id)).status).toBe(409);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ notes: 'Changed after finalize' })).status).toBe(409);
  expect((await desk.patch(`/invoices/${inv._id}`).send({ items: ITEMS })).status).toBe(409);
  expect((await finalize(inv._id)).body.error.code).toBe('CONFLICT');
  const stored = await Invoice.findById(inv._id).lean();
  expect(stored.total).toBe(420);
  expect(stored.notes).toBe('First visit');
  expect(stored.finalized).toBe(true);

  // Invoice numbers keep incrementing and default items use the doctor's consultation fee.
  const second = await createInvoice({ patientId: f.users.ravi.id, doctorId: f.doctor.id, finalize: true });
  expect(second.invoiceNo).toMatch(/^INV-\d{8}-00002$/);
  expect(second.items).toHaveLength(1);
  expect(second.total).toBe(500);
  expect(second.finalized).toBe(true);
  expect(second.finalizedAt).toBeTruthy();

  // The patient is notified when an invoice becomes ready.
  const notes = await asha.get('/notifications?type=billing');
  expect(notes.body.data.some((n) => n.title === 'Invoice ready' && n.message.includes(inv.invoiceNo))).toBe(true);

  // Logs capture creation, edits and finalization without clinical content.
  const created = await admin.get('/admin/audit-logs?action=invoice.created');
  expect(created.body.data).toHaveLength(2);
  expect((await admin.get('/admin/audit-logs?action=invoice.updated')).body.data).toHaveLength(1);
  expect((await admin.get('/admin/audit-logs?action=invoice.finalized')).body.data).toHaveLength(1);

  // Validation and missing records.
  expect((await desk.post('/invoices').send({ patientId: f.users.asha.id })).status).toBe(400);
  expect((await desk.post('/invoices').send({ patientId: f.users.asha.id, doctorId: f.doctor.id, extra: 1 })).status).toBe(400);
  expect((await desk.post('/invoices').send({ patientId: f.users.asha.id, doctorId: f.doctor.id, items: [] })).status).toBe(400);
  expect((await desk.post('/invoices').send({ patientId: 'ffffffffffffffffffffffff', doctorId: f.doctor.id })).status).toBe(404);
  expect((await desk.post('/invoices').send({ patientId: f.users.asha.id, doctorId: 'ffffffffffffffffffffffff' })).status).toBe(404);
  expect((await asha.post('/invoices').send({ patientId: f.users.asha.id, doctorId: f.doctor.id })).status).toBe(403);
  expect((await h.as(f.tokens.doc).post('/invoices').send({ patientId: f.users.asha.id, doctorId: f.doctor.id })).status).toBe(403);
});

test('partial payments, idempotency, full payment, refunds and status transitions', async () => {
  const inv = await createInvoice({
    patientId: f.users.asha.id, doctorId: f.doctor.id, items: ITEMS, discountType: 'percent', discountValue: 10, taxRate: 5,
  });
  expect((await finalize(inv._id)).status).toBe(200);

  // First partial payment (cash at facility), with an idempotency key.
  const first = await pay(inv._id, {
    amount: 500, method: 'cash', notes: 'Paid at counter', idempotencyKey: 'cash-1',
  });
  expect(first.status).toBe(201);
  expect(first.body.data.payment).toMatchObject({
    amount: 500, method: 'cash', status: 'success', provider: 'cash', notes: 'Paid at counter',
  });
  expect(String(first.body.data.payment.collectedBy)).toBe(String(f.users.reception._id));
  expect(first.body.data.payment.paidAt).toBeTruthy();
  expect(first.body.data.invoice.status).toBe('partially_paid');
  expect(first.body.data.invoice.amountPaid).toBe(500);
  expect(first.body.data.invoice.balanceDue).toBe(1390);
  expect(first.body.data.invoice.method).toBe('cash');

  // Replaying the same key returns the same payment and does not credit twice.
  const replay = await pay(inv._id, {
    amount: 500, method: 'cash', idempotencyKey: 'cash-1',
  });
  expect(replay.status).toBe(200);
  expect(replay.body.data.duplicate).toBe(true);
  expect(replay.body.data.payment._id).toBe(first.body.data.payment._id);
  expect(replay.body.data.invoice.amountPaid).toBe(500);
  const reuse = await pay(inv._id, { amount: 400, method: 'cash', idempotencyKey: 'cash-1' });
  expect(reuse.status).toBe(409);
  expect(await Payment.countDocuments({ invoice: inv._id })).toBe(1);

  // Overpayment and invalid input are refused without touching the balance.
  expect((await pay(inv._id, { amount: 5000, method: 'cash' })).status).toBe(400);
  expect((await pay(inv._id, { amount: 0, method: 'cash' })).status).toBe(400);
  expect((await pay(inv._id, { amount: -10, method: 'cash' })).status).toBe(400);
  expect((await pay(inv._id, { amount: 100, method: 'razorpay' })).status).toBe(400);
  expect((await pay(inv._id, { amount: 100, method: 'bitcoin' })).status).toBe(400);
  expect((await pay(inv._id, { amount: 100, method: 'cash', extra: true })).status).toBe(400);
  expect((await Invoice.findById(inv._id).lean()).balanceDue).toBe(1390);

  // Second partial payment by card, then the remainder by UPI.
  const second = await pay(inv._id, { amount: 390, method: 'card' });
  expect(second.status).toBe(201);
  expect(second.body.data.invoice.status).toBe('partially_paid');
  expect(second.body.data.invoice.amountPaid).toBe(890);
  expect(second.body.data.invoice.balanceDue).toBe(1000);
  expect(second.body.data.invoice.method).toBe('card');

  expect((await pay(inv._id, { amount: 1001, method: 'upi' })).status).toBe(400);
  const final = await pay(inv._id, { amount: 1000, method: 'upi' });
  expect(final.status).toBe(201);
  expect(final.body.data.invoice.status).toBe('paid');
  expect(final.body.data.invoice.amountPaid).toBe(1890);
  expect(final.body.data.invoice.balanceDue).toBe(0);
  expect(final.body.data.invoice.method).toBe('upi');
  expect((await pay(inv._id, { amount: 1, method: 'cash' })).status).toBe(409);

  // The invoice detail lists every payment attempt in order.
  const detail = await desk.get(`/invoices/${inv._id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.data.payments).toHaveLength(3);
  expect(detail.body.data.payments.map((p) => p.amount)).toEqual([500, 390, 1000]);

  const notes = await asha.get('/notifications?type=billing');
  expect(notes.body.data.filter((n) => n.title === 'Payment received')).toHaveLength(3);
  expect((await admin.get('/admin/audit-logs?action=billing.cash_recorded')).body.data).toHaveLength(1);
  expect((await admin.get('/admin/audit-logs?action=billing.payment_received')).body.data).toHaveLength(3);

  // Refund: only platform / organization admins; every successful payment is marked refunded.
  expect((await desk.post(`/invoices/${inv._id}/refund`).send({ reason: 'Not allowed' })).status).toBe(403);
  expect((await h.as(f.tokens.doc).post(`/invoices/${inv._id}/refund`).send({ reason: 'Not allowed' })).status).toBe(403);
  // Cash/card/UPI payments are offline: a manual refund must carry an external reference as
  // evidence that money was returned outside the gateway. Without one it is refused.
  expect((await admin.post(`/invoices/${inv._id}/refund`).send({ reason: 'Duplicate charge' })).status).toBe(400);
  const refunded = await admin.post(`/invoices/${inv._id}/refund`).send({
    reason: 'Duplicate charge', mode: 'manual', reference: 'CASH-RCPT-42',
  });
  expect(refunded.status).toBe(200);
  expect(refunded.body.data.status).toBe('refunded');
  expect(refunded.body.data.refundReason).toBe('Duplicate charge');
  expect(refunded.body.data.refundedAt).toBeTruthy();
  expect(refunded.body.data.balanceDue).toBe(0);
  expect(refunded.body.data.payments).toHaveLength(3);
  expect(refunded.body.data.payments.every((p) => p.status === 'refunded' && p.refundReason === 'Duplicate charge' && p.refundedAt)).toBe(true);
  // Immutable refund records capture the mode and external reference for every payment.
  expect(refunded.body.data.refunds).toHaveLength(3);
  expect(refunded.body.data.refunds.every((r) => r.mode === 'manual' && r.status === 'processed' && r.reference === 'CASH-RCPT-42')).toBe(true);
  expect(refunded.body.data.refunds.reduce((sum, r) => sum + r.amount, 0)).toBe(1890);
  expect(refunded.body.data.refundPendingAt).toBeFalsy();
  expect((await admin.post(`/invoices/${inv._id}/refund`).send({ reason: 'Again', reference: 'X' })).status).toBe(409);
  expect((await pay(inv._id, { amount: 10, method: 'cash' })).status).toBe(409);

  // Refund with nothing collected is refused.
  const unpaid = await createInvoice({ patientId: f.users.ravi.id, doctorId: f.doctor.id, finalize: true });
  expect((await admin.post(`/invoices/${unpaid._id}/refund`).send({ reason: 'Nothing paid', reference: 'X' })).status).toBe(409);

  // Record payment authorization.
  const third = await createInvoice({ patientId: f.users.ravi.id, doctorId: f.doctor.id, finalize: true });
  expect((await asha.post(`/invoices/${third._id}/payments`).send({ amount: 10, method: 'cash' })).status).toBe(403);
  expect((await h.as(f.tokens.doc).post(`/invoices/${third._id}/payments`).send({ amount: 10, method: 'cash' })).status).toBe(403);
  expect((await h.request(h.app).post(`/api/invoices/${third._id}/payments`).send({ amount: 10, method: 'cash' })).status).toBe(401);
  expect((await pay(third._id, { amount: 10, method: 'cash' })).status).toBe(201);
  expect((await pay('ffffffffffffffffffffffff', { amount: 10, method: 'cash' })).status).toBe(404);
  expect((await pay('not-an-id', { amount: 10, method: 'cash' })).status).toBe(400);
});

test('invoice listing is scoped by role and supports search, status and date filters', async () => {
  const bAdmin = h.as(b.tokens.orgAdmin);
  const paidForAsha = await paidInvoice({ patientId: f.users.asha.id, doctorId: f.doctor.id, items: ITEMS }); // paid 2000 cash
  const draftForRavi = await createInvoice({
    patientId: f.users.ravi.id, doctorId: f.doctor.id, items: [{ kind: 'consultation', description: 'Consult', unitPrice: 500 }],
  }); // pending, unpaid
  const paidForRavi = await paidInvoice({
    patientId: f.users.ravi.id, doctorId: f.doctor.id, items: [{ kind: 'consultation', description: 'Consult', unitPrice: 700 }],
  }, { method: 'upi' });
  const bInvoice = await paidInvoice({
    patientId: f.users.asha.id, doctorId: b.doctors[0].doctor._id, items: [{ kind: 'consultation', description: 'Skin consult', unitPrice: 900 }],
  }, { token: b.tokens.orgAdmin });

  const ids = async (client, query = '') => {
    const res = await client.get(`/invoices${query}`);
    expect(res.status).toBe(200);
    return res.body.data.map((i) => i._id).sort();
  };
  const expectedAll = [paidForAsha._id, draftForRavi._id, paidForRavi._id, bInvoice._id].sort();

  // Patients only ever see their own invoices, even when trying to filter by another patient.
  expect(await ids(asha)).toEqual([paidForAsha._id, bInvoice._id].sort());
  expect(await ids(asha, `?patientId=${f.users.ravi.id}`)).toEqual([paidForAsha._id, bInvoice._id].sort());
  expect(await ids(ravi)).toEqual([draftForRavi._id, paidForRavi._id].sort());

  // Doctors see invoices where they are the treating doctor.
  expect(await ids(h.as(f.tokens.doc))).toEqual([paidForAsha._id, draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(h.as(f.tokens.doc), `?clinicId=${b.clinic._id}`)).toEqual([paidForAsha._id, draftForRavi._id, paidForRavi._id].sort());

  // Front desk and organization admins are scoped to their own organization.
  expect(await ids(desk)).toEqual([paidForAsha._id, draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(desk, `?clinicId=${b.clinic._id}`)).toEqual([paidForAsha._id, draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(bAdmin)).toEqual([bInvoice._id]);
  expect(await ids(bAdmin, `?clinicId=${f.clinic._id}`)).toEqual([bInvoice._id]);

  // Platform admin sees everything and can narrow down.
  expect(await ids(admin)).toEqual(expectedAll);
  expect(await ids(admin, `?clinicId=${b.clinic._id}`)).toEqual([bInvoice._id]);
  expect(await ids(admin, `?patientId=${f.users.ravi.id}`)).toEqual([draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(admin, '?status=paid')).toEqual([paidForAsha._id, paidForRavi._id, bInvoice._id].sort());
  expect(await ids(admin, '?status=pending')).toEqual([draftForRavi._id]);
  expect(await ids(admin, '?scope=pending')).toEqual([draftForRavi._id]);
  expect(await ids(admin, `?doctorId=${f.doctor._id}`)).toEqual([paidForAsha._id, draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(admin, `?q=${encodeURIComponent(paidForAsha.invoiceNo)}`)).toEqual([paidForAsha._id]);
  expect(await ids(admin, '?q=ravi')).toEqual([draftForRavi._id, paidForRavi._id].sort());
  expect(await ids(admin, '?q=Ravi&status=paid')).toEqual([paidForRavi._id]);
  const todayUtc = new Date().toISOString().slice(0, 10);
  expect(await ids(admin, `?from=${todayUtc}&to=${todayUtc}`)).toEqual(expectedAll);
  expect(await ids(admin, '?from=2000-01-01&to=2000-01-02')).toEqual([]);
  expect((await admin.get('/invoices?status=bogus')).status).toBe(400);
  expect((await admin.get('/invoices?unknown=1')).status).toBe(400);

  // Single-invoice access control returns 404 for records outside the caller's scope.
  expect((await asha.get(`/invoices/${paidForAsha._id}`)).body.data.payments).toHaveLength(1);
  expect((await asha.get(`/invoices/${draftForRavi._id}`)).status).toBe(404);
  expect((await ravi.get(`/invoices/${paidForAsha._id}`)).status).toBe(404);
  expect((await h.as(f.tokens.doc).get(`/invoices/${bInvoice._id}`)).status).toBe(404);
  expect((await desk.get(`/invoices/${bInvoice._id}`)).status).toBe(404);
  expect((await bAdmin.get(`/invoices/${paidForAsha._id}`)).status).toBe(404);
  expect((await admin.get(`/invoices/${paidForAsha._id}`)).status).toBe(200);
  expect((await admin.get('/invoices/ffffffffffffffffffffffff')).status).toBe(404);
  expect((await admin.get('/invoices/not-an-id')).status).toBe(400);
  expect((await h.request(h.app).get('/api/invoices')).status).toBe(401);

  // Receptionist cannot create an invoice against another organization's doctor or a foreign appointment.
  const foreign = await desk.post('/invoices').send({
    patientId: f.users.asha.id, doctorId: b.doctors[0].doctor._id, items: ITEMS,
  });
  expect(foreign.status).toBe(403);
  expect((await bAdmin.post('/invoices').send({
    patientId: f.users.asha.id, doctorId: f.doctor.id, items: ITEMS,
  })).status).toBe(403);
});

test('invoice PDFs are available to the patient, doctor and staff of the organization, with audit', async () => {
  const inv = await createInvoice({
    patientId: f.users.asha.id, doctorId: f.doctor.id, items: ITEMS, discountType: 'percent', discountValue: 10, taxRate: 5,
  });
  await finalize(inv._id);
  const paid = await pay(inv._id, { amount: 890, method: 'cash' });
  expect(paid.status).toBe(201);

  const pdfGet = (token, url) => new Promise((resolve, reject) => {
    let req = h.request(h.app).get(`/api${url}`);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    req.buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).end((err, res) => (err ? reject(err) : resolve(res)));
  });

  const byPatient = await pdfGet(f.tokens.asha, `/invoices/${inv._id}/pdf`);
  expect(byPatient.status).toBe(200);
  expect(byPatient.headers['content-type']).toMatch(/application\/pdf/);
  expect(byPatient.headers['content-disposition']).toContain(`filename="invoice-${inv.invoiceNo}.pdf"`);
  expect(Buffer.isBuffer(byPatient.body)).toBe(true);
  expect(byPatient.body.subarray(0, 5).toString()).toBe('%PDF-');
  const text = pdfText(byPatient.body);
  expect(text).toContain('INVOICE');
  expect(text).toContain(inv.invoiceNo);
  expect(text).toContain('Test Clinic');
  expect(text).toContain('Test Street');
  expect(text).toContain('asha');
  expect(text).toContain('doc');
  expect(text).toContain('Complete blood count');
  expect(text).toContain('Rs. 1,890.00');
  expect(text).toContain('Rs. 1,000.00'); // balance due after the partial payment
  expect(text).toContain('Partially paid');
  expect(text).toContain('CASH');
  expect(text).toContain('Cash at facility');

  // The treating doctor, front desk, org admin and platform admin can download it too.
  expect((await pdfGet(f.tokens.doc, `/invoices/${inv._id}/pdf`)).status).toBe(200);
  expect((await pdfGet(f.tokens.reception, `/invoices/${inv._id}/pdf`)).status).toBe(200);
  expect((await pdfGet(b.tokens.orgAdmin, `/invoices/${inv._id}/pdf`)).status).toBe(404);
  expect((await pdfGet(null, `/invoices/${inv._id}/pdf`)).status).toBe(401);

  // Everyone else is refused.
  expect((await pdfGet(f.tokens.ravi, `/invoices/${inv._id}/pdf`)).status).toBe(404);
  expect((await pdfGet(f.tokens.other, `/invoices/${inv._id}/pdf`)).status).toBe(404);
  expect((await pdfGet(null, `/invoices/${inv._id}/pdf`)).status).toBe(401);
  expect((await pdfGet(f.tokens.asha, '/invoices/ffffffffffffffffffffffff/pdf')).status).toBe(404);
  expect((await pdfGet(f.tokens.asha, '/invoices/not-an-id/pdf')).status).toBe(400);

  const logs = await admin.get('/admin/audit-logs?action=invoice.pdf_downloaded');
  expect(logs.body.data).toHaveLength(3);
  expect(logs.body.data.every((l) => String(l.clinic) === String(f.clinic._id))).toBe(true);
});

test('billing reports summarize collections, outstanding balances, methods and doctors per organization and range', async () => {
  const bAdmin = h.as(b.tokens.orgAdmin);
  // Clinic A: 500 paid cash (paid), 1300 invoiced / 300 paid card (partially paid, 1000 due), 700 invoiced unpaid (pending).
  const inv1 = await paidInvoice({
    patientId: f.users.asha.id, doctorId: f.doctor.id, items: [{ kind: 'consultation', description: 'Consult', unitPrice: 500 }],
  }, { method: 'cash' });
  const inv2 = await createInvoice({
    patientId: f.users.ravi.id, doctorId: f.doctor.id,
    items: [{ kind: 'consultation', description: 'Consult', unitPrice: 500 }, { kind: 'diagnostic', description: 'X-Ray', unitPrice: 800 }],
  });
  await finalize(inv2._id);
  expect((await pay(inv2._id, { amount: 300, method: 'card' })).status).toBe(201);
  const otherDoc = await require('../src/models/Doctor').findOne({ clinic: f.clinic._id, consultationFee: 700 }).lean();
  const inv3 = await createInvoice({
    patientId: f.users.ravi.id, doctorId: otherDoc._id,
    items: [{ kind: 'consultation', description: 'Consult', unitPrice: 700 }], finalize: true,
  });
  // Clinic B: 900 paid via UPI.
  await paidInvoice({
    patientId: f.users.asha.id, doctorId: b.doctors[0].doctor._id, items: [{ kind: 'consultation', description: 'Skin', unitPrice: 900 }],
  }, { method: 'upi', token: b.tokens.orgAdmin });

  const report = await desk.get('/billing/reports');
  expect(report.status).toBe(200);
  const r = report.body.data;
  expect(r.range.timezone).toBe('Asia/Kolkata');
  expect(r.range.to).toBe(time.localDate(new Date(), 330));
  expect(r.dailyTrend).toHaveLength(30);
  expect(r.summary.revenueCollected).toBe(800);
  expect(r.summary.paymentsReceived).toBe(2);
  expect(r.summary.refundedAmount).toBe(0);
  expect(r.summary.invoicedTotal).toBe(2500);
  expect(r.summary.invoicedInRange).toBe(3);
  expect(r.summary.collectedAgainstRangeInvoices).toBe(800);
  expect(r.summary.outstandingInRangeInvoices).toBe(1700);
  expect(r.summary.outstandingAmount).toBe(1700);
  expect(r.summary.outstandingInvoices).toBe(2);
  expect(r.summary.invoiceStatusCounts).toEqual({ pending: 1, partially_paid: 1, paid: 1, failed: 0, refunded: 0 });
  expect(r.byMethod[0]).toEqual({ method: 'cash', amount: 500, count: 1 });
  expect(r.byMethod[1]).toEqual({ method: 'card', amount: 300, count: 1 });
  const docRow = r.byDoctor.find((d) => d.name === 'doc');
  expect(docRow).toMatchObject({ specialization: 'General', invoiced: 1800, collected: 800, outstanding: 1000, invoices: 2 });
  const otherRow = r.byDoctor.find((d) => d.name !== 'doc');
  expect(otherRow).toMatchObject({ invoiced: 700, collected: 0, outstanding: 700, invoices: 1 });
  expect(r.dailyTrend.reduce((sum, d) => sum + d.collected, 0)).toBe(800);
  expect(r.dailyTrend.reduce((sum, d) => sum + d.invoiced, 0)).toBe(2500);
  expect(r.dailyTrend[r.dailyTrend.length - 1].collected).toBe(800);
  expect(r.recentPayments).toHaveLength(2);

  // Organization admin gets the same report for their organization; organization B sees only its own data.
  const reportOrg = await h.as(b.tokens.orgAdmin).get('/billing/reports');
  expect(reportOrg.status).toBe(200);
  expect(reportOrg.body.data.summary.revenueCollected).toBe(900);
  expect(reportOrg.body.data.summary.invoicedTotal).toBe(900);
  expect(reportOrg.body.data.byMethod).toEqual([{ method: 'upi', amount: 900, count: 1 }]);
  expect(reportOrg.body.data.byDoctor).toHaveLength(1);

  // Platform admin: global by default, filterable by clinic.
  const global = (await admin.get('/billing/reports')).body.data;
  expect(global.summary.revenueCollected).toBe(1700);
  expect(global.summary.invoicedTotal).toBe(3400);
  const scoped = (await admin.get(`/billing/reports?clinicId=${f.clinic._id}`)).body.data;
  expect(scoped.summary.revenueCollected).toBe(800);
  expect((await admin.get('/billing/reports?clinicId=ffffffffffffffffffffffff')).status).toBe(404);
  expect((await admin.get('/billing/reports?clinicId=nope')).status).toBe(400);

  // Authorization and validation.
  expect((await asha.get('/billing/reports')).status).toBe(403);
  expect((await h.as(f.tokens.doc).get('/billing/reports')).status).toBe(403);
  const today = time.localDate(new Date(), 330);
  const yesterday = new Date(Date.parse(`${today}T00:00:00Z`) - 86400000).toISOString().slice(0, 10);
  expect((await desk.get(`/billing/reports?from=${today}&to=${yesterday}`)).status).toBe(400);
  expect((await desk.get('/billing/reports?from=2020-01-01&to=2021-06-01')).status).toBe(400);
  expect((await desk.get('/billing/reports?from=bad-date')).status).toBe(400);
  expect((await desk.get('/billing/reports?extra=1')).status).toBe(400);

  // A quiet historical range is zero-filled and contains no invoices or payments.
  const quietFrom = new Date(Date.parse(`${today}T00:00:00Z`) - 10 * 86400000).toISOString().slice(0, 10);
  const quietTo = new Date(Date.parse(`${today}T00:00:00Z`) - 5 * 86400000).toISOString().slice(0, 10);
  const quiet = (await desk.get(`/billing/reports?from=${quietFrom}&to=${quietTo}`)).body.data;
  expect(quiet.dailyTrend).toHaveLength(6);
  expect(quiet.dailyTrend.every((d) => d.collected === 0 && d.invoiced === 0 && d.refunded === 0)).toBe(true);
  expect(quiet.summary.revenueCollected).toBe(0);
  expect(quiet.summary.invoicedTotal).toBe(0);
  expect(quiet.summary.outstandingAmount).toBe(1700); // outstanding is all-time, not limited to the range

  // Refunds reduce collected revenue and are reported separately on the refund date.
  const refunded = await admin.post(`/invoices/${inv1._id}/refund`).send({ reason: 'Goodwill', reference: 'CASH-REF-9' });
  expect(refunded.status).toBe(200);
  const after = (await desk.get('/billing/reports')).body.data;
  expect(after.summary.revenueCollected).toBe(300);
  expect(after.summary.refundedAmount).toBe(500);
  expect(after.summary.refunds).toBe(1);
  expect(after.summary.invoiceStatusCounts.refunded).toBe(1);
  expect(after.summary.invoiceStatusCounts.paid).toBe(0);
  expect(after.dailyTrend.reduce((sum, d) => sum + d.refunded, 0)).toBe(500);
  expect(after.byMethod.map((m) => m.method)).toEqual(['card']);
  expect(after.summary.outstandingAmount).toBe(1700);

  // Sanity: the stored invoices carry the expected statuses.
  const statuses = await Invoice.find({ _id: { $in: [inv1._id, inv2._id, inv3._id] } }).lean();
  expect(statuses.map((i) => i.status).sort()).toEqual(['partially_paid', 'pending', 'refunded']);
  void bAdmin;
});

// Collects the text painted by PDFKit's hexadecimal TJ strings (the document is uncompressed).
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const re = /<([0-9a-fA-F]+)>/g;
  let out = '';
  let match;
  while ((match = re.exec(raw)) !== null) {
    const hex = match[1];
    if (hex.length % 2 !== 0) continue;
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  }
  return out;
}
