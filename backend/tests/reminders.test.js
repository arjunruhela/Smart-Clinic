const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const Appointment = require('../src/models/Appointment');
const AppointmentReminder = require('../src/models/AppointmentReminder');
const Notification = require('../src/models/Notification');
const env = require('../src/config/env');
const time = require('../src/utils/time');
const {
  sendDueReminders, scheduleReminder, backfillReminders, localParts,
} = require('../src/services/reminderJob');

const MINUTE = 60 * 1000;
let f;
let patient;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  patient = h.as(f.tokens.asha);
});

const book = async (startAt, token = f.tokens.asha) => {
  const res = await h.as(token).post('/appointments').send({ doctorId: f.doctor.id, startAt });
  expect(res.status).toBe(201);
  return res.body.data;
};

test('booking, rescheduling and cancelling keep the persistent reminder task in sync', async () => {
  const date = h.dateIn(2);
  const startAt = new Date(h.at(date, '10:00'));
  const appointment = await book(startAt.toISOString());

  let task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('scheduled');
  expect(task.leadMinutes).toBe(60);
  expect(new Date(task.forStartAt).getTime()).toBe(startAt.getTime());
  expect(new Date(task.scheduledFor).getTime()).toBe(startAt.getTime() - 60 * MINUTE);
  expect(String(task.clinic)).toBe(String(f.clinic._id));
  expect(String(task.patient)).toBe(String(f.users.asha._id));
  expect(String(task.doctor)).toBe(String(f.doctor._id));

  // Rescheduling moves the same task to the new time.
  const moved = await patient.patch(`/appointments/${appointment._id}/reschedule`).send({ startAt: h.at(date, '12:30') });
  expect(moved.status).toBe(200);
  task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('scheduled');
  expect(new Date(task.forStartAt).getTime()).toBe(Date.parse(h.at(date, '12:30')));
  expect(new Date(task.scheduledFor).getTime()).toBe(Date.parse(h.at(date, '12:30')) - 60 * MINUTE);
  expect(await AppointmentReminder.countDocuments({ appointment: appointment._id })).toBe(1);

  // Cancelling the appointment cancels the task; it never fires.
  expect((await patient.post(`/appointments/${appointment._id}/cancel`).send({ reason: 'Not needed' })).status).toBe(200);
  task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('cancelled');
  expect(task.cancelReason).toBe('appointment_cancelled');
  expect(task.cancelledAt).toBeTruthy();
  expect(await sendDueReminders(new Date(Date.parse(h.at(date, '12:30')) - 60 * MINUTE))).toBe(0);
  expect(await Notification.countDocuments({ user: f.users.asha._id, type: 'reminder' })).toBe(0);
});

test('the reminder is delivered once, an hour before, with full details and stored delivery status', async () => {
  const date = h.dateIn(1);
  const startAt = new Date(h.at(date, '10:00'));
  const appointment = await book(startAt.toISOString());
  const due = new Date(startAt.getTime() - 60 * MINUTE);

  expect(await sendDueReminders(new Date(due.getTime() - 60 * 1000))).toBe(0);
  expect(await sendDueReminders(due)).toBe(1);
  expect(await sendDueReminders(due)).toBe(0);
  expect(await sendDueReminders(new Date(startAt.getTime() - 5 * MINUTE))).toBe(0);

  const task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('sent');
  expect(task.attempts).toBe(1);
  expect(task.sentAt).toBeTruthy();
  expect(task.delivery.inApp.status).toBe('sent');
  expect(['sent', 'skipped']).toContain(task.delivery.socket.status);
  expect(task.delivery.email.status).toBe('skipped'); // no SMTP in tests
  expect(task.delivery.push.status).toBe('skipped'); // no VAPID keys in tests

  const stored = await Appointment.findById(appointment._id).lean();
  expect(stored.reminderSentAt).toBeTruthy();

  const notes = await Notification.find({ user: f.users.asha._id, type: 'reminder' }).lean();
  expect(notes).toHaveLength(1);
  expect(notes[0].title).toBe('Appointment in 1 hour');
  expect(notes[0].message).toContain('Hi asha');
  expect(notes[0].message).toContain('doc');
  expect(notes[0].message).toContain(localParts(startAt, 330).dateLabel);
  expect(notes[0].message).toContain('10:00 AM');
  expect(notes[0].message).toContain('GMT+05:30');
  expect(notes[0].message).toContain('Test Clinic');
  expect(notes[0].message).toContain('Test Street');
  expect(notes[0].dedupeKey).toBe(`reminder:${appointment._id}:${startAt.toISOString()}`);
  expect(String(notes[0].appointment)).toBe(String(appointment._id));
});

