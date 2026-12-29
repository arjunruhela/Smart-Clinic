const { test, before: beforeAll, after: afterAll, beforeEach } = require('node:test');
const { expect } = require('expect');
const http = require('http');
const { io } = require('socket.io-client');
const h = require('./helpers');
const { initSockets, closeSockets } = require('../src/sockets');
const { sendDueReminders } = require('../src/services/reminderJob');

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); f = await h.fixtures(); });

test('walk-in, queue, consultation, prescription, history and analytics', async () => {
  const desk = h.as(f.tokens.reception);
  const doc = h.as(f.tokens.doc);
  const registered = await desk.post('/patients').send({ name: 'Walk In', phone: '9999999999' });
  expect(registered.status).toBe(201);

  const first = (await desk.post('/appointments/walk-in').send({ doctorId: f.doctor.id, patientId: registered.body.data.id })).body.data;
  const second = (await desk.post('/appointments/walk-in').send({ doctorId: f.doctor.id, patientId: f.users.asha.id })).body.data;
  const queue = (await desk.get(`/doctors/${f.doctor.id}/queue`)).body.data;
  expect(queue.waiting.map((w) => w.position)).toEqual([1, 2]);

  expect((await doc.post(`/appointments/${first._id}/start`)).status).toBe(200);
  expect((await doc.post(`/appointments/${second._id}/start`)).status).toBe(409);
  expect((await doc.post(`/appointments/${first._id}/complete`)).status).toBe(409);
  expect((await doc.put(`/appointments/${first._id}/consultation`).send({ notes: 'Demo notes' })).status).toBe(201);
  const rx = await doc.post(`/appointments/${first._id}/prescriptions`)
    .send({ medicines: [{ name: 'Demo', dosage: '1', frequency: 'daily', durationDays: 2 }] });
  expect(rx.status).toBe(201);
  expect((await doc.post(`/appointments/${first._id}/complete`)).status).toBe(200);

  const stats = (await h.as(f.tokens.admin).get('/admin/analytics')).body.data;
  expect(stats.totalAppointments).toBe(2);
  expect(stats.byStatus.completed).toBe(1);
  expect(stats.peakHours.length).toBeGreaterThan(0);
  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=prescription.issued');
  expect(logs.body.data).toHaveLength(1);
});

test('reminders are sent once', async () => {
  const tomorrow = h.dateIn(1);
  await h.as(f.tokens.asha).post('/appointments').send({ doctorId: f.doctor.id, startAt: h.at(tomorrow, '00:00') });
  const now = new Date(Date.parse(h.at(tomorrow, '00:00')) - 60 * 60 * 1000);
  expect(await sendDueReminders(now)).toBe(1);
  expect(await sendDueReminders(now)).toBe(0);
});

test('socket clients must authenticate and receive their own updates', async () => {
  const server = http.createServer(h.app);
  initSockets(server);
  await new Promise((resolve) => server.listen(0, resolve));
  const url = `http://localhost:${server.address().port}`;
  const connect = (token) => io(url, { auth: { token }, transports: ['websocket'], reconnection: false });

  const bad = connect('nope');
  await new Promise((resolve) => bad.on('connect_error', resolve));
  const good = connect(f.tokens.asha);
  await new Promise((resolve) => good.on('ready', resolve));
  const update = new Promise((resolve) => good.on('appointment:updated', resolve));
  await h.as(f.tokens.asha).post('/appointments').send({ doctorId: f.doctor.id, startAt: h.at(h.dateIn(2), '10:00') });
  expect((await update).status).toBe('booked');

  good.close();
  bad.close();
  await closeSockets();
});

test('patients can read their own history, consultations and prescriptions', async () => {
  for (const url of ['/patients/me/history', '/patients/me/consultations', '/patients/me/prescriptions', '/notifications']) {
    expect((await h.as(f.tokens.asha).get(url)).status).toBe(200);
  }
});

test('rescheduling returns the new time and leave protects existing bookings', async () => {
  const date = h.dateIn(3);
  const patient = h.as(f.tokens.asha);
  const mine = (await patient.post('/appointments').send({ doctorId: f.doctor.id, startAt: h.at(date, '10:00') })).body.data;
  const moved = await patient.patch(`/appointments/${mine._id}/reschedule`).send({ startAt: h.at(date, '12:00') });
  expect(moved.body.data.startAt).toBe(h.at(date, '12:00'));

  const leave = (cancelAffected) => h.as(f.tokens.doc).post(`/doctors/${f.doctor.id}/leaves`)
    .send({ startDate: date, endDate: date, cancelAffected });
  expect((await leave(false)).status).toBe(409);
  expect((await leave(true)).body.data.cancelledAppointments).toBe(1);
  expect((await h.as(f.tokens.doc).get(`/doctors/${f.doctor.id}/availability`)).status).toBe(200);
  expect((await patient.get(`/doctors/${f.doctor.id}/slots?date=${date}`)).body.data).toHaveLength(0);
});
