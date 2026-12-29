const { test, before: beforeAll, after: afterAll, beforeEach } = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const Appointment = require('../src/models/Appointment');
const { estimateWait } = require('../src/services/queueService');

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); f = await h.fixtures(); });

const date = h.dateIn(2);
const book = (who, hhmm = '10:00') => h.as(f.tokens[who]).post('/appointments').send({ doctorId: f.doctor.id, startAt: h.at(date, hhmm) });

test('two concurrent requests cannot take the same slot', async () => {
  const results = await Promise.all([book('asha'), book('ravi')]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await Appointment.countDocuments()).toBe(1);
});

test('rejects times that are not real slots', async () => {
  expect((await book('asha', '10:05')).status).toBe(409);
});

test('a failed reschedule keeps the original slot', async () => {
  const mine = (await book('asha', '10:00')).body.data;
  await book('ravi', '11:00');
  const res = await h.as(f.tokens.asha).patch(`/appointments/${mine._id}/reschedule`).send({ startAt: h.at(date, '11:00') });
  expect(res.status).toBe(409);
  expect((await book('ravi', '10:00')).status).toBe(409);
});

test('cancellation offers the slot to the waitlist and it can be claimed once', async () => {
  const DoctorAvailability = require('../src/models/DoctorAvailability');
  await DoctorAvailability.updateMany({}, { startTime: '10:00', endTime: '10:15' });
  const mine = (await book('asha')).body.data;
  const joined = await h.as(f.tokens.ravi).post('/waitlist').send({ doctorId: f.doctor.id, date });
  expect(joined.status).toBe(201);
  await h.as(f.tokens.asha).post(`/appointments/${mine._id}/cancel`).send({});

  const claim = () => h.as(f.tokens.ravi).post(`/waitlist/${joined.body.data._id}/claim`).send({ startAt: h.at(date, '10:00') });
  const results = await Promise.all([claim(), claim()]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(await Appointment.countDocuments({ status: 'booked' })).toBe(1);
});

test('wait estimates are ranges that grow with queue position', () => {
  const first = estimateWait(0, 12);
  const third = estimateWait(2, 12);
  expect(first.maxMinutes).toBeGreaterThan(first.minMinutes);
  expect(third.minMinutes).toBeGreaterThan(first.minMinutes);
});