test('reminder time is rendered in the organization timezone', async () => {
  const org = await h.makeOrg({
    name: 'Harbor Clinic', city: 'New York', address: '5 Harbor Ave', utcOffsetMinutes: -300,
    doctors: [{ specialization: 'General', consultationFee: 100, experienceYears: 4 }],
  });
  const localToday = time.localDate(new Date(), -300);
  const date = new Date(Date.parse(`${localToday}T00:00:00Z`) + 2 * 86400000).toISOString().slice(0, 10);
  const startAt = time.zonedToUtc(date, 10 * 60, -300); // 10:00 in UTC-5 is 20:30 IST on the same local date
  const res = await patient.post('/appointments').send({ doctorId: org.doctors[0].doctor._id, startAt: startAt.toISOString() });
  expect(res.status).toBe(201);

  const task = await AppointmentReminder.findOne({ appointment: res.body.data._id }).lean();
  expect(task.leadMinutes).toBe(60);
  expect(await sendDueReminders(new Date(startAt.getTime() - 60 * MINUTE))).toBe(1);

  const note = await Notification.findOne({ user: f.users.asha._id, type: 'reminder' }).lean();
  expect(note).toBeTruthy();
  expect(note.message).toContain('10:00 AM');
  expect(note.message).toContain('GMT-05:00');
  expect(note.message).not.toContain('8:30 PM'); // not rendered in the server's IST clock
  expect(note.message).toContain('Harbor Clinic');
  expect(note.message).toContain('5 Harbor Ave, New York');
  expect(note.message).toContain(org.doctors[0].user.name);
});

test('rescheduling before or after the reminder time sends exactly one reminder for the new slot', async () => {
  const date = h.dateIn(1);

  // (a) Rescheduled before the reminder was due: the old task time passes silently.
  const first = await book(h.at(date, '10:00'));
  const oldDue = new Date(Date.parse(h.at(date, '10:00')) - 60 * MINUTE);
  expect((await patient.patch(`/appointments/${first._id}/reschedule`).send({ startAt: h.at(date, '18:00') })).status).toBe(200);
  expect(await sendDueReminders(oldDue)).toBe(0);
  const newDue = new Date(Date.parse(h.at(date, '18:00')) - 60 * MINUTE);
  expect(await sendDueReminders(newDue)).toBe(1);
  let notes = await Notification.find({ user: f.users.asha._id, type: 'reminder', appointment: first._id }).lean();
  expect(notes).toHaveLength(1);
  expect(notes[0].message).toContain('6:00 PM');
  expect(notes[0].message).not.toContain('10:00 AM');

  // (b) Rescheduled after the reminder was already sent: the task is re-armed for the new time.
  const second = await book(h.at(date, '11:00'));
  const secondDue = new Date(Date.parse(h.at(date, '11:00')) - 60 * MINUTE);
  expect(await sendDueReminders(secondDue)).toBe(1);
  const moved = await patient.patch(`/appointments/${second._id}/reschedule`).send({ startAt: h.at(date, '14:00') });
  expect(moved.status).toBe(200);
  let task = await AppointmentReminder.findOne({ appointment: second._id }).lean();
  expect(task.status).toBe('scheduled');
  expect(new Date(task.scheduledFor).getTime()).toBe(Date.parse(h.at(date, '14:00')) - 60 * MINUTE);
  const afterMove = await Appointment.findById(second._id).lean();
  expect(afterMove.reminderSentAt).toBeUndefined();

  // Old task time is long past now: nothing is sent for it, and the moved appointment is not expired.
  expect(await sendDueReminders(secondDue)).toBe(0);
  task = await AppointmentReminder.findOne({ appointment: second._id }).lean();
  expect(task.status).toBe('scheduled');
  expect(await sendDueReminders(new Date(Date.parse(h.at(date, '14:00')) - 60 * MINUTE))).toBe(1);
  notes = await Notification.find({ user: f.users.asha._id, type: 'reminder', appointment: second._id }).sort({ createdAt: 1 }).lean();
  expect(notes).toHaveLength(2);
  expect(notes[1].message).toContain('2:00 PM');
  expect(notes[1].dedupeKey).toBe(`reminder:${second._id}:${new Date(h.at(date, '14:00')).toISOString()}`);
});

