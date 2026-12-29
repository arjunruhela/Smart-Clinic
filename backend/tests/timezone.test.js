const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const time = require('../src/utils/time');
const Waitlist = require('../src/models/Waitlist');
const { sweepWaitlist } = require('../src/services/waitlistService');

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
});

test('time helpers follow IANA zone offsets including daylight saving changes', () => {
  expect(time.validTimeZone('Asia/Kolkata')).toBe('Asia/Kolkata');
  expect(time.validTimeZone('America/New_York')).toBe('America/New_York');
  expect(time.validTimeZone('Not/AZone')).toBeNull();
  expect(time.zoneOffsetAt(new Date('2026-01-15T12:00:00Z'), 'Asia/Kolkata')).toBe(330);
  // New York is UTC-5 in winter (EST) and UTC-4 in summer (EDT).
  expect(time.zoneOffsetAt(new Date('2026-01-15T12:00:00Z'), 'America/New_York')).toBe(-300);
  expect(time.zoneOffsetAt(new Date('2026-07-15T12:00:00Z'), 'America/New_York')).toBe(-240);

  // 09:00 local time maps to 14:00Z in January and 13:00Z in July.
  expect(time.zonedToUtc('2026-01-15', 9 * 60, 'America/New_York').toISOString()).toBe('2026-01-15T14:00:00.000Z');
  expect(time.zonedToUtc('2026-07-15', 9 * 60, 'America/New_York').toISOString()).toBe('2026-07-15T13:00:00.000Z');
  expect(time.zonedToUtc('2026-03-09', 9 * 60, 'Asia/Kolkata').toISOString()).toBe('2026-03-09T03:30:00.000Z');

  // 20:00Z is already the next calendar day in IST but still the same day in New York.
  const instant = new Date('2026-06-01T20:00:00Z');
  expect(time.localDate(instant, 'Asia/Kolkata')).toBe('2026-06-02');
  expect(time.localDate(instant, 'America/New_York')).toBe('2026-06-01');
});

test('clinic helpers prefer the IANA timezone and fall back to the legacy UTC offset', () => {
  const instant = new Date('2026-06-01T20:00:00Z');
  expect(time.localDateFor(instant, { timezone: 'America/New_York', utcOffsetMinutes: 330 })).toBe('2026-06-01');
  expect(time.localDateFor(instant, { utcOffsetMinutes: 330 })).toBe('2026-06-02');
  expect(time.localDateFor(instant, { timezone: 'Invalid/Zone', utcOffsetMinutes: -300 })).toBe('2026-06-01');
  expect(time.zonedToUtcFor('2026-07-15', 9 * 60, { timezone: 'America/New_York' }).toISOString()).toBe('2026-07-15T13:00:00.000Z');
  expect(time.zonedToUtcFor('2026-07-15', 9 * 60, { utcOffsetMinutes: 330 }).toISOString()).toBe('2026-07-15T03:30:00.000Z');
  expect(time.offsetMinutesFor(instant, { timezone: 'America/New_York' })).toBe(-240);
  expect(time.mongoTimeZone({ timezone: 'Asia/Kolkata' })).toBe('Asia/Kolkata');
  expect(time.mongoTimeZone({ utcOffsetMinutes: -300 })).toBe('-05:00');
});

test('waitlist expiry compares each entry with its own clinic local date, not a fixed offset', async () => {
  // UTC+14 and UTC-12 always have different local calendar dates (26 hours apart), so an
  // entry dated with the western clinic's today is already in the past at the eastern clinic.
  const west = await h.makeOrg({ name: 'West Care', timezone: 'Pacific/Pago_Pago', doctors: ['General'] });
  const east = await h.makeOrg({ name: 'East Care', timezone: 'Pacific/Kiritimati', doctors: ['General'] });
  const now = new Date();
  const westToday = time.localDate(now, 'Pacific/Pago_Pago');
  expect(time.localDate(now, 'Pacific/Kiritimati') > westToday).toBe(true);

  const westEntry = await Waitlist.create({
    patient: f.users.ravi._id, doctor: west.doctors[0].doctor._id, date: westToday, status: 'waiting',
  });
  const eastEntry = await Waitlist.create({
    patient: f.users.asha._id, doctor: east.doctors[0].doctor._id, date: westToday, status: 'notified',
  });

  expect(await sweepWaitlist(now)).toBe(1);
  expect((await Waitlist.findById(westEntry._id).lean()).status).toBe('waiting');
  expect((await Waitlist.findById(eastEntry._id).lean()).status).toBe('expired');
});
