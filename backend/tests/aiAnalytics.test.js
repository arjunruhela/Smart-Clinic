const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const mongoose = require('mongoose');
const h = require('./helpers');
const {
  buildWorld, addAppointment, addInvoice, addPayment, instantAt,
} = require('./aiHelpers');
const {
  presetRange, previousRange, rangeBounds, shiftMonth, shiftDate, formatDateLabel, monthLabel, startOfMonth,
} = require('../src/ai/services/dateRangeService');
const User = require('../src/models/User');
const Doctor = require('../src/models/Doctor');
const Appointment = require('../src/models/Appointment');
const AiConversation = require('../src/models/AiConversation');
const AuditLog = require('../src/models/AuditLog');
const { aiConfig } = require('../src/ai/config/aiConfig');
const env = require('../src/config/env');
const provider = require('../src/ai/services/providerService');
const analyticsService = require('../src/ai/services/analyticsAssistantService');

let w;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); w = await buildWorld(); });

/* --------------------------------- helpers -------------------------------- */

const ask = (who, body) => h.as(w.tokens[who]).post('/ai/analytics').send(body);
const metric = (data, key) => (data.metrics || []).find((item) => item.key === key);
const metricValue = (data, key) => metric(data, key)?.value;
const metricKeys = (data) => (data.metrics || []).map((item) => item.key);

const today = () => h.dateIn(0);
const monthStart = () => `${today().slice(0, 7)}-01`;
const inMonth = (day) => `${today().slice(0, 7)}-${String(day).padStart(2, '0')}`;
const monthDate = (offsetMonths, day = 10) => `${shiftMonth(monthStart(), offsetMonths).slice(0, 7)}-${String(day).padStart(2, '0')}`;
const weekday = (date) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(`${date}T00:00:00Z`).getUTCDay()];
const IST_START = (from, to) => rangeBounds({ from, to }, 330).start;

async function seedAppointments({ d1 = inMonth(5), d2 = inMonth(10), d3 = inMonth(12) } = {}) {
  const rows = [
    [w.asha.user, w.meera.doctor, w.clinicA, d1, '10:00', 'completed'],
    [w.asha.user, w.meera.doctor, w.clinicA, d2, '10:00', 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, d1, '11:00', 'completed'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, d2, '11:00', 'cancelled'],
    [w.kiran.user, w.meera.doctor, w.clinicA, d3, '10:00', 'booked'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, d3, '11:00', 'no_show'],
    [w.sneha.user, w.nisha.doctor, w.clinicB, d1, '10:00', 'completed'],
    [w.sneha.user, w.vikram.doctor, w.clinicB, d2, '10:00', 'cancelled'],
    // Pending (unapproved) organization: must never appear in platform analytics.
    [w.asha.user, w.pendingDoc.doctor, w.orgPending.clinic, d1, '10:00', 'completed'],
  ];
  for (const [patient, doctor, clinic, date, time, status] of rows) {
    await addAppointment({ patient, doctor, clinic, date, time, status });
  }
  return { d1, d2, d3 };
}

/**
 * Revenue fixtures for the current month:
 *  - Sunrise collected 2250 (700 + 500 + 1000 + 50 at the exact range boundary), refunded 200, net 2050,
 *    UPI net 1550, UPI share 77.8%, pending invoice balance 850.
 *  - Lifeline collected 1100 (600 + 500), refunded 100, net 1000, UPI net 600, pending 600.
 *  - Pending/failed payments, out-of-range payments and the pending organization are excluded.
 */
async function seedRevenue() {
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  const d3 = inMonth(12);
  const R = presetRange('this_month');
  const invA1 = await addInvoice({
    clinic: w.clinicA, patient: w.asha.user, doctor: w.meera.doctor, total: 1000, status: 'pending', balanceDue: 400, amountPaid: 600,
  });
  const invA2 = await addInvoice({
    clinic: w.clinicA, patient: w.ravi.user, doctor: w.arjun.doctor, total: 500, status: 'partially_paid', balanceDue: 150, amountPaid: 350,
  });
  const invA3 = await addInvoice({
    clinic: w.clinicA, patient: w.kiran.user, doctor: w.kabir.doctor, total: 300, status: 'failed', balanceDue: 300, amountPaid: 0,
  });
  const invA4 = await addInvoice({
    clinic: w.clinicA, patient: w.asha.user, doctor: w.meera.doctor, total: 1000, status: 'paid', balanceDue: 0, amountPaid: 1000,
  });
  const invB1 = await addInvoice({
    clinic: w.clinicB, patient: w.sneha.user, doctor: w.nisha.doctor, total: 1200, status: 'partially_paid', balanceDue: 600, amountPaid: 600,
  });
  const invPending = await addInvoice({
    clinic: w.orgPending.clinic, patient: w.asha.user, doctor: w.pendingDoc.doctor, total: 999, status: 'pending', balanceDue: 999,
  });

  // Successful payments inside the range.
  await addPayment({ invoice: invA1, amount: 700, method: 'upi', paidAt: instantAt(d1) });
  await addPayment({ invoice: invA2, amount: 500, method: 'cash', paidAt: instantAt(d2) });
  await addPayment({ invoice: invA4, amount: 1000, method: 'upi', paidAt: instantAt(d3) });
  await addPayment({ invoice: invA4, amount: 50, method: 'upi', paidAt: IST_START(R.from, R.to) });
  await addPayment({ invoice: invB1, amount: 600, method: 'upi', paidAt: instantAt(d2) });
  await addPayment({ invoice: invB1, amount: 500, method: 'card', paidAt: instantAt(d3) });

  // Refunds issued inside the range (matched on refundedAt, not on the old paidAt).
  await addPayment({
    invoice: invA1, amount: 200, method: 'upi', status: 'refunded', paidAt: instantAt(monthDate(-1, 20)), refundedAt: instantAt(d3),
  });
  await addPayment({
    invoice: invB1, amount: 100, method: 'card', status: 'refunded', paidAt: instantAt(monthDate(-1, 20)), refundedAt: instantAt(d2),
  });

  // Never counted as received.
  await addPayment({ invoice: invA1, amount: 888, method: 'upi', status: 'failed', paidAt: instantAt(d1) });
  await addPayment({ invoice: invA1, amount: 999, method: 'upi', status: 'pending', paidAt: instantAt(d1) });
  // Pending organization, outside scope.
  await addPayment({ invoice: invPending, amount: 5555, method: 'upi', paidAt: instantAt(d1) });
  // Just before the range start (one second) and in the previous month.
  await addPayment({
    invoice: invA4, amount: 4321, method: 'upi', paidAt: new Date(IST_START(R.from, R.to).getTime() - 1000),
  });
  await addPayment({ invoice: invA4, amount: 7777, method: 'upi', paidAt: instantAt(monthDate(-1, 20)) });
  return { d1, d2, d3, R };
}

async function setCreatedAt(user, date, time = '10:00') {
  await User.collection.updateOne({ _id: user._id }, { $set: { createdAt: new Date(h.at(date, time)) } });
}

/* ------------------------------ access & input ----------------------------- */