test('restart safety: backfill enrolls upcoming appointments and stale in-flight claims are retried', async () => {
  const date = h.dateIn(1);
  const startAt = new Date(h.at(date, '09:00'));
  const due = new Date(startAt.getTime() - 60 * MINUTE);
  const appointment = await book(startAt.toISOString());

  // Simulate an appointment created before reminder tasks existed (or a lost task).
  await AppointmentReminder.deleteMany({});
  expect(await backfillReminders(new Date())).toBe(1);
  expect(await backfillReminders(new Date())).toBe(0); // already enrolled
  let task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('scheduled');
  expect(new Date(task.scheduledFor).getTime()).toBe(due.getTime());

  // A fresh claim by another worker is respected...
  await AppointmentReminder.updateOne({ appointment: appointment._id }, { $set: { status: 'processing', claimedAt: due } });
  expect(await sendDueReminders(due)).toBe(0);
  task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('processing');

  // ...but a claim abandoned for more than five minutes is released and delivered.
  await AppointmentReminder.updateOne({ appointment: appointment._id }, { $set: { claimedAt: new Date(due.getTime() - 6 * MINUTE) } });
  expect(await sendDueReminders(due)).toBe(1);
  task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(task.status).toBe('sent');
  expect(await sendDueReminders(due)).toBe(0);

  // A second upcoming appointment that was already reminded is not re-enrolled.
  const other = await book(h.at(date, '15:00'));
  await Appointment.updateOne({ _id: other._id }, { $set: { reminderSentAt: new Date() } });
  await AppointmentReminder.deleteMany({ appointment: other._id });
  expect(await backfillReminders(new Date())).toBe(0);
});

test('reminder lead time follows configuration and scheduled reminders expire if the visit passes', async () => {
  const originalLead = env.reminderLeadMinutes;
  try {
    env.reminderLeadMinutes = 120;
    const date = h.dateIn(1);
    const startAt = new Date(h.at(date, '11:00'));
    const appointment = await book(startAt.toISOString());
    const task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
    expect(task.leadMinutes).toBe(120);
    expect(new Date(task.scheduledFor).getTime()).toBe(startAt.getTime() - 120 * MINUTE);

    // A minute before the 2-hour mark it is not due yet; at the mark it fires with the right wording.
    expect(await sendDueReminders(new Date(startAt.getTime() - 121 * MINUTE))).toBe(0);
    expect(await sendDueReminders(new Date(startAt.getTime() - 120 * MINUTE))).toBe(1);
    expect(await sendDueReminders(new Date(startAt.getTime() - 60 * MINUTE))).toBe(0);
    const note = await Notification.findOne({ user: f.users.asha._id, type: 'reminder', appointment: appointment._id }).lean();
    expect(note.title).toBe('Appointment in 2 hours');
  } finally {
    env.reminderLeadMinutes = originalLead;
  }

  // A task whose appointment time has passed without firing is expired, never sent late.
  const date = h.dateIn(1);
  const startAt = new Date(h.at(date, '08:00'));
  const appointment = await book(startAt.toISOString());
  await AppointmentReminder.updateOne({ appointment: appointment._id }, { $set: { scheduledFor: startAt } });
  expect(await sendDueReminders(new Date(startAt.getTime() + 1000))).toBe(0);
  const expired = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
  expect(expired.status).toBe('expired');
  expect(expired.cancelReason).toBe('appointment_started');
  expect(await Notification.countDocuments({ type: 'reminder', appointment: appointment._id })).toBe(0);

  // Explicit lead time passed to scheduleReminder overrides the default.
  const custom = await scheduleReminder({ ...appointment, startAt: new Date(Date.now() + 3 * 3600 * 1000) }, { leadMinutes: 45 });
  expect(custom.leadMinutes).toBe(45);
  expect(custom.status).toBe('scheduled');
});