test('analytics endpoint enforces roles, organization approval and input validation', async () => {
  const question = { question: 'Appointments summary this month' };

  // Patients, doctors and receptionists may not use the admin analytics assistant.
  for (const who of ['asha', 'doctorA', 'receptionA']) {
    const res = await ask(who, question);
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
  }
  // Unauthenticated requests are rejected.
  const anon = await h.request(h.app).post('/api/ai/analytics').send(question);
  expect(anon.status).toBe(401);

  // Org admins are allowed, but only after their organization is approved.
  const pending = await ask('pendingOrgAdmin', question);
  expect(pending.status).toBe(403);
  expect(pending.body.error.message).toMatch(/approval/i);

  for (const who of ['orgAdminA', 'admin']) {
    const res = await ask(who, question);
    expect(res.status).toBe(200);
    expect(res.body.data.scope).toBe('analytics');
  }

  // The patient-only assistants reject admins.
  expect((await h.as(w.tokens.admin).post('/ai/chat').send({ message: 'Explain HbA1c' })).status).toBe(403);
  expect((await h.as(w.tokens.orgAdminA).post('/ai/appointment-assistant').send({ message: 'Book a doctor' })).status).toBe(403);
  expect((await h.as(w.tokens.orgAdminA).post('/ai/chat').send({ message: 'Explain HbA1c' })).status).toBe(403);

  // Validation: body shape, dates and ids.
  const bad = [
    ['admin', {}],
    ['admin', { question: '   ' }],
    ['admin', { question: 'Revenue', unexpected: true }],
    ['admin', { question: 'Revenue', language: 'fr' }],
    ['admin', { question: 'Revenue', clinicId: 'not-an-id' }],
    ['admin', { question: 'Revenue', range: { preset: 'last_decade' } }],
    ['admin', { question: 'Revenue', range: { preset: 'custom' } }],
    ['admin', { question: 'Revenue', range: { from: '2026-13-40', to: '2026-12-10' } }],
    ['admin', { question: 'Revenue', range: { preset: 'custom', from: '2026-02-10', to: '2026-02-05' } }],
    ['admin', { question: 'Revenue', range: { from: '2023-01-01', to: '2026-12-31' } }],
    ['admin', { question: 'Revenue', range: { from: '2026-02-10', to: '2026-02-10' }, conversationId: 'nope' }],
    ['admin', { question: 'Revenue', range: { from: '2026-02-10', to: '2026-02-10' }, x: 1 }],
  ];
  for (const [who, body] of bad) {
    const res = await ask(who, body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  }

  // Valid-looking but unknown organization ids answer 404 for super admins.
  const missing = await ask('admin', { question: 'Revenue summary', clinicId: new mongoose.Types.ObjectId().toString() });
  expect(missing.status).toBe(404);
});

/* ----------------------------- appointments -------------------------------- */

test('appointments summary reports real counts, rates, table, chart, range and definitions', async () => {
  await seedAppointments();
  const res = await ask('admin', { question: 'Appointments summary' });
  expect(res.status).toBe(200);
  const data = res.body.data;
  expect(data.intent).toBe('appointments_summary');
  expect(data.operation).toBe('appointments_summary');
  expect(data.language).toBe('en');
  expect(data.provider).toBe('rules');
  expect(data.llmUsed).toBe(false);
  expect(typeof data.conversationId).toBe('string');

  // No date was mentioned: defaults to this month and says so.
  const R = presetRange('this_month');
  expect(data.range).toEqual({
    from: R.from, to: R.to, label: 'This month', preset: 'this_month', timezone: 'UTC+05:30',
  });
  expect(data.defaultedRange).toBe(true);
  expect(data.notes[0]).toMatch(/No date range was mentioned, so I used this month/);

  // Pending organization's appointment is excluded; 8 appointments remain across both approved orgs.
  const stats = Object.fromEntries(data.metrics.map((item) => [item.key, item.value]));
  expect(stats).toMatchObject({
    total: 8, completed: 4, cancelled: 2, booked: 1, completionRate: 50, cancellationRate: 25,
  });
  expect(metric(data, 'completionRate').format).toBe('percent');
  const pendingNow = await Appointment.countDocuments({
    clinic: { $in: [w.clinicA._id, w.clinicB._id] },
    status: { $in: ['booked', 'checked_in', 'in_progress'] },
    endAt: { $gte: new Date() },
  });
  expect(stats.pending).toBe(pendingNow);
  expect(JSON.stringify(data)).not.toContain('Pending Care Centre');

  // The reply carries the date range and the key numbers.
  expect(data.reply).toContain(formatDateLabel(R.from));
  expect(data.reply).toContain(formatDateLabel(R.to));
  expect(data.reply).toContain('8 appointments in total');
  expect(data.reply).toContain('4 completed');
  expect(data.reply).toContain('2 cancelled');
  expect(data.reply).toContain('50%');

  // Definitions are always present and explain the computed metrics.
  expect(data.definitions.map((item) => item.key)).toEqual([
    'completed', 'cancelled', 'completionRate', 'cancellationRate', 'appointmentsByClinicDate',
  ]);
  for (const def of data.definitions) expect(typeof def.text).toBe('string');

  // Table and chart mirror the same numbers.
  expect(data.table.rows.map((row) => row.status)).toEqual([
    'Completed', 'Booked', 'Checked in', 'In progress', 'Cancelled', 'No show',
  ]);
  expect(data.table.rows.find((row) => row.status === 'Completed')).toMatchObject({ count: 4, share: 50 });
  expect(data.chart.type).toBe('bar');
  expect(data.chart.labels).toHaveLength(6);
  expect(data.chart.series[0].data.reduce((a, b) => a + b, 0)).toBe(8);
  expect(data.suggestions.length).toBeGreaterThan(0);

  // Org admin sees only their own organization (6 appointments: 3 completed, 1 cancelled).
  const org = await ask('orgAdminA', { question: 'Appointments summary this month' });
  expect(org.status).toBe(200);
  expect(metricValue(org.body.data, 'total')).toBe(6);
  expect(metricValue(org.body.data, 'completed')).toBe(3);
  expect(metricValue(org.body.data, 'cancelled')).toBe(1);
  expect(metricValue(org.body.data, 'completionRate')).toBe(50);
  expect(metricValue(org.body.data, 'cancellationRate')).toBe(16.7);
  expect(org.body.data.reply).toContain('Sunrise Hospital');
  expect(org.body.data.reply).not.toContain('Lifeline');
  expect(JSON.stringify(org.body.data)).not.toContain('Lifeline');
  expect(JSON.stringify(org.body.data)).not.toContain('Pending Care');

  // Org B is symmetric but separate.
  const orgB = await ask('orgAdminB', { question: 'Appointments summary' });
  expect(metricValue(orgB.body.data, 'total')).toBe(2);
  expect(metricValue(orgB.body.data, 'completed')).toBe(1);
  expect(metricValue(orgB.body.data, 'cancelled')).toBe(1);
  expect(orgB.body.data.reply).toContain('Lifeline Clinic');
  expect(JSON.stringify(orgB.body.data)).not.toContain('Sunrise');
});

test('organization admins are isolated and cross-organization requests are refused or restricted', async () => {
  await seedAppointments();

  // Explicitly asking for another organization by id is forbidden, not silently re-scoped.
  const crossId = await ask('orgAdminA', { question: 'Appointments summary', clinicId: String(w.clinicB._id) });
  expect(crossId.status).toBe(403);
  expect(crossId.body.error.code).toBe('FORBIDDEN');
  expect(crossId.body.error.message).toMatch(/own organization/i);

  // Naming another real organization in the question is refused with an explanation and no data.
  for (const q of ['Revenue for Lifeline Clinic', 'Appointments summary for Lifeline Clinic']) {
    const denied = await ask('orgAdminA', { question: q });
    expect(denied.status).toBe(200);
    const data = denied.body.data;
    expect(data.intent).toBe('scope_denied');
    expect(data.operation).toBe(null);
    expect(data.restricted).toBe(true);
    expect(data.metrics).toEqual([]);
    expect(data.table).toBeUndefined();
    expect(data.chart).toBeUndefined();
    expect(data.definitions).toEqual([]);
    expect(data.range).toBeNull();
    expect(data.reply).toContain('Sunrise Hospital');
    expect(data.reply).toMatch(/platform administrator/i);
    expect(data.notes[0]).toBe('No organization data was queried for this request.');
    expect(JSON.stringify(data)).not.toContain('Lifeline');
  }

  // Asking to compare organizations gives only the admin's own organization plus a restriction note.
  const restricted = await ask('orgAdminA', { question: 'Compare all organizations' });
  expect(restricted.status).toBe(200);
  const data = restricted.body.data;
  expect(data.intent).toBe('branches_comparison');
  expect(data.restricted).toBe(true);
  expect(metricValue(data, 'organizations')).toBe(1);
  expect(data.table.rows).toHaveLength(1);
  expect(data.table.rows[0].name).toBe('Sunrise Hospital');
  expect(data.chart.labels).toEqual(['Sunrise Hospital']);
  expect(data.notes.join(' ')).toMatch(/Comparing multiple organizations is available only to a platform administrator/);
  expect(data.reply).toContain('Comparing multiple organizations is available only to a platform administrator');
  expect(JSON.stringify(data)).not.toContain('Lifeline');
  expect(JSON.stringify(data)).not.toContain('Pending Care');

  // The other org admin can never read Sunrise numbers either.
  const orgB = await ask('orgAdminB', { question: 'Compare all organizations' });
  expect(orgB.status).toBe(200);
  expect(metricValue(orgB.body.data, 'organizations')).toBe(1);
  expect(orgB.body.data.table.rows.map((row) => row.name)).toEqual(['Lifeline Clinic']);
  expect(JSON.stringify(orgB.body.data)).not.toContain('Sunrise');
});

test('super admin can compare approved organizations and narrow to a single organization', async () => {
  await seedAppointments();
  await seedRevenue();

  const res = await ask('admin', { question: 'Compare all organizations' });
  expect(res.status).toBe(200);
  const data = res.body.data;
  expect(data.intent).toBe('branches_comparison');
  expect(data.operation).toBe('branches_comparison');
  expect(data.restricted).toBe(false);
  expect(data.defaultedRange).toBe(true);
  expect(data.range.preset).toBe('this_month');

  const stats = Object.fromEntries(data.metrics.map((item) => [item.key, item.value]));
  expect(stats).toMatchObject({
    organizations: 2, totalAppointments: 8, topAppointments: 6, topRevenue: 2050, totalNetRevenue: 3050,
  });
  expect(metric(data, 'topAppointments').hint).toBe('Sunrise Hospital');
  expect(metric(data, 'topRevenue').hint).toBe('Sunrise Hospital');

  // Only the two approved organizations are listed; the pending organization is never included.
  expect(data.table.rows.map((row) => row.name)).toEqual(['Sunrise Hospital', 'Lifeline Clinic']);
  expect(data.table.rows[0]).toMatchObject({
    city: 'Pune', totalAppointments: 6, completed: 3, completionRate: 50, uniquePatients: 3,
    activeDoctors: 3, revenue: 2050,
  });
  expect(data.table.rows[1]).toMatchObject({
    city: 'Mumbai', totalAppointments: 2, completed: 1, completionRate: 50, uniquePatients: 1,
    activeDoctors: 2, revenue: 1000,
  });
  expect(data.chart.labels).toEqual(['Sunrise Hospital', 'Lifeline Clinic']);
  expect(data.chart.series.map((series) => series.data)).toEqual([[6, 2], [3, 1]]);
  expect(data.definitions.map((item) => item.key)).toEqual([
    'completed', 'cancellationRate', 'uniqueVisitedPatients', 'activeDoctor', 'revenueNet',
  ]);
  expect(data.reply).toContain('Across 2 organizations');
  expect(data.reply).toContain('Sunrise Hospital had the most appointments: 6');
  expect(data.reply).toContain('Sunrise Hospital had the highest net revenue: ₹2,050');
  expect(data.reply).toContain('₹3,050');
  expect(JSON.stringify(data)).not.toContain('Pending Care');

  // Restricting the request to one organization (clinicId filter).
  const filtered = await ask('admin', { question: 'Compare all organizations', clinicId: String(w.clinicB._id) });
  expect(filtered.status).toBe(200);
  expect(metricValue(filtered.body.data, 'organizations')).toBe(1);
  expect(metricValue(filtered.body.data, 'totalAppointments')).toBe(2);
  expect(metricValue(filtered.body.data, 'totalNetRevenue')).toBe(1000);
  expect(filtered.body.data.table.rows.map((row) => row.name)).toEqual(['Lifeline Clinic']);
  expect(filtered.body.data.notes.join(' ')).toMatch(/Only one organization \(Lifeline Clinic\) is in scope/);
  expect(JSON.stringify(filtered.body.data)).not.toContain('Sunrise');

  // Naming an organization in the question narrows the scope for the super admin.
  const named = await ask('admin', { question: 'Revenue for Lifeline Clinic' });
  expect(named.status).toBe(200);
  expect(named.body.data.intent).toBe('branches_comparison');
  expect(metricValue(named.body.data, 'organizations')).toBe(1);
  expect(named.body.data.table.rows).toHaveLength(1);
  expect(named.body.data.table.rows[0]).toMatchObject({ name: 'Lifeline Clinic', revenue: 1000, totalAppointments: 2 });
  expect(named.body.data.reply).toContain('Lifeline Clinic recorded 2 appointments');
  expect(JSON.stringify(named.body.data)).not.toContain('Sunrise');

  // Platform overview covers the same approved organizations only.
  const overview = await ask('admin', { question: 'Organization overview this month' });
  expect(overview.status).toBe(200);
  expect(overview.body.data.intent).toBe('organization_overview');
  expect(overview.body.data.metrics.find((item) => item.key === 'organizations').value).toBe(2);
  expect(overview.body.data.metrics.find((item) => item.key === 'totalAppointments').value).toBe(8);
  expect(overview.body.data.metrics.find((item) => item.key === 'netReceived').value).toBe(3050);
  expect(overview.body.data.metrics.find((item) => item.key === 'pending').value).toBe(1450);
  expect(JSON.stringify(overview.body.data)).not.toContain('Pending Care');
});

/* --------------------------------- revenue --------------------------------- */

test('revenue analytics counts only successful payments minus refunds and never treats pending or failed money as received', async () => {
  await seedRevenue();

  const res = await ask('admin', { question: 'How much revenue did we collect?' });
  expect(res.status).toBe(200);
  const data = res.body.data;
  expect(data.intent).toBe('revenue_summary');
  expect(data.operation).toBe('revenue_summary');
  expect(data.defaultedRange).toBe(true);
  expect(data.range.preset).toBe('this_month');
  expect(data.range.timezone).toBe('UTC+05:30');

  const stats = Object.fromEntries(data.metrics.map((item) => [item.key, item.value]));
  expect(stats).toEqual({
    netReceived: 3050, collected: 3350, refunded: 300, upiNet: 2150, upiShare: 70.1, pending: 1450,
  });
  expect(metric(data, 'netReceived').format).toBe('currency');
  expect(metric(data, 'pending').hint).toContain('not counted as received');

  // Reply always states the range, definitions are attached, and pending is explicitly excluded.
  expect(data.reply).toContain(formatDateLabel(presetRange('this_month').from));
  expect(data.reply).toContain(formatDateLabel(presetRange('this_month').to));
  expect(data.reply).toContain('₹3,050');
  expect(data.reply).toContain('₹3,350');
  expect(data.reply).toContain('₹300');
  expect(data.reply).toContain('₹2,150');
  expect(data.reply).toContain('₹1,450');
  expect(data.reply).toMatch(/not counted as received revenue/);
  expect(data.definitions.map((item) => item.key)).toEqual([
    'revenueNet', 'revenueCollected', 'revenueRefunded', 'pendingPayments',
  ]);
  expect(data.definitions.find((item) => item.key === 'pendingPayments').text).toMatch(/never counted as received/);
  expect(data.notes.join(' ')).toMatch(/Only successful payments are counted as collected/);

  // Method breakdown reflects real payments (pending/failed/out-of-range never appear).
  const rows = Object.fromEntries(data.table.rows.map((row) => [row.method, row]));
  expect(Object.keys(rows).sort()).toEqual(['Card', 'Cash', 'UPI']);
  expect(rows.UPI).toMatchObject({
    collected: 2350, refunded: 200, net: 2150, payments: 4, refunds: 1, share: 70.1,
  });
  expect(rows.Cash).toMatchObject({
    collected: 500, refunded: 0, net: 500, payments: 1, refunds: 0, share: 14.9,
  });
  expect(rows.Card).toMatchObject({
    collected: 500, refunded: 100, net: 400, payments: 1, refunds: 1, share: 14.9,
  });
  expect(data.table.rows.map((row) => row.method)).toEqual(['UPI', 'Cash', 'Card']);
  expect(data.chart.type).toBe('bar');
  expect(data.chart.format).toBe('currency');
  expect(data.chart.labels).toEqual(['UPI', 'Cash', 'Card']);
  expect(data.chart.series[0].data).toEqual([2150, 500, 400]);

  // Org admin sees only Sunrise: 2250 collected - 200 refunded = 2050 net; pending 850.
  const org = await ask('orgAdminA', { question: 'How much revenue did we collect?' });
  expect(org.status).toBe(200);
  expect(Object.fromEntries(org.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    netReceived: 2050, collected: 2250, refunded: 200, upiNet: 1550, upiShare: 77.8, pending: 850,
  });
  expect(org.body.data.table.rows.map((row) => row.method)).toEqual(['UPI', 'Cash']);
  expect(org.body.data.reply).toContain('Sunrise Hospital');
  expect(JSON.stringify(org.body.data)).not.toContain('Lifeline');
  expect(JSON.stringify(org.body.data)).not.toContain('Card');

  // "UPI collections and pending payments" is the same revenue summary operation.
  const upi = await ask('orgAdminA', { question: 'UPI collections and pending payments' });
  expect(upi.status).toBe(200);
  expect(upi.body.data.intent).toBe('revenue_summary');
  expect(metricValue(upi.body.data, 'upiNet')).toBe(1550);
  expect(metricValue(upi.body.data, 'pending')).toBe(850);

  // Revenue by doctor attributes payments to the invoice doctor.
  const byDoctor = await ask('admin', { question: 'Revenue by doctor' });
  expect(byDoctor.status).toBe(200);
  const docData = byDoctor.body.data;
  expect(docData.intent).toBe('revenue_by_doctor');
  expect(Object.fromEntries(docData.metrics.map((item) => [item.key, item.value]))).toMatchObject({
    topDoctorNet: 1550, netReceived: 3050, collected: 3350, topDoctorCollected: 1750, doctorsWithRevenue: 3,
  });
  expect(metric(docData, 'topDoctorNet').hint).toBe('Dr. Meera Sharma');
  expect(docData.table.rows).toHaveLength(3);
  expect(docData.table.rows.map((row) => row.doctor)).toEqual(['Dr. Meera Sharma', 'Dr. Nisha Patel', 'Dr. Arjun Rao']);
  expect(docData.table.rows[0]).toMatchObject({
    specialization: 'Dermatology', collected: 1750, refunded: 200, net: 1550, payments: 3,
  });
  expect(docData.table.rows[1]).toMatchObject({ collected: 1100, refunded: 100, net: 1000, payments: 2 });
  expect(docData.table.rows[2]).toMatchObject({ collected: 500, refunded: 0, net: 500, payments: 1 });
  expect(docData.chart.labels[0]).toBe('Dr. Meera Sharma');
  expect(docData.definitions.map((item) => item.key)).toEqual(['revenueNet', 'revenueCollected', 'revenueRefunded']);
  expect(JSON.stringify(docData)).not.toContain('Pending Care');

  // Revenue by department (specialization on the doctor attached to paid invoices).
  const byDept = await ask('admin', { question: 'Revenue by department' });
  expect(byDept.status).toBe(200);
  const deptData = byDept.body.data;
  expect(deptData.intent).toBe('revenue_by_specialization');
  expect(Object.fromEntries(deptData.metrics.map((item) => [item.key, item.value]))).toEqual({
    topSpecializationNet: 2550, topShare: 83.6, netReceived: 3050, departmentsWithRevenue: 2,
  });
  expect(metric(deptData, 'topSpecializationNet').hint).toBe('Dermatology');
  expect(deptData.table.rows.map((row) => row.specialization)).toEqual(['Dermatology', 'Cardiology']);
  expect(deptData.table.rows[0]).toMatchObject({ collected: 2850, refunded: 300, net: 2550 });
  expect(deptData.table.rows[1]).toMatchObject({ collected: 500, refunded: 0, net: 500 });
  expect(deptData.reply).toContain('Dermatology generated the highest net revenue: ₹2,550');
  expect(deptData.chart.series[0].data).toEqual([2550, 500]);

  // Org admin department view never contains the other organization's doctors.
  // Sunrise: Dermatology (Meera) 1750 collected - 200 refunded = 1550 net; Cardiology (Arjun) 500 net.
  const orgDept = await ask('orgAdminA', { question: 'Revenue by department' });
  expect(orgDept.status).toBe(200);
  expect(Object.fromEntries(orgDept.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    topSpecializationNet: 1550, topShare: 75.6, netReceived: 2050, departmentsWithRevenue: 2,
  });
  expect(orgDept.body.data.table.rows.map((row) => row.specialization)).toEqual(['Dermatology', 'Cardiology']);
  expect(orgDept.body.data.table.rows[0]).toMatchObject({ collected: 1750, refunded: 200, net: 1550 });
  expect(orgDept.body.data.table.rows[1]).toMatchObject({ collected: 500, refunded: 0, net: 500 });
  expect(orgDept.body.data.reply).toContain('Dermatology generated the highest net revenue: ₹1,550');
  expect(JSON.stringify(orgDept.body.data)).not.toContain('Lifeline');
});

test('revenue comparison uses an equal previous period and monthly revenue trend uses real month buckets', async () => {
  // Comparison fixture: current period day 05-10, previous period is the 6 days before day 05.
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  const prev = previousRange(d1, d2);
  const paidInvoice = (overrides) => addInvoice({
    clinic: w.clinicA, patient: w.asha.user, doctor: w.meera.doctor, total: 5000, status: 'paid', balanceDue: 0, amountPaid: 5000, ...overrides,
  });
  const invA = await paidInvoice();
  const invB = await paidInvoice({ doctor: w.arjun.doctor });
  const invPrev = await paidInvoice();
  const invPrev2 = await paidInvoice({ doctor: w.arjun.doctor });

  await addPayment({ invoice: invA, amount: 1000, method: 'upi', paidAt: instantAt(d1) });
  await addPayment({ invoice: invB, amount: 500, method: 'cash', paidAt: instantAt(d2) });
  await addPayment({
    invoice: invA, amount: 200, method: 'upi', status: 'refunded', paidAt: instantAt(monthDate(-2, 20)), refundedAt: instantAt(d2),
  });
  await addPayment({ invoice: invPrev, amount: 800, method: 'upi', paidAt: instantAt(prev.from) });
  await addPayment({
    invoice: invPrev2, amount: 100, method: 'cash', status: 'refunded', paidAt: instantAt(monthDate(-2, 20)), refundedAt: instantAt(prev.to),
  });

  const res = await ask('orgAdminA', {
    question: 'Compare revenue with the previous period',
    range: { from: d1, to: d2 },
  });
  expect(res.status).toBe(200);
  const data = res.body.data;
  expect(data.intent).toBe('revenue_comparison');
  expect(data.operation).toBe('revenue_comparison');
  expect(data.defaultedRange).toBe(false);
  expect(data.range).toEqual({
    from: d1, to: d2,
    label: `${formatDateLabel(d1)} – ${formatDateLabel(d2)}`,
    preset: 'custom', timezone: 'UTC+05:30',
  });
  expect(data.rangeComparison).toEqual({
    from: prev.from,
    to: prev.to,
    label: `${formatDateLabel(prev.from)} – ${formatDateLabel(prev.to)}`,
    preset: 'previous_period',
    timezone: 'UTC+05:30',
  });

  const stats = Object.fromEntries(data.metrics.map((item) => [item.key, item.value]));
  expect(stats).toMatchObject({
    netReceived: 1300, collected: 1500, refunded: 200, previousNet: 700, pending: 0,
  });
  // (1300 - 700) / 700 = 85.714 -> 85.7 ; (1500 - 800) / 800 = 87.5 ; (200 - 100) / 100 = 100
  expect(metric(data, 'netReceived').deltaPct).toBe(85.7);
  expect(metric(data, 'netReceived').deltaLabel).toBe('vs previous period');
  expect(metric(data, 'collected').deltaPct).toBe(87.5);
  expect(metric(data, 'refunded').deltaPct).toBe(100);
  expect(metric(data, 'previousNet').hint).toBe(`${formatDateLabel(prev.from)} to ${formatDateLabel(prev.to)}`);
  expect(data.reply).toContain('₹1,300');
  expect(data.reply).toContain('₹700');
  expect(data.reply).toContain('(+85.7%)');
  expect(data.reply).toContain('pending amounts are never counted as received');

  const rows = Object.fromEntries(data.table.rows.map((row) => [row.metric, row]));
  expect(rows['Net revenue received']).toMatchObject({ current: 1300, previous: 700, change: '+85.7%' });
  expect(rows['Payments collected']).toMatchObject({ current: 1500, previous: 800, change: '+87.5%' });
  expect(rows['Refunds issued']).toMatchObject({ current: 200, previous: 100, change: '+100%' });
  expect(rows['UPI net']).toMatchObject({ current: 800, previous: 800, change: '+0%' });
  expect(rows['Pending invoice balance (current)']).toMatchObject({ current: 0, previous: 0, change: '—' });
  expect(data.chart.type).toBe('bar');
  expect(data.chart.series[0].data).toEqual([1300, 1500, 200, 800]);
  expect(data.chart.series[1].data).toEqual([700, 800, 100, 800]);
  expect(data.chart.series[1].name).toBe('Previous period');
  expect(data.definitions.map((item) => item.key)).toEqual([
    'revenueNet', 'revenueCollected', 'revenueRefunded', 'pendingPayments',
  ]);
  expect(data.notes).toContain('The comparison period is the same number of days immediately before the selected period.');

  // Monthly revenue trend (defaults to the last 6 months). Reset fixtures so the earlier
  // comparison-period payments do not bleed into the rolling 6-month window.
  await h.resetDb();
  w = await buildWorld();
  const m0 = startOfMonth(today());
  const key = (offset) => shiftMonth(m0, offset).slice(0, 7);
  const dateOf = (offset) => `${key(offset)}-10`;
  const invT0 = await paidInvoice({ clinic: w.clinicB, doctor: w.nisha.doctor, patient: w.sneha.user });
  const invT1 = await paidInvoice({ clinic: w.clinicB, doctor: w.nisha.doctor, patient: w.sneha.user });
  const invT2 = await paidInvoice({ clinic: w.clinicB, doctor: w.nisha.doctor, patient: w.sneha.user });
  // two months back: 500 collected - 100 refunded = 400 net
  await addPayment({ invoice: invT0, amount: 500, method: 'upi', paidAt: instantAt(dateOf(-2)) });
  await addPayment({
    invoice: invT0, amount: 100, method: 'cash', status: 'refunded', paidAt: instantAt(dateOf(-4)), refundedAt: instantAt(dateOf(-2)),
  });
  // previous month: 800 net
  await addPayment({ invoice: invT1, amount: 800, method: 'upi', paidAt: instantAt(dateOf(-1)) });
  // current month: 1000 + 300 = 1300 net
  await addPayment({ invoice: invT2, amount: 1000, method: 'upi', paidAt: instantAt(dateOf(0)) });
  await addPayment({ invoice: invT2, amount: 300, method: 'cash', paidAt: instantAt(dateOf(0)) });

  const trend = await ask('admin', { question: 'Monthly revenue trend for the last 6 months' });
  expect(trend.status).toBe(200);
  const t = trend.body.data;
  expect(t.intent).toBe('revenue_monthly_trend');
  expect(t.operation).toBe('revenue_monthly_trend');
  expect(t.range.preset).toBe('last_6_months');
  expect(t.range.from).toBe(`${key(-5)}-01`);
  expect(t.range.to).toBe(presetRange('last_6_months').to);
  expect(t.defaultedRange).toBe(false);

  expect(Object.fromEntries(t.metrics.map((item) => [item.key, item.value]))).toEqual({
    netReceived: 2500, collected: 2600, refunded: 100, bestMonthNet: 1300, latestMonthNet: 1300,
  });
  expect(metric(t, 'bestMonthNet').hint).toBe(monthLabel(key(0)));
  expect(metric(t, 'latestMonthNet').hint).toBe(monthLabel(key(0)));
  expect(t.table.rows).toHaveLength(6);
  expect(t.table.rows.map((row) => row.month)).toEqual([-5, -4, -3, -2, -1, 0].map((offset) => monthLabel(key(offset))));
  expect(t.table.rows.slice(-3)).toEqual([
    { month: monthLabel(key(-2)), collected: 500, refunded: 100, net: 400 },
    { month: monthLabel(key(-1)), collected: 800, refunded: 0, net: 800 },
    { month: monthLabel(key(0)), collected: 1300, refunded: 0, net: 1300 },
  ]);
  expect(t.chart.type).toBe('line');
  expect(t.chart.title).toBe('Monthly revenue');
  expect(t.chart.series[0].data).toEqual([0, 0, 0, 400, 800, 1300]);
  expect(t.chart.series[1].data).toEqual([0, 0, 0, 500, 800, 1300]);
  expect(t.reply).toContain('₹2,600 collected, ₹100 refunded and ₹2,500 net received in total');
  expect(t.reply).toContain(`The strongest month was ${monthLabel(key(0))} with ₹1,300 net`);
  expect(t.reply).toContain(`The latest month, ${monthLabel(key(0))}, had ₹1,300 net (₹1,300 collected minus ₹0 refunded)`);
  expect(t.definitions.map((item) => item.key)).toEqual(['revenueNet', 'revenueCollected', 'revenueRefunded']);
});

/* --------------------------------- doctors --------------------------------- */

test('doctor analytics rank real completed and cancelled workloads, count active doctors and show specialization demand', async () => {
  // Kabir Singh's doctor profile is inactive (login stays active), so he is not an active doctor.
  await Doctor.updateOne({ _id: w.kabir.doctor._id }, { $set: { isActive: false } });
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  const d3 = inMonth(12);
  const rows = [
    [w.asha.user, w.meera.doctor, w.clinicA, d1, 'completed'],
    [w.asha.user, w.meera.doctor, w.clinicA, d2, 'completed'],
    [w.ravi.user, w.meera.doctor, w.clinicA, d3, 'cancelled'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, d1, 'completed'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, d1, 'cancelled'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, d2, 'cancelled'],
    [w.sneha.user, w.nisha.doctor, w.clinicB, d1, 'completed'],
    [w.sneha.user, w.vikram.doctor, w.clinicB, d1, 'cancelled'],
    [w.sneha.user, w.vikram.doctor, w.clinicB, d2, 'cancelled'],
    [w.sneha.user, w.vikram.doctor, w.clinicB, d3, 'cancelled'],
    // Pending organization: always excluded.
    [w.asha.user, w.pendingDoc.doctor, w.orgPending.clinic, d1, 'completed'],
  ];
  for (const [patient, doctor, clinic, date, status] of rows) {
    await addAppointment({ patient, doctor, clinic, date, time: '10:00', status });
  }

  // Org admin: performance across the 3 Sunrise doctors only.
  const perf = await ask('orgAdminA', { question: 'Which doctor completed the most appointments?' });
  expect(perf.status).toBe(200);
  const p = perf.body.data;
  expect(p.intent).toBe('doctors_performance');
  expect(p.operation).toBe('doctors_performance');
  expect(Object.fromEntries(p.metrics.map((item) => [item.key, item.value]))).toEqual({
    totalAppointments: 6, completed: 3, mostCompleted: 2, highestWorkload: 3, activeDoctors: 2, totalDoctors: 3,
  });
  expect(metric(p, 'mostCompleted').hint).toBe('Dr. Meera Sharma (Dermatology)');
  expect(metric(p, 'highestWorkload').hint).toBe('Dr. Meera Sharma');
  expect(p.table.rows.map((row) => row.doctor)).toEqual(['Dr. Meera Sharma', 'Dr. Arjun Rao', 'Dr. Kabir Singh']);
  expect(p.table.rows[0]).toMatchObject({
    specialization: 'Dermatology', organization: 'Sunrise Hospital', total: 3, completed: 2, cancelled: 1, completionRate: 66.7,
  });
  expect(p.chart.labels).toEqual(['Dr. Meera Sharma', 'Dr. Arjun Rao', 'Dr. Kabir Singh']);
  expect(p.chart.series[0].data).toEqual([2, 1, 0]);
  expect(p.reply).toContain('Dr. Meera Sharma (Dermatology) completed the most appointments: 2 of 3');
  expect(p.reply).toContain('In total, 3 doctors handled 6 appointments, completing 3 and cancelling 3. 2 of 3 doctors are currently active.');
  expect(p.definitions.map((item) => item.key)).toEqual(['completed', 'cancelled', 'completionRate', 'activeDoctor']);
  expect(p.notes.join(' ')).toMatch(/Workload is the total number of appointments/);
  expect(JSON.stringify(p)).not.toContain('Lifeline');
  expect(JSON.stringify(p)).not.toContain('Pending Care');
  expect(JSON.stringify(p)).not.toContain('Nisha');

  // Super admin: all approved organizations (pending org still excluded), active doctors 4 of 5.
  const adminPerf = await ask('admin', { question: 'Which doctor completed the most appointments?' });
  expect(adminPerf.status).toBe(200);
  expect(Object.fromEntries(adminPerf.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    totalAppointments: 10, completed: 4, mostCompleted: 2, highestWorkload: 3, activeDoctors: 4, totalDoctors: 5,
  });
  expect(adminPerf.body.data.table.rows).toHaveLength(5);
  expect(JSON.stringify(adminPerf.body.data)).not.toContain('Pending Care');

  // Most cancelled: Vikram has 3 of 3 cancelled across the platform; Kabir leads Sunrise with 2.
  const cancelled = await ask('admin', { question: 'Which doctor has the most cancelled appointments?' });
  expect(cancelled.status).toBe(200);
  const c = cancelled.body.data;
  expect(c.intent).toBe('doctors_most_cancelled');
  expect(Object.fromEntries(c.metrics.map((item) => [item.key, item.value]))).toEqual({
    mostCancelled: 3, totalCancelled: 6, totalAppointments: 10, doctorsWithCancellations: 3,
  });
  expect(metric(c, 'mostCancelled').hint).toBe('Dr. Vikram Desai');
  expect(c.table.rows.map((row) => row.doctor).slice(0, 3)).toEqual(['Dr. Vikram Desai', 'Dr. Kabir Singh', 'Dr. Meera Sharma']);
  expect(c.table.rows[0]).toMatchObject({
    specialization: 'Orthopaedics', organization: 'Lifeline Clinic', cancelled: 3, total: 3, cancellationRate: 100,
  });
  expect(c.reply).toContain('Dr. Vikram Desai (Orthopaedics) had the most cancelled appointments: 3 out of 3 (100%)');
  expect(c.reply).toContain('Across all 5 doctors there were 6 cancelled appointments');
  expect(c.chart.labels[0]).toBe('Dr. Vikram Desai');
  expect(c.chart.series[0].data[0]).toBe(3);
  expect(c.definitions.map((item) => item.key)).toEqual(['cancelled', 'cancellationRate']);

  const orgCancelled = await ask('orgAdminA', { question: 'Which doctor has the most cancelled appointments?' });
  expect(orgCancelled.status).toBe(200);
  expect(Object.fromEntries(orgCancelled.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    mostCancelled: 2, totalCancelled: 3, totalAppointments: 6, doctorsWithCancellations: 2,
  });
  expect(metric(orgCancelled.body.data, 'mostCancelled').hint).toBe('Dr. Kabir Singh');
  expect(orgCancelled.body.data.reply).toMatch(/Next was Dr\. Meera Sharma with 1/);
  expect(JSON.stringify(orgCancelled.body.data)).not.toContain('Lifeline');

  // Active doctors: current headcount with an explanation of inactive profiles.
  const active = await ask('orgAdminA', { question: 'How many active doctors do we have?' });
  expect(active.status).toBe(200);
  const a = active.body.data;
  expect(a.intent).toBe('doctors_active_count');
  expect(Object.fromEntries(a.metrics.map((item) => [item.key, item.value]))).toEqual({
    activeDoctors: 2, totalDoctors: 3, inactiveDoctors: 1, activeSpecializations: 2,
  });
  expect(a.reply).toContain('Sunrise Hospital has 2 active doctors out of 3 doctor profiles');
  expect(a.reply).toContain('Inactive: Dr. Kabir Singh (General Medicine)');
  expect(a.notes).toContain('This is the current headcount; it does not change with the reporting date range.');
  expect(a.table.rows).toHaveLength(3);
  expect(a.table.rows.find((row) => row.specialization === 'General Medicine')).toMatchObject({ active: 0, total: 1 });
  expect(a.table.rows[0].active).toBeGreaterThanOrEqual(a.table.rows[2].active);
  expect(JSON.stringify(a)).not.toContain('Lifeline');
  expect(JSON.stringify(a)).not.toContain('Pending Care');

  const adminActive = await ask('admin', { question: 'How many active doctors do we have?' });
  expect(adminActive.status).toBe(200);
  expect(Object.fromEntries(adminActive.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    activeDoctors: 4, totalDoctors: 5, inactiveDoctors: 1, activeSpecializations: 3,
  });
  expect(adminActive.body.data.table.rows).toHaveLength(4);

  // Specialization demand: 10 in-scope appointments; Dermatology leads with 4 (3 completed, 3 patients).
  const demand = await ask('admin', { question: 'Which specialization is in highest demand for appointments?' });
  expect(demand.status).toBe(200);
  const dm = demand.body.data;
  expect(dm.intent).toBe('appointments_by_specialization');
  expect(dm.operation).toBe('appointments_by_specialization');
  expect(Object.fromEntries(dm.metrics.map((item) => [item.key, item.value]))).toEqual({
    topAppointments: 4, topCompleted: 3, totalAppointments: 10, specializations: 4,
  });
  expect(metric(dm, 'topAppointments').hint).toBe('Dermatology');
  expect(dm.table.rows.map((row) => row.specialization)).toEqual(['Dermatology', 'Orthopaedics', 'General Medicine', 'Cardiology']);
  expect(dm.table.rows[0]).toMatchObject({
    appointments: 4, completed: 3, completionRate: 75, uniquePatients: 3, revenue: 0,
  });
  expect(dm.table.rows[1]).toMatchObject({ appointments: 3, completed: 0, completionRate: 0, uniquePatients: 1 });
  expect(dm.chart.labels).toEqual(['Dermatology', 'Orthopaedics', 'General Medicine', 'Cardiology']);
  expect(dm.chart.series.map((series) => series.data)).toEqual([[4, 3, 2, 1], [3, 0, 0, 1]]);
  expect(dm.reply).toContain('the specialization in highest demand was Dermatology with 4 appointments (40% of all 10 appointments), including 3 completed and 3 unique patients. Next was Orthopaedics with 3 appointments.');
  expect(dm.definitions.map((item) => item.key)).toEqual(['completed', 'completionRate', 'appointmentsByClinicDate']);
  expect(JSON.stringify(dm)).not.toContain('Pending Care');
});

/* -------------------------------- patients --------------------------------- */

test('patient analytics distinguishes unique visited, booked, returning and newly registered patients', async () => {
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  const prevDay = shiftDate(d1, -1); // day 04, before the custom range but in the same month

  await setCreatedAt(w.asha.user, inMonth(2));
  await setCreatedAt(w.ravi.user, inMonth(6)); // inside custom range day 05-10
  await setCreatedAt(w.kiran.user, monthDate(-1, 15));
  await setCreatedAt(w.sneha.user, inMonth(7)); // inside custom range, org B

  const rows = [
    // Asha completed a visit before the range, then twice inside it -> returning patient.
    [w.asha.user, w.meera.doctor, w.clinicA, prevDay, '10:00', 'completed'],
    [w.asha.user, w.meera.doctor, w.clinicA, d1, '10:00', 'completed'],
    [w.asha.user, w.meera.doctor, w.clinicA, d2, '10:00', 'completed'],
    // Ravi completed first visit inside the range (Dermatology + Cardiology) -> first-time visitor.
    [w.ravi.user, w.meera.doctor, w.clinicA, d1, '11:00', 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, d2, '11:00', 'completed'],
    // Kiran only booked, never completed in the range -> booked patient, not a visited patient.
    [w.kiran.user, w.kabir.doctor, w.clinicA, d1, '12:00', 'booked'],
    // Org B patient, excluded from the org admin view.
    [w.sneha.user, w.nisha.doctor, w.clinicB, d1, '10:00', 'completed'],
  ];
  for (const [patient, doctor, clinic, date, time, status] of rows) {
    await addAppointment({ patient, doctor, clinic, date, time, status });
  }

  const org = await ask('orgAdminA', { question: 'How many unique patients visited?', range: { from: d1, to: d2 } });
  expect(org.status).toBe(200);
  const data = org.body.data;
  expect(data.intent).toBe('patients_summary');
  expect(data.operation).toBe('patients_summary');
  expect(data.defaultedRange).toBe(false);
  expect(data.range).toMatchObject({ from: d1, to: d2, preset: 'custom', timezone: 'UTC+05:30' });
  expect(Object.fromEntries(data.metrics.map((item) => [item.key, item.value]))).toEqual({
    uniqueVisited: 2, bookedPatients: 3, registeredNew: 1, returningPatients: 1, firstTimePatients: 1,
  });
  expect(data.reply).toContain('2 unique patients had at least one completed visit');
  expect(data.reply).toContain('3 distinct patients had any appointment booked');
  expect(data.reply).toContain('1 new patient account');
  expect(data.reply).toContain(`${formatDateLabel(d1)} to ${formatDateLabel(d2)}`);
  expect(data.table.rows.map((row) => row.measure)).toEqual([
    'Unique visited', 'Booked patients', 'New registrations', 'Returning patients', 'First-time visitors',
  ]);
  expect(data.chart.type).toBe('bar');
  expect(data.chart.series[0].data).toEqual([2, 3, 1, 1]);
  expect(data.definitions.map((item) => item.key)).toEqual([
    'uniqueVisitedPatients', 'bookedPatients', 'registeredNew', 'returningPatients',
  ]);
  expect(data.notes).toContain('New registrations count patient accounts linked to this organization.');
  expect(JSON.stringify(data)).not.toContain('Lifeline');

  // Super admin sees both organizations: 3 visited, 4 booked, 2 registered (Ravi + Sneha).
  const admin = await ask('admin', { question: 'How many unique patients visited?', range: { from: d1, to: d2 } });
  expect(admin.status).toBe(200);
  expect(Object.fromEntries(admin.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    uniqueVisited: 3, bookedPatients: 4, registeredNew: 2, returningPatients: 1, firstTimePatients: 2,
  });
  expect(admin.body.data.notes).toContain('When looking at all organizations, new registrations count patient accounts created anywhere in the platform; booked and visited patients are distinct patients with appointments in any organization.');
  expect(JSON.stringify(admin.body.data)).not.toContain('Pending Care');

  // Default "this month": registrations include Asha (day 02) and Ravi (day 06); Asha's first completed
  // visit is inside this month so she is not counted as returning for the month.
  const monthly = await ask('orgAdminA', { question: 'Show patient registrations' });
  expect(monthly.status).toBe(200);
  expect(monthly.body.data.intent).toBe('patients_summary');
  expect(monthly.body.data.defaultedRange).toBe(true);
  expect(monthly.body.data.range.preset).toBe('this_month');
  expect(monthly.body.data.notes[0]).toMatch(/No date range was mentioned, so I used this month/);
  expect(Object.fromEntries(monthly.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    uniqueVisited: 2, bookedPatients: 3, registeredNew: 2, returningPatients: 0, firstTimePatients: 2,
  });

  const adminMonthly = await ask('admin', { question: 'Show patient registrations' });
  expect(adminMonthly.status).toBe(200);
  expect(Object.fromEntries(adminMonthly.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    uniqueVisited: 3, bookedPatients: 4, registeredNew: 3, returningPatients: 0, firstTimePatients: 3,
  });

  // Demand days: day 05 has 3 appointments (Asha, Ravi, Kiran) and day 10 has 2 (Asha, Ravi).
  const demand = await ask('orgAdminA', { question: 'Which day is busiest for patients?', range: { from: d1, to: d2 } });
  expect(demand.status).toBe(200);
  const dd = demand.body.data;
  expect(dd.intent).toBe('patients_demand_days');
  expect(dd.operation).toBe('patients_demand_days');
  expect(Object.fromEntries(dd.metrics.map((item) => [item.key, item.value]))).toEqual({
    topWeekdayTotal: 3, topWeekdayAvg: 3, peakDateTotal: 3, daysWithAppointments: 2,
  });
  expect(metric(dd, 'topWeekdayTotal').hint).toBe(weekday(d1));
  expect(metric(dd, 'peakDateTotal').hint).toBe(`${formatDateLabel(d1)} (${weekday(d1)})`);
  expect(dd.table.rows[0]).toMatchObject({
    weekday: weekday(d1), days: 1, total: 3, avgTotal: 3, completed: 2, avgPatients: 3,
  });
  expect(dd.table.rows[1]).toMatchObject({
    weekday: weekday(d2), days: 1, total: 2, avgTotal: 2, completed: 2, avgPatients: 2,
  });
  expect(dd.chart.labels).toEqual([weekday(d1), weekday(d2)]);
  expect(dd.chart.series.map((series) => series.data)).toEqual([[3, 2], [2, 2]]);
  expect(dd.reply).toContain(`${weekday(d1)} is the busiest day of the week: 3 appointments across 1 ${weekday(d1)}`);
  expect(dd.notes.join(' ')).toMatch(/Weekday totals sum each clinic-local date/);
  expect(JSON.stringify(dd)).not.toContain('Lifeline');

  // Patients by department: a patient seen in two departments counts in each.
  const dept = await ask('orgAdminA', { question: 'Patients by department', range: { from: d1, to: d2 } });
  expect(dept.status).toBe(200);
  const pd = dept.body.data;
  expect(pd.intent).toBe('patients_by_department');
  expect(pd.operation).toBe('patients_by_department');
  expect(Object.fromEntries(pd.metrics.map((item) => [item.key, item.value]))).toEqual({
    topDepartmentPatients: 2, topDepartmentAppointments: 3, departments: 3, totalAppointments: 5,
  });
  expect(metric(pd, 'topDepartmentPatients').hint).toBe('Dermatology');
  expect(pd.table.rows[0]).toMatchObject({
    specialization: 'Dermatology', uniquePatients: 2, appointments: 3, completed: 3, completionRate: 100,
  });
  expect(pd.table.rows).toHaveLength(3);
  expect(pd.chart.labels[0]).toBe('Dermatology');
  expect(pd.chart.series[0].data[0]).toBe(2);
  expect(pd.reply).toContain('Dermatology saw the most patients: 2 unique patients across 3 appointments (3 completed)');
  expect(pd.reply).toMatch(/a patient seen in two departments is counted once in each department/i);
  expect(pd.definitions.map((item) => item.key)).toEqual(['uniqueVisitedPatients', 'bookedPatients']);
  expect(JSON.stringify(pd)).not.toContain('Lifeline');
});

test('monthly patient growth reports new registrations by creation month with real deltas', async () => {
  await setCreatedAt(w.asha.user, inMonth(2));
  await setCreatedAt(w.ravi.user, inMonth(3));
  await setCreatedAt(w.kiran.user, monthDate(-1, 10));
  await setCreatedAt(w.sneha.user, inMonth(4));

  const rows = [
    [w.asha.user, w.meera.doctor, w.clinicA, inMonth(2), 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, inMonth(3), 'completed'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, monthDate(-1, 10), 'completed'],
    [w.sneha.user, w.nisha.doctor, w.clinicB, inMonth(4), 'completed'],
  ];
  for (const [patient, doctor, clinic, date, status] of rows) {
    await addAppointment({ patient, doctor, clinic, date, time: '10:00', status });
  }

  const key = (offset) => shiftMonth(startOfMonth(today()), offset).slice(0, 7);
  const org = await ask('orgAdminA', { question: 'Monthly new patient registrations' });
  expect(org.status).toBe(200);
  const data = org.body.data;
  expect(data.intent).toBe('patients_monthly_growth');
  expect(data.operation).toBe('patients_monthly_growth');
  expect(data.defaultedRange).toBe(true);
  expect(data.range.preset).toBe('last_6_months');
  expect(data.range.from).toBe(`${key(-5)}-01`);
  expect(data.notes[0]).toMatch(/No date range was mentioned, so I used the last 6 months/);

  const stats = Object.fromEntries(data.metrics.map((item) => [item.key, item.value]));
  expect(stats).toEqual({
    newRegistrations: 3, latestMonthNew: 2, bestMonthNew: 2, uniqueVisited: 3, returningPatients: 0,
  });
  expect(metric(data, 'latestMonthNew').deltaPct).toBe(100);
  expect(metric(data, 'latestMonthNew').deltaLabel).toBe(`vs ${monthLabel(key(-1))}`);
  expect(metric(data, 'bestMonthNew').hint).toBe(monthLabel(key(0)));

  expect(data.table.rows).toHaveLength(6);
  expect(data.table.rows.map((row) => row.month)).toEqual([-5, -4, -3, -2, -1, 0].map((offset) => monthLabel(key(offset))));
  expect(data.table.rows.slice(-2)).toEqual([
    { month: monthLabel(key(-1)), newPatients: 1, totalAppointments: 1, completed: 1 },
    { month: monthLabel(key(0)), newPatients: 2, totalAppointments: 2, completed: 2 },
  ]);
  expect(data.chart.type).toBe('line');
  expect(data.chart.title).toBe('New patient registrations per month');
  expect(data.chart.series[0].data).toEqual([0, 0, 0, 0, 1, 2]);
  expect(data.chart.series[1].data).toEqual([0, 0, 0, 0, 1, 2]);
  expect(data.reply).toContain('3 new patient accounts registered across 6 months');
  expect(data.reply).toContain(`In ${monthLabel(key(0))}, 2 patients registered, compared with 1 in ${monthLabel(key(-1))} (+100%)`);
  expect(data.reply).toContain(`The strongest month was ${monthLabel(key(0))} with 2 registrations`);
  expect(data.definitions.map((item) => item.key)).toEqual(['registeredNew', 'uniqueVisitedPatients', 'returningPatients']);
  expect(data.notes.join(' ')).toMatch(/Registrations count patient accounts by creation date/);
  expect(JSON.stringify(data)).not.toContain('Lifeline');

  // Super admin also counts the Lifeline patient registered in the current month.
  const admin = await ask('admin', { question: 'Monthly new patient registrations' });
  expect(admin.status).toBe(200);
  expect(Object.fromEntries(admin.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    newRegistrations: 4, latestMonthNew: 3, bestMonthNew: 3, uniqueVisited: 4, returningPatients: 0,
  });
  expect(metric(admin.body.data, 'latestMonthNew').deltaPct).toBe(200);
  expect(admin.body.data.table.rows[5]).toMatchObject({ month: monthLabel(key(0)), newPatients: 3 });
  expect(admin.body.data.chart.series[0].data).toEqual([0, 0, 0, 0, 1, 3]);
  expect(admin.body.data.reply).toContain('4 new patient accounts registered across 6 months');
  expect(JSON.stringify(admin.body.data)).not.toContain('Pending Care');
});

/* ----------------------- time-based appointment analytics ------------------ */

test('appointments today and tomorrow use clinic-local dates and real day statistics', async () => {
  const todayDate = h.dateIn(0);
  const tomorrow = h.dateIn(1);
  const rows = [
    [w.asha.user, w.meera.doctor, w.clinicA, todayDate, '09:00', 'completed'],
    [w.kiran.user, w.meera.doctor, w.clinicA, todayDate, '11:00', 'booked'],
    [w.sneha.user, w.nisha.doctor, w.clinicB, todayDate, '10:00', 'cancelled'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, tomorrow, '10:00', 'booked'],
  ];
  for (const [patient, doctor, clinic, date, time, status] of rows) {
    await addAppointment({ patient, doctor, clinic, date, time, status });
  }

  const todayRes = await ask('orgAdminA', { question: 'Appointments today' });
  expect(todayRes.status).toBe(200);
  const t = todayRes.body.data;
  expect(t.intent).toBe('appointments_today');
  expect(t.operation).toBe('appointments_today');
  expect(t.defaultedRange).toBe(false);
  expect(t.range).toEqual({
    from: todayDate, to: todayDate, label: 'Today', preset: 'today', timezone: 'UTC+05:30',
  });
  expect(Object.fromEntries(t.metrics.map((item) => [item.key, item.value]))).toEqual({
    total: 2, booked: 1, completed: 1, cancelled: 0, noShow: 0, created: 3,
  });
  expect(t.reply).toContain(`Today (${formatDateLabel(todayDate)}) for Sunrise Hospital, 2 appointments are scheduled`);
  expect(t.reply).toContain(`3 appointments were created (booked) on ${formatDateLabel(todayDate)}`);
  expect(t.table.rows.map((row) => row.status)).toEqual(['Booked', 'Checked in', 'In progress', 'Completed', 'Cancelled', 'No show']);
  expect(t.table.rows.map((row) => row.count)).toEqual([1, 0, 0, 1, 0, 0]);
  expect(t.chart.type).toBe('bar');
  expect(t.chart.labels).toEqual(['Booked', 'Checked in', 'In progress', 'Completed', 'Cancelled', 'No show']);
  expect(t.chart.series[0].data).toEqual([1, 0, 0, 1, 0, 0]);
  expect(t.definitions.map((item) => item.key)).toEqual(['completed', 'cancelled', 'appointmentsByClinicDate']);
  expect(JSON.stringify(t)).not.toContain('Lifeline');
  expect(JSON.stringify(t)).not.toContain('Pending Care');

  const adminToday = await ask('admin', { question: 'Appointments today' });
  expect(adminToday.status).toBe(200);
  expect(Object.fromEntries(adminToday.body.data.metrics.map((item) => [item.key, item.value]))).toEqual({
    total: 3, booked: 1, completed: 1, cancelled: 1, noShow: 0, created: 4,
  });

  const tomorrowRes = await ask('orgAdminA', { question: 'Appointments tomorrow' });
  expect(tomorrowRes.status).toBe(200);
  const tm = tomorrowRes.body.data;
  expect(tm.intent).toBe('appointments_tomorrow');
  expect(tm.operation).toBe('appointments_tomorrow');
  expect(tm.range).toEqual({
    from: tomorrow, to: tomorrow, label: 'Tomorrow', preset: 'tomorrow', timezone: 'UTC+05:30',
  });
  expect(Object.fromEntries(tm.metrics.map((item) => [item.key, item.value]))).toEqual({
    total: 1, booked: 1, completed: 0, cancelled: 0, noShow: 0, created: 0,
  });
  expect(tm.reply).toContain(`Tomorrow (${formatDateLabel(tomorrow)}) for Sunrise Hospital, 1 appointments are scheduled`);
  expect(tm.table.rows.map((row) => row.count)).toEqual([1, 0, 0, 0, 0, 0]);
});

test('appointment comparison, peak day, peak month and monthly trend use real counts', async () => {
  // ---- comparison (custom range day 05-10 vs the 6 days before day 05) ----
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  const prev = previousRange(d1, d2);
  const comparisonRows = [
    [w.asha.user, w.meera.doctor, w.clinicA, d1, 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, d1, 'completed'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, d2, 'cancelled'],
    [w.kiran.user, w.meera.doctor, w.clinicA, d2, 'booked'],
    [w.asha.user, w.meera.doctor, w.clinicA, prev.from, 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, prev.from, 'cancelled'],
  ];
  for (const [patient, doctor, clinic, date, status] of comparisonRows) {
    await addAppointment({ patient, doctor, clinic, date, time: '10:00', status });
  }

  const cmp = await ask('orgAdminA', {
    question: 'Compare appointments with the previous period',
    range: { from: d1, to: d2 },
  });
  expect(cmp.status).toBe(200);
  const c = cmp.body.data;
  expect(c.intent).toBe('appointments_comparison');
  expect(c.operation).toBe('appointments_comparison');
  expect(c.defaultedRange).toBe(false);
  expect(c.range).toEqual({
    from: d1, to: d2,
    label: `${formatDateLabel(d1)} – ${formatDateLabel(d2)}`,
    preset: 'custom', timezone: 'UTC+05:30',
  });
  expect(c.rangeComparison).toEqual({
    from: prev.from,
    to: prev.to,
    label: `${formatDateLabel(prev.from)} – ${formatDateLabel(prev.to)}`,
    preset: 'previous_period',
    timezone: 'UTC+05:30',
  });
  expect(c.comparisonRange).toEqual(c.rangeComparison);

  const stats = Object.fromEntries(c.metrics.map((item) => [item.key, item.value]));
  expect(stats).toMatchObject({
    total: 4, completed: 2, cancelled: 1, completionRate: 50, cancellationRate: 25,
  });
  expect(metric(c, 'total').deltaPct).toBe(100);
  expect(metric(c, 'completed').deltaPct).toBe(100);
  expect(metric(c, 'cancelled').deltaPct).toBe(0);
  expect(metric(c, 'completionRate').hint).toBe('Previous period: 50%');
  expect(metric(c, 'cancellationRate').hint).toBe('Previous period: 50%');

  expect(c.table.rows.map((row) => row.metric)).toEqual([
    'All appointments', 'Completed', 'Cancelled', 'No-show', 'Completion rate', 'Cancellation rate',
  ]);
  expect(c.table.rows[0]).toMatchObject({ current: 4, previous: 2, change: '+100%' });
  expect(c.table.rows[1]).toMatchObject({ current: 2, previous: 1, change: '+100%' });
  expect(c.table.rows[2]).toMatchObject({ current: 1, previous: 1, change: '+0%' });
  expect(c.table.rows[3]).toMatchObject({ current: 0, previous: 0, change: '—' });
  expect(c.table.rows[4]).toMatchObject({ current: 50, previous: 50, change: '0 pts' });
  expect(c.table.rows[5]).toMatchObject({ current: 25, previous: 50, change: '-25 pts' });
  expect(c.chart.type).toBe('bar');
  expect(c.chart.labels).toEqual(['All appointments', 'Completed', 'Cancelled', 'No-show']);
  expect(c.chart.series[0].data).toEqual([4, 2, 1, 0]);
  expect(c.chart.series[1]).toMatchObject({ name: 'Previous period', data: [2, 1, 1, 0] });
  expect(c.reply).toContain('all appointments increased from 2 to 4 (+100%)');
  expect(c.reply).toContain('completed appointments increased from 1 to 2 (+100%)');
  expect(c.reply).toContain('cancelled appointments was unchanged at 1');
  expect(c.reply).toContain('Completion rate: 50% now vs 50% in the previous period; cancellation rate: 25% vs 50%');
  expect(c.definitions.map((item) => item.key)).toEqual(['completed', 'cancelled', 'completionRate', 'cancellationRate']);
  expect(c.notes).toContain('The comparison period is the same number of days immediately before the selected period.');

  // ---- peak day / peak month / monthly trend (fresh data set) ----
  await h.resetDb();
  w = await buildWorld();

  const m0 = startOfMonth(today());
  const curDay1 = inMonth(5);
  const curDay2 = inMonth(6);
  const prevDay1 = monthDate(-1, 10);
  const prevDay2 = monthDate(-1, 11);
  const prevDay3 = monthDate(-1, 12);
  const twoBackDay = monthDate(-2, 10);

  const trendRows = [
    // current month: 4 total, 2 completed, 1 cancelled, 1 booked; day 06 has 3 appointments.
    [w.asha.user, w.meera.doctor, w.clinicA, curDay1, 'completed'],
    [w.ravi.user, w.meera.doctor, w.clinicA, curDay2, 'completed'],
    [w.asha.user, w.arjun.doctor, w.clinicA, curDay2, 'cancelled'],
    [w.kiran.user, w.meera.doctor, w.clinicA, curDay2, 'booked'],
    // previous month: 5 total, 3 completed, 1 cancelled, 1 booked.
    [w.asha.user, w.meera.doctor, w.clinicA, prevDay1, 'completed'],
    [w.ravi.user, w.arjun.doctor, w.clinicA, prevDay1, 'completed'],
    [w.kiran.user, w.kabir.doctor, w.clinicA, prevDay1, 'cancelled'],
    [w.asha.user, w.meera.doctor, w.clinicA, prevDay2, 'completed'],
    [w.ravi.user, w.meera.doctor, w.clinicA, prevDay3, 'booked'],
    // two months back: 2 total, 1 completed, 1 cancelled.
    [w.kiran.user, w.kabir.doctor, w.clinicA, twoBackDay, 'completed'],
    [w.asha.user, w.meera.doctor, w.clinicA, twoBackDay, 'cancelled'],
  ];
  for (const [patient, doctor, clinic, date, status] of trendRows) {
    await addAppointment({ patient, doctor, clinic, date, time: '10:00', status });
  }

  // Peak day (defaults to this month): day 06 has 3 appointments vs day 05 with 1.
  const peakDay = await ask('admin', { question: 'Which day had the highest appointments?' });
  expect(peakDay.status).toBe(200);
  const pday = peakDay.body.data;
  expect(pday.intent).toBe('appointments_peak_day');
  expect(pday.operation).toBe('appointments_peak_day');
  expect(pday.defaultedRange).toBe(true);
  expect(pday.range.preset).toBe('this_month');
  expect(Object.fromEntries(pday.metrics.map((item) => [item.key, item.value]))).toEqual({
    peakDayTotal: 3, peakDayCompleted: 1, busiestWeekdayTotal: 3, daysWithAppointments: 2,
  });
  expect(metric(pday, 'peakDayTotal').hint).toBe(`${formatDateLabel(curDay2)} (${weekday(curDay2)})`);
  expect(metric(pday, 'busiestWeekdayTotal').hint).toBe(weekday(curDay2));
  expect(pday.table.rows).toEqual([
    { date: formatDateLabel(curDay2), weekday: weekday(curDay2), total: 3, completed: 1, cancelled: 1, uniquePatients: 3 },
    { date: formatDateLabel(curDay1), weekday: weekday(curDay1), total: 1, completed: 1, cancelled: 0, uniquePatients: 1 },
  ]);
  expect(pday.chart.type).toBe('bar');
  expect(pday.chart.labels).toHaveLength(2);
  expect(pday.chart.series.map((series) => series.data)).toEqual([[3, 1], [1, 1]]);
  expect(pday.reply).toContain(`the single busiest day was ${formatDateLabel(curDay2)} (${weekday(curDay2)}) with 3 appointments (1 completed, 1 cancelled, 3 unique patients)`);
  expect(pday.reply).toContain(`${weekday(curDay2)} had the highest total with 3 appointments over 1 day`);
  expect(pday.definitions.map((item) => item.key)).toEqual(['completed', 'cancelled', 'appointmentsByClinicDate']);
  expect(JSON.stringify(pday)).not.toContain('Pending Care');

  // Peak month (defaults to the last 12 months): previous month has 5 appointments and 3 completed.
  const peakMonth = await ask('admin', { question: 'Which month had the highest appointments?' });
  expect(peakMonth.status).toBe(200);
  const pm = peakMonth.body.data;
  expect(pm.intent).toBe('appointments_peak_month');
  expect(pm.operation).toBe('appointments_peak_month');
  expect(pm.defaultedRange).toBe(true);
  expect(pm.range.preset).toBe('last_12_months');
  expect(pm.notes[0]).toMatch(/No date range was mentioned, so I used the last 12 months/);
  expect(Object.fromEntries(pm.metrics.map((item) => [item.key, item.value]))).toEqual({
    peakMonthTotal: 5, peakMonthCompleted: 3, monthsWithData: 3, peakCompletedTotal: 3,
  });
  expect(metric(pm, 'peakMonthTotal').hint).toBe(monthLabel(prevDay1.slice(0, 7)));
  expect(pm.table.rows).toEqual([
    { month: monthLabel(prevDay1.slice(0, 7)), total: 5, completed: 3, cancelled: 1 },
    { month: monthLabel(curDay1.slice(0, 7)), total: 4, completed: 2, cancelled: 1 },
    { month: monthLabel(twoBackDay.slice(0, 7)), total: 2, completed: 1, cancelled: 1 },
  ]);
  expect(pm.chart.type).toBe('bar');
  expect(pm.chart.labels).toEqual([
    monthLabel(twoBackDay.slice(0, 7)), monthLabel(prevDay1.slice(0, 7)), monthLabel(curDay1.slice(0, 7)),
  ]);
  expect(pm.chart.series.map((series) => series.data)).toEqual([[2, 5, 4], [1, 3, 2]]);
  expect(pm.reply).toContain(`the month with the highest number of appointments was ${monthLabel(prevDay1.slice(0, 7))} with 5 appointments (3 completed, 1 cancelled)`);
  expect(pm.reply).toContain(`Monthly totals: ${monthLabel(twoBackDay.slice(0, 7))}: 2, ${monthLabel(prevDay1.slice(0, 7))}: 5, ${monthLabel(curDay1.slice(0, 7))}: 4.`);
  expect(pm.notes.join(' ')).not.toContain('Only one organization');

  // Monthly appointment trend: 6 month buckets; 11 total, 6 completed (54.5%), 3 cancelled.
  const trend = await ask('admin', { question: 'Monthly appointment trend for the last 6 months' });
  expect(trend.status).toBe(200);
  const tr = trend.body.data;
  expect(tr.intent).toBe('appointments_monthly_trend');
  expect(tr.operation).toBe('appointments_monthly_trend');
  expect(tr.defaultedRange).toBe(false);
  expect(tr.range.preset).toBe('last_6_months');
  expect(tr.range.from).toBe(`${shiftMonth(m0, -5).slice(0, 7)}-01`);
  expect(Object.fromEntries(tr.metrics.map((item) => [item.key, item.value]))).toEqual({
    total: 11, completed: 6, completionRate: 54.5, peakMonth: 5, avgPerMonth: 1.8,
  });
  expect(metric(tr, 'peakMonth').hint).toBe(monthLabel(prevDay1.slice(0, 7)));
  expect(tr.table.rows).toHaveLength(6);
  expect(tr.table.rows.slice(-3)).toEqual([
    {
      month: monthLabel(twoBackDay.slice(0, 7)), totalAppointments: 2, completed: 1, cancelled: 1, completionRate: 50,
    },
    {
      month: monthLabel(prevDay1.slice(0, 7)), totalAppointments: 5, completed: 3, cancelled: 1, completionRate: 60,
    },
    {
      month: monthLabel(curDay1.slice(0, 7)), totalAppointments: 4, completed: 2, cancelled: 1, completionRate: 50,
    },
  ]);
  expect(tr.chart.type).toBe('line');
  expect(tr.chart.title).toBe('Monthly appointments');
  expect(tr.chart.series.map((series) => series.name)).toEqual(['Appointments', 'Completed', 'Cancelled']);
  expect(tr.chart.series.map((series) => series.data)).toEqual([[0, 0, 0, 2, 5, 4], [0, 0, 0, 1, 3, 2], [0, 0, 0, 1, 1, 1]]);
  expect(tr.reply).toContain('11 appointments in total across 6 months, of which 6 were completed (54.5%) and 3 were cancelled');
  expect(tr.reply).toContain(`The highest month was ${monthLabel(prevDay1.slice(0, 7))} with 5 appointments`);
  expect(tr.definitions.map((item) => item.key)).toEqual(['completed', 'cancelled', 'completionRate', 'appointmentsByClinicDate']);
  expect(tr.notes).toContain('Monthly buckets use each appointment\'s clinic-local date.');
});

/* ------------------------- language, NL dates, fallback -------------------- */

test('analytics understands Hindi, Hinglish and natural-language dates, and never invents an answer for unsupported questions', async () => {
  const d1 = inMonth(5);
  const d2 = inMonth(10);
  await seedAppointments({ d1, d2 });
  const R = presetRange('this_month');

  // Hindi question: language is reported as hi while the deterministic explanation stays English.
  const hindi = await ask('admin', { question: 'इस महीने कुल कितने अपॉइंटमेंट थे?' });
  expect(hindi.status).toBe(200);
  expect(hindi.body.data.language).toBe('hi');
  expect(hindi.body.data.intent).toBe('appointments_summary');
  expect(hindi.body.data.range.preset).toBe('this_month');
  expect(hindi.body.data.defaultedRange).toBe(false);
  expect(metricValue(hindi.body.data, 'total')).toBe(8);
  expect(hindi.body.data.reply).toContain('8 appointments in total');

  const hindiLast = await ask('orgAdminA', { question: 'पिछले महीने के अपॉइंटमेंट बताइए' });
  expect(hindiLast.status).toBe(200);
  expect(hindiLast.body.data.language).toBe('hi');
  expect(hindiLast.body.data.range.preset).toBe('last_month');
  const lastMonth = presetRange('last_month');
  expect(hindiLast.body.data.range.from).toBe(lastMonth.from);
  expect(hindiLast.body.data.range.to).toBe(lastMonth.to);

  const hinglish = await ask('admin', { question: 'Is mahine kitne appointments the?' });
  expect(hinglish.status).toBe(200);
  expect(hinglish.body.data.intent).toBe('appointments_summary');
  expect(hinglish.body.data.range.preset).toBe('this_month');
  expect(metricValue(hinglish.body.data, 'total')).toBe(8);
  expect(hinglish.body.data.language).toBe('hi');

  // Explicit month name: December 2025 is in the past and must return zero, not the current month.
  const dec = await ask('admin', { question: 'Appointments in December 2025' });
  expect(dec.status).toBe(200);
  expect(dec.body.data.range).toMatchObject({
    from: '2025-12-01', to: '2025-12-31', label: 'December 2025', preset: 'month',
  });
  expect(dec.body.data.defaultedRange).toBe(false);
  expect(metricValue(dec.body.data, 'total')).toBe(0);
  expect(dec.body.data.reply).toContain('0 appointments in total');

  // Explicit ISO range in the question.
  const iso = await ask('admin', { question: `Appointments from ${d1} to ${d2}` });
  expect(iso.status).toBe(200);
  expect(iso.body.data.intent).toBe('appointments_summary');
  expect(iso.body.data.range).toMatchObject({ from: d1, to: d2, preset: 'custom' });
  expect(iso.body.data.defaultedRange).toBe(false);
  expect(metricValue(iso.body.data, 'total')).toBe(6); // day 12 rows fall outside the custom range

  // "last 7 days" and "last 3 months" parse into real rolling ranges.
  const week = await ask('orgAdminA', { question: 'Appointments this week' });
  expect(week.status).toBe(200);
  expect(week.body.data.range.preset).toBe('this_week');
  expect(week.body.data.range.from).toBe(presetRange('this_week').from);
  expect(week.body.data.range.to).toBe(presetRange('this_week').to);

  const last7 = await ask('admin', { question: 'Revenue last 7 days' });
  expect(last7.status).toBe(200);
  expect(last7.body.data.intent).toBe('revenue_summary');
  expect(last7.body.data.range.preset).toBe('last_7_days');
  expect(last7.body.data.range.from).toBe(presetRange('last_7_days').from);
  expect(last7.body.data.range.to).toBe(presetRange('last_7_days').to);
  expect(last7.body.data.defaultedRange).toBe(false);
  expect(metricValue(last7.body.data, 'netReceived')).toBe(0);

  const threeMonths = await ask('admin', { question: 'Appointments in the last 3 months' });
  expect(threeMonths.status).toBe(200);
  expect(threeMonths.body.data.intent).toBe('appointments_monthly_trend');
  expect(threeMonths.body.data.range.preset).toBe('last_3_months');
  expect(threeMonths.body.data.range.from).toBe(`${shiftMonth(startOfMonth(today()), -2).slice(0, 7)}-01`);
  expect(threeMonths.body.data.table.rows).toHaveLength(3);
  expect(threeMonths.body.data.defaultedRange).toBe(false);

  const lastMonthQ = await ask('admin', { question: 'Total revenue last month' });
  expect(lastMonthQ.status).toBe(200);
  expect(lastMonthQ.body.data.intent).toBe('revenue_summary');
  expect(lastMonthQ.body.data.range.preset).toBe('last_month');
  expect(lastMonthQ.body.data.range.from).toBe(lastMonth.from);
  expect(metricValue(lastMonthQ.body.data, 'netReceived')).toBe(0);

  // Unsupported questions never call an LLM and never guess numbers.
  for (const question of ['What is the capital of France?', 'What can I ask?']) {
    const res = await ask('admin', { question });
    expect(res.status).toBe(200);
    const data = res.body.data;
    expect(data.intent).toBe('unsupported');
    expect(data.operation).toBe(null);
    expect(data.metrics).toEqual([]);
    expect(data.table).toBeUndefined();
    expect(data.chart).toBeUndefined();
    expect(data.definitions).toEqual([]);
    expect(data.reply).toMatch(/could not map that question/);
    expect(data.provider).toBe('rules');
    expect(data.llmUsed).toBe(false);
    // Nothing was queried, so no date range is attached to an unsupported question.
    expect(data.range).toBeNull();
    expect(data.defaultedRange).toBe(false);
    expect(data.suggestions.length).toBeGreaterThan(0);
  }

  // The payload never leaks provider configuration or keys.
  const config = await h.as(w.tokens.admin).get('/ai/config');
  expect(config.status).toBe(200);
  expect(JSON.stringify(config.body.data)).not.toMatch(/apiKey|sk-|baseUrl/i);
  expect(config.body.data.llmEnabled).toBe(false);
  expect(config.body.data.provider).toBe('rules');
});

/* -------------------------- conversations & audit -------------------------- */

test('analytics conversations persist results, are owner-only, listed, deletable and audited without raw text', async () => {
  await addAppointment({
    patient: w.asha.user, doctor: w.meera.doctor, clinic: w.clinicA, date: inMonth(5), time: '10:00', status: 'completed',
  });
  const first = await ask('admin', { question: 'Appointments summary' });
  expect(first.status).toBe(200);
  const cid = first.body.data.conversationId;

  const second = await ask('admin', { conversationId: cid, question: 'How much revenue did we collect?' });
  expect(second.status).toBe(200);
  expect(second.body.data.conversationId).toBe(cid);
  expect(second.body.data.intent).toBe('revenue_summary');
  expect(metricValue(second.body.data, 'netReceived')).toBe(0);

  // Stored conversation: one record, correct owner/scope/title and bounded usage counters.
  const stored = await AiConversation.findById(cid).lean();
  expect(String(stored.user)).toBe(String(w.admin.user._id));
  expect(stored.scope).toBe('analytics');
  expect(stored.title).toBe('Appointments summary');
  expect(stored.messages).toHaveLength(4);
  expect(stored.messages.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
  expect(stored.messages[0].text).toBe('Appointments summary');
  expect(stored.messages[1].intent).toBe('appointments_summary');
  expect(stored.messages[1].data.metrics.map((m) => m.key)).toContain('total');
  expect(stored.messages[1].data.range.preset).toBe('this_month');
  expect(stored.messages[1].data.table.rows.length).toBeGreaterThan(0);
  expect(stored.messages[1].data.chart.type).toBe('bar');
  expect(stored.messages[1].data.definitions.length).toBeGreaterThan(0);
  expect(stored.messages[3].intent).toBe('revenue_summary');
  expect(stored.messages[3].data.chart.type).toBe('bar');
  expect(stored.usage.requests).toBe(2);
  expect(stored.usage.llmRequests || 0).toBe(0);
  expect(stored.usage.promptTokens || 0).toBe(0);
  expect(stored.usage.lastProvider).toBe('rules');
  expect(stored.pendingAction).toBeUndefined();

  // Owner can read the full conversation history.
  const history = await h.as(w.tokens.admin).get(`/ai/conversations/${cid}`);
  expect(history.status).toBe(200);
  expect(history.body.data.id).toBe(cid);
  expect(history.body.data.scope).toBe('analytics');
  expect(history.body.data.messageCount).toBe(4);
  expect(history.body.data.messages).toHaveLength(4);
  expect(history.body.data.messages[3]).toMatchObject({ role: 'assistant', intent: 'revenue_summary' });
  expect(history.body.data.messages[3].data.metrics.find((m) => m.key === 'netReceived').value).toBe(0);
  expect(JSON.stringify(history.body.data)).not.toContain('sk-');

  // Anyone else gets 404 for history and deletion; nothing leaks.
  for (const who of ['orgAdminA', 'asha', 'doctorA']) {
    expect((await h.as(w.tokens[who]).get(`/ai/conversations/${cid}`)).status).toBe(404);
    expect((await h.as(w.tokens[who]).delete(`/ai/conversations/${cid}`)).status).toBe(404);
  }
  // Trying to continue the conversation as another org admin is a 404 and does not modify it.
  const orgHijack = await ask('orgAdminA', { conversationId: cid, question: 'Revenue summary' });
  expect(orgHijack.status).toBe(404);
  expect((await AiConversation.findById(cid).lean()).messages).toHaveLength(4);

  // An org admin's own conversation is also invisible to the platform admin.
  const orgConv = await ask('orgAdminA', { question: 'Appointments summary' });
  expect(orgConv.status).toBe(200);
  const orgCid = orgConv.body.data.conversationId;
  expect((await h.as(w.tokens.admin).get(`/ai/conversations/${orgCid}`)).status).toBe(404);
  expect((await h.as(w.tokens.admin).delete(`/ai/conversations/${orgCid}`)).status).toBe(404);
  expect((await AiConversation.findById(orgCid))).toBeTruthy();

  // Listing: scoped to owner and scope, with pagination metadata; invalid query params are rejected.
  const list = await h.as(w.tokens.admin).get('/ai/conversations?scope=analytics');
  expect(list.status).toBe(200);
  expect(list.body.data.items.map((item) => item.id)).toEqual([cid]);
  expect(list.body.meta).toMatchObject({ page: 1, limit: 20, total: 1 });
  expect(list.body.data.items[0]).toMatchObject({ scope: 'analytics', title: 'Appointments summary', messageCount: 4 });
  expect(list.body.data.items[0].lastMessage.role).toBe('assistant');
  const otherScope = await h.as(w.tokens.admin).get('/ai/conversations?scope=chat');
  expect(otherScope.body.data.items).toEqual([]);
  expect(otherScope.body.meta.total).toBe(0);
  const orgList = await h.as(w.tokens.orgAdminA).get('/ai/conversations?scope=analytics');
  expect(orgList.body.data.items.map((item) => item.id)).toEqual([orgCid]);
  expect(orgList.body.meta.total).toBe(1);
  expect((await h.as(w.tokens.admin).get('/ai/conversations?scope=invalid')).status).toBe(400);
  expect((await h.as(w.tokens.admin).get('/ai/conversations?limit=0')).status).toBe(400);
  expect((await h.as(w.tokens.admin).get('/ai/conversations?limit=500')).status).toBe(400);
  expect((await h.as(w.tokens.admin).get('/ai/conversations/not-an-id')).status).toBe(400);

  // Owner deletes their conversation; audit rows record metadata only, never the question text.
  const del = await h.as(w.tokens.admin).delete(`/ai/conversations/${cid}`);
  expect(del.status).toBe(200);
  expect(del.body.data).toEqual({ id: cid, deleted: true });
  expect(await AiConversation.findById(cid)).toBeNull();
  expect((await h.as(w.tokens.admin).get(`/ai/conversations/${cid}`)).status).toBe(404);
  expect((await h.as(w.tokens.admin).get('/ai/conversations?scope=analytics')).body.meta.total).toBe(0);

  const audits = await AuditLog.find({ action: { $in: ['ai.analytics_query', 'ai.conversation_deleted'] } }).lean();
  const queries = audits.filter((row) => row.action === 'ai.analytics_query');
  const deletes = audits.filter((row) => row.action === 'ai.conversation_deleted');
  expect(queries).toHaveLength(3); // admin summary, admin revenue, org admin summary
  expect(deletes).toHaveLength(1);
  const adminSummaryAudit = queries.find((row) => row.actorRole === 'admin' && row.metadata.operation === 'appointments_summary');
  expect(adminSummaryAudit).toMatchObject({
    actorRole: 'admin',
    entityType: 'AiConversation',
    metadata: {
      operation: 'appointments_summary',
      intent: 'appointments_summary',
      dateFrom: presetRange('this_month').from,
      dateTo: presetRange('this_month').to,
      scope: 'all_organizations',
      clinicId: null,
      clinicCount: 2,
      restricted: false,
      denied: null,
      language: 'en',
    },
  });
  expect(adminSummaryAudit.actor).toEqual(w.admin.user._id);
  const orgAudit = queries.find((row) => row.actorRole === 'org_admin');
  expect(orgAudit.metadata).toMatchObject({
    operation: 'appointments_summary', scope: 'single_organization', clinicId: String(w.clinicA._id), clinicCount: 1,
  });
  expect(deletes[0].metadata).toEqual({ scope: 'analytics' });
  expect(JSON.stringify(audits)).not.toContain('How much revenue');
  expect(JSON.stringify(audits)).not.toContain('Appointments summary');
  expect(JSON.stringify(audits)).not.toContain('sk-');
});

test('denied cross-organization analytics requests are audited with the denial code and no data', async () => {
  await seedAppointments();
  const denied = await ask('orgAdminA', { question: 'Revenue for Lifeline Clinic' });
  expect(denied.status).toBe(200);
  expect(denied.body.data.intent).toBe('scope_denied');

  const forbidden = await ask('orgAdminA', { question: 'Appointments summary', clinicId: String(w.clinicB._id) });
  expect(forbidden.status).toBe(403);

  const audits = await AuditLog.find({ action: 'ai.analytics_query' }).lean();
  expect(audits).toHaveLength(1);
  expect(audits[0].actorRole).toBe('org_admin');
  expect(audits[0].metadata).toMatchObject({
    operation: null, intent: 'scope_denied', denied: 'CROSS_ORG_FORBIDDEN', restricted: true, scope: 'single_organization',
    clinicId: String(w.clinicA._id),
  });
  expect(JSON.stringify(audits[0])).not.toContain('Lifeline');
});

/* --------------------------- optional LLM polish --------------------------- */

test('optional LLM polish is accepted only when it introduces no new numbers and falls back safely', async () => {
  await seedRevenue();
  const original = {
    provider: aiConfig.provider, apiKey: aiConfig.apiKey, model: aiConfig.model, externalOptIn: aiConfig.externalOptIn,
  };
  const originalCompleteOrNull = provider.completeOrNull;
  const req = { user: w.admin.user, ip: '127.0.0.1' };

  // Pure helper check (Indian digit grouping is normalised before comparison).
  expect([...analyticsService._internal.numberTokens('₹1,23,456.50 across 2 visits (₹0)')]).toEqual(['123456.50', '2', '0']);

  try {
    aiConfig.provider = 'openai';
    aiConfig.apiKey = 'sk-test-not-a-real-key';
    aiConfig.model = 'test-model';
    aiConfig.externalOptIn = true;
    // External AI also requires the user's current-version consent.
    const consent = { version: env.privacy.noticeVersion, purpose: 'external_ai', acceptedAt: new Date() };
    w.admin.user.consents = [consent];
    await User.updateOne({ _id: w.admin.user._id }, { $set: { consents: [consent] } });

    // 1. A rewrite that only reuses numbers present in the verified findings is accepted.
    let seenPrompt = null;
    provider.completeOrNull = async (options) => {
      seenPrompt = options;
      return {
        text: 'Net revenue received was ₹3,050 for this period.',
        provider: 'openai',
        model: 'test-model-2026',
        usage: { promptTokens: 40, completionTokens: 12 },
      };
    };
    const good = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(good.reply).toBe('Net revenue received was ₹3,050 for this period.');
    expect(good.provider).toBe('openai');
    expect(good.llmUsed).toBe(true);
    // The question and only verified findings are sent; never the API key or raw database rows.
    expect(seenPrompt.messages[0].content).toContain('How much revenue did we collect?');
    expect(seenPrompt.messages[0].content).toContain('net revenue received was ₹3,050');
    expect(JSON.stringify(seenPrompt)).not.toContain('sk-');
    // Numbers and structured data still come from the deterministic result.
    expect(metricValue(good, 'netReceived')).toBe(3050);
    expect(good.chart.series[0].data).toEqual([2150, 500, 400]);
    expect(good.range.preset).toBe('this_month');

    const goodConv = await AiConversation.findById(good.conversationId).lean();
    expect(goodConv.usage).toMatchObject({
      requests: 1, llmRequests: 1, promptTokens: 40, completionTokens: 12, lastProvider: 'openai', lastModel: 'test-model-2026',
    });

    // 2. A rewrite containing an invented number is rejected; the deterministic reply is kept.
    provider.completeOrNull = async () => ({
      text: 'Net revenue received was ₹9,999 across 12 payments.',
      provider: 'openai',
      model: 'test-model',
      usage: { promptTokens: 40, completionTokens: 10 },
    });
    const fabricated = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(fabricated.llmUsed).toBe(false);
    expect(fabricated.provider).toBe('rules');
    expect(fabricated.reply).not.toContain('9,999');
    expect(fabricated.reply).toContain('net revenue received was ₹3,050');
    const fabConv = await AiConversation.findById(fabricated.conversationId).lean();
    expect(fabConv.usage.requests).toBe(1);
    expect(fabConv.usage.llmRequests || 0).toBe(0);
    expect(fabConv.usage.lastProvider).toBe('rules');

    // 3. Provider failures fall back to the deterministic reply and are counted as a fallback, not an LLM use.
    provider.completeOrNull = async () => ({ error: 'AI_PROVIDER_TIMEOUT' });
    const failed = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(failed.llmUsed).toBe(false);
    expect(failed.provider).toBe('rules');
    expect(failed.reply).toContain('net revenue received was ₹3,050');
    const failConv = await AiConversation.findById(failed.conversationId).lean();
    expect(failConv.usage.requests).toBe(1);
    expect(failConv.usage.llmRequests || 0).toBe(0);
    expect(failConv.usage.lastProvider).toBe('rules-fallback');

    // 4. Too-short or empty candidates are rejected as well.
    provider.completeOrNull = async () => ({ text: 'ok', provider: 'openai', model: 'test-model' });
    const tooShort = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(tooShort.llmUsed).toBe(false);
    expect(tooShort.reply).toContain('net revenue received was ₹3,050');

    // 5. When the provider is not configured (default), no outbound call is attempted at all.
    aiConfig.provider = original.provider;
    aiConfig.apiKey = original.apiKey;
    let called = false;
    provider.completeOrNull = async () => { called = true; return null; };
    const plain = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(false);
    expect(plain.provider).toBe('rules');
    expect(plain.llmUsed).toBe(false);
    expect(plain.reply).toContain('net revenue received was ₹3,050');
  } finally {
    aiConfig.provider = original.provider;
    aiConfig.apiKey = original.apiKey;
    aiConfig.model = original.model;
    aiConfig.externalOptIn = original.externalOptIn;
    provider.completeOrNull = originalCompleteOrNull;
  }
});

test('external AI requires server opt-in + user consent, and identifiers are redacted before any request', async () => {
  const original = {
    provider: aiConfig.provider, apiKey: aiConfig.apiKey, model: aiConfig.model, externalOptIn: aiConfig.externalOptIn,
  };
  const originalCompleteOrNull = provider.completeOrNull;
  const originalFetch = global.fetch;
  const req = { user: w.admin.user, ip: '127.0.0.1' };
  try {
    aiConfig.provider = 'openai';
    aiConfig.apiKey = 'sk-test-not-a-real-key';
    aiConfig.model = 'test-model';

    // 1. A provider key alone (no explicit AI_EXTERNAL_OPT_IN) keeps rules mode active.
    aiConfig.externalOptIn = false;
    let called = false;
    provider.completeOrNull = async () => { called = true; return null; };
    const noOptIn = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(false);
    expect(noOptIn.llmUsed).toBe(false);
    expect(noOptIn.provider).toBe('rules');

    // 2. With server opt-in but no user consent, still no external call.
    aiConfig.externalOptIn = true;
    const noConsent = await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(false);
    expect(noConsent.llmUsed).toBe(false);

    // 3. Consent under an older notice version does not count.
    w.admin.user.consents = [{ version: 'old-version', purpose: 'external_ai', acceptedAt: new Date() }];
    await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(false);

    // 4. Valid consent enables the external call; withdrawal disables it again.
    w.admin.user.consents = [{ version: env.privacy.noticeVersion, purpose: 'external_ai', acceptedAt: new Date() }];
    w.admin.user.consentWithdrawals = [];
    provider.completeOrNull = async () => {
      called = true;
      return { text: 'Net revenue received was ₹13,050 for this period.', provider: 'openai', model: 'test-model', usage: { promptTokens: 1, completionTokens: 1 } };
    };
    await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(true);
    called = false;
    w.admin.user.consentWithdrawals = [{ purpose: 'external_ai', withdrawnAt: new Date(Date.now() + 1000) }];
    await analyticsService.handle({ user: w.admin.user, question: 'How much revenue did we collect?', req });
    expect(called).toBe(false);

    // 5. Redaction strips direct identifiers from the outbound provider payload.
    let outbound = null;
    global.fetch = async (_url, options) => {
      outbound = JSON.parse(options.body);
      return {
        ok: true,
        json: async () => ({ choices: [{ message: { content: 'Safe reply' } }], usage: {} }),
      };
    };
    await provider.complete({
      system: 'system prompt',
      messages: [{ role: 'user', content: 'Email patient@example.com or call +91 98765 43210, Aadhaar 1234 5678 9012, see https://portal.test/x?token=abc' }],
    });
    const serialized = JSON.stringify(outbound);
    expect(serialized).not.toContain('patient@example.com');
    expect(serialized).not.toContain('98765');
    expect(serialized).not.toContain('1234 5678 9012');
    expect(serialized).not.toContain('portal.test');
    expect(serialized).toContain('[email]');
    expect(provider.redactForExternal('plain clinical text')).toBe('plain clinical text');
  } finally {
    global.fetch = originalFetch;
    aiConfig.provider = original.provider;
    aiConfig.apiKey = original.apiKey;
    aiConfig.model = original.model;
    aiConfig.externalOptIn = original.externalOptIn;
    provider.completeOrNull = originalCompleteOrNull;
  }
});