test('transient delivery failures are retried with exponential backoff and give up after max attempts', async () => {
  const notificationService = require('../src/services/notificationService');
  const { retryDelayMs } = require('../src/services/reminderJob');
  const originalNotify = notificationService.notify;
  const originalMax = env.reminderMaxAttempts;
  try {
    env.reminderMaxAttempts = 3;
    expect(retryDelayMs(1)).toBe(MINUTE);
    expect(retryDelayMs(2)).toBe(2 * MINUTE);
    expect(retryDelayMs(3)).toBe(4 * MINUTE);

    const date = h.dateIn(1);
    const startAt = new Date(h.at(date, '10:00'));
    const appointment = await book(startAt.toISOString());
    const due = new Date(startAt.getTime() - 60 * MINUTE);

    // 1. Transient failure: task is rescheduled, not lost.
    let calls = 0;
    notificationService.notify = async () => {
      calls += 1;
      if (calls === 1) throw new Error('SMTP temporarily unavailable');
      return {
        delivery: {
          inApp: { status: 'sent', at: new Date() },
          socket: { status: 'skipped', at: new Date() },
          email: { status: 'skipped', at: new Date() },
          push: { status: 'skipped', at: new Date() },
        },
      };
    };
    expect(await sendDueReminders(due)).toBe(0);
    let task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
    expect(task.status).toBe('scheduled');
    expect(task.attempts).toBe(1);
    expect(task.lastError).toContain('SMTP temporarily unavailable');
    expect(new Date(task.nextAttemptAt).getTime()).toBe(due.getTime() + MINUTE);

    // Before the backoff elapses it is not attempted again.
    expect(await sendDueReminders(new Date(due.getTime() + MINUTE - 1))).toBe(0);
    expect(calls).toBe(1);
    task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
    expect(task.attempts).toBe(1);

    // Once the backoff passes, the retry succeeds and no further attempts are made.
    expect(await sendDueReminders(new Date(due.getTime() + MINUTE))).toBe(1);
    expect(calls).toBe(2);
    task = await AppointmentReminder.findOne({ appointment: appointment._id }).lean();
    expect(task.status).toBe('sent');
    expect(task.attempts).toBe(2);
    expect(task.nextAttemptAt).toBeUndefined();
    expect(await sendDueReminders(new Date(due.getTime() + 10 * MINUTE))).toBe(0);
    expect(calls).toBe(2);

    // 2. Permanent failure: after max attempts the task is marked failed and never retried.
    const secondStart = new Date(h.at(date, '12:00'));
    const second = await book(secondStart.toISOString());
    const secondDue = new Date(secondStart.getTime() - 60 * MINUTE);
    let failures = 0;
    notificationService.notify = async () => { failures += 1; throw new Error('Mailbox blocked'); };

    expect(await sendDueReminders(secondDue)).toBe(0);
    expect(await sendDueReminders(new Date(secondDue.getTime() + MINUTE))).toBe(0);
    expect(await sendDueReminders(new Date(secondDue.getTime() + 3 * MINUTE))).toBe(0);
    let dead = await AppointmentReminder.findOne({ appointment: second._id }).lean();
    expect(dead.status).toBe('failed');
    expect(dead.attempts).toBe(3);
    expect(dead.lastError).toContain('Mailbox blocked');
    expect(dead.nextAttemptAt).toBeUndefined();
    expect(await sendDueReminders(new Date(secondDue.getTime() + 60 * MINUTE))).toBe(0);
    expect(failures).toBe(3);
    dead = await AppointmentReminder.findOne({ appointment: second._id }).lean();
    expect(dead.attempts).toBe(3);
  } finally {
    notificationService.notify = originalNotify;
    env.reminderMaxAttempts = originalMax;
  }
});

test('backfill pages through large upcoming backlogs instead of stopping at the first batch', async () => {
  const originalBatch = env.reminderBackfillBatch;
  try {
    env.reminderBackfillBatch = 2;
    const date = h.dateIn(1);
    const created = [];
    for (let i = 0; i < 5; i += 1) {
      const hour = String(8 + i).padStart(2, '0');
      created.push(await book(h.at(date, `${hour}:00`)));
    }
    await AppointmentReminder.deleteMany({});
    expect(await backfillReminders(new Date())).toBe(5);
    expect(await AppointmentReminder.countDocuments({ appointment: { $in: created.map((a) => a._id) } })).toBe(5);
    expect(await backfillReminders(new Date())).toBe(0);
    for (const appointment of created) {
      expect(await AppointmentReminder.exists({ appointment: appointment._id })).toBeTruthy();
    }
  } finally {
    env.reminderBackfillBatch = originalBatch;
  }
});
