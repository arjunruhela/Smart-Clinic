const Appointment = require('../models/Appointment');
const AppointmentReminder = require('../models/AppointmentReminder');
const Doctor = require('../models/Doctor');
const Clinic = require('../models/Clinic');
const User = require('../models/User');
const env = require('../config/env');
const notificationService = require('./notificationService');
const { sweepWaitlist } = require('./waitlistService');
const logger = require('../utils/logger');
const time = require('../utils/time');

const MINUTE = 60 * 1000;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const STALE_CLAIM_MS = 5 * MINUTE;

function localParts(instant, offsetMinutes) {
  const shifted = new Date(new Date(instant).getTime() + offsetMinutes * MINUTE);
  const hh = shifted.getUTCHours();
  const mm = shifted.getUTCMinutes();
  const hour12 = hh % 12 || 12;
  const timeLabel = `${hour12}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'PM' : 'AM'}`;
  const dateLabel = `${DAYS[shifted.getUTCDay()]}, ${shifted.getUTCDate()} ${MONTHS[shifted.getUTCMonth()]} ${shifted.getUTCFullYear()}`;
  return {
    dateISO: shifted.toISOString().slice(0, 10),
    dateLabel,
    timeLabel,
  };
}

const offsetLabel = (offset) => {
  const abs = Math.abs(offset);
  const pad = (n) => String(n).padStart(2, '0');
  return `GMT${offset < 0 ? '-' : '+'}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
};

// Builds the reminder text from live data. All times are rendered in the organization's own
// timezone (IANA zone with DST when configured, else its fixed UTC offset) so the wording is
// correct regardless of where the server runs or of daylight-saving transitions.
async function buildReminderContext(appointment) {
  const [patient, doctor, clinic] = await Promise.all([
    User.findById(appointment.patient).select('name').lean(),
    Doctor.findById(appointment.doctor).select('specialization user').populate('user', 'name').lean(),
    Clinic.findById(appointment.clinic).lean(),
  ]);
  // Offset at the appointment instant (not "now") so future DST changes are handled.
  const offset = time.offsetMinutesFor(appointment.startAt, clinic);
  const { dateISO, dateLabel, timeLabel } = localParts(appointment.startAt, offset);
  const orgName = clinic?.name || 'the clinic';
  const orgAddress = [clinic?.address, clinic?.city, clinic?.state, clinic?.pincode].filter(Boolean).join(', ');
  const doctorName = doctor?.user?.name || 'your doctor';
  const specialization = doctor?.specialization ? ` (${doctor.specialization})` : '';
  const patientName = patient?.name || 'there';
  return {
    patientName,
    doctorName,
    specialization,
    orgName,
    orgAddress: orgAddress || 'address on file',
    orgPhone: clinic?.phone || '',
    dateISO,
    dateLabel,
    timeLabel,
    timeZone: offsetLabel(offset),
    message: `Hi ${patientName}, this is a reminder for your appointment with ${doctorName}${specialization} on ${dateLabel} at ${timeLabel} (${offsetLabel(offset)}) at ${orgName}, ${orgAddress || 'address on file'}. Please arrive 10 minutes early.`,
  };
}

const leadTitle = (leadMinutes) => {
  if (leadMinutes === 60) return 'Appointment in 1 hour';
  if (leadMinutes % 60 === 0) return `Appointment in ${leadMinutes / 60} hours`;
  return `Appointment in ${leadMinutes} minutes`;
};

/**
 * Creates or moves the persistent reminder task for an appointment so that it fires
 * `leadMinutes` before `startAt`. Safe to call repeatedly (idempotent per appointment).
 */
async function scheduleReminder(appointment, { leadMinutes } = {}) {
  if (!appointment?._id) return null;
  const startAt = new Date(appointment.startAt);
  const lead = leadMinutes ?? env.reminderLeadMinutes;
  if (Number.isNaN(startAt.getTime()) || startAt.getTime() <= Date.now()) return null;
  const scheduledFor = new Date(startAt.getTime() - lead * MINUTE);
  const update = {
    $set: {
      clinic: appointment.clinic,
      patient: appointment.patient,
      doctor: appointment.doctor,
      forStartAt: startAt,
      scheduledFor,
      leadMinutes: lead,
      status: 'scheduled',
      attempts: 0,
      delivery: {},
    },
    $unset: {
      claimedAt: 1, sentAt: 1, cancelledAt: 1, cancelReason: 1, lastError: 1, nextAttemptAt: 1,
    },
  };
  try {
    return await AppointmentReminder.findOneAndUpdate(
      { appointment: appointment._id },
      update,
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
  } catch (err) {
    if (err.code !== 11000) throw err;
    return AppointmentReminder.findOneAndUpdate({ appointment: appointment._id }, update, { returnDocument: 'after' });
  }
}

// Never allowed to break the booking / reschedule / cancel action that triggered it.
async function safeSchedule(appointment, opts) {
  try {
    return await scheduleReminder(appointment, opts);
  } catch (err) {
    logger.error(`Could not schedule reminder: ${err.message}`);
    return null;
  }
}

async function cancelReminder(appointmentId, reason = 'cancelled') {
  try {
    return await AppointmentReminder.updateOne(
      { appointment: appointmentId, status: { $in: ['scheduled', 'processing', 'failed'] } },
      { $set: { status: 'cancelled', cancelledAt: new Date(), cancelReason: reason } },
    );
  } catch (err) {
    logger.error(`Could not cancel reminder: ${err.message}`);
    return null;
  }
}

// Restart safety: appointments booked before the reminder task existed (or whose task was
// lost) are enrolled. The scan is paginated by _id so large backlogs beyond one batch are
// fully covered without loading everything into memory.
async function backfillReminders(now = new Date()) {
  try {
    const batchSize = Math.max(1, env.reminderBackfillBatch || 500);
    let enrolled = 0;
    let lastId = null;
    for (;;) {
      const batch = await Appointment.find({
        status: 'booked',
        startAt: { $gt: now },
        reminderSentAt: null,
        ...(lastId && { _id: { $gt: lastId } }),
      }).sort({ _id: 1 }).limit(batchSize);
      if (!batch.length) break;
      for (const appointment of batch) {
        const hasTask = await AppointmentReminder.exists({ appointment: appointment._id });
        if (!hasTask) {
          await scheduleReminder(appointment);
          enrolled += 1;
        }
      }
      lastId = batch[batch.length - 1]._id;
      if (batch.length < batchSize) break;
    }
    return enrolled;
  } catch (err) {
    logger.error(`Reminder backfill failed: ${err.message}`);
    return 0;
  }
}

// Exponential backoff for retryable delivery failures: 1m, 2m, 4m ... capped at 60m.
function retryDelayMs(attempts) {
  const exponent = Math.max(0, Math.min(10, Number(attempts || 1) - 1));
  return Math.min(60 * MINUTE, MINUTE * (2 ** exponent));
}

async function settleFailure(reminder, now, {
  error, delivery,
}) {
  const attempts = Number(reminder.attempts || 1);
  const maxAttempts = Math.max(1, env.reminderMaxAttempts || 5);
  const terminal = attempts >= maxAttempts;
  const update = {
    $set: {
      status: terminal ? 'failed' : 'scheduled',
      lastError: String(error || 'Delivery failed').slice(0, 500),
      ...(delivery && { delivery }),
      ...(!terminal && { nextAttemptAt: new Date(now.getTime() + retryDelayMs(attempts)) }),
    },
    $unset: { claimedAt: 1, ...(terminal && { nextAttemptAt: 1 }) },
  };
  await AppointmentReminder.updateOne({ _id: reminder._id }, update);
  if (terminal) logger.warn(`Reminder ${reminder._id} permanently failed after ${attempts} attempts: ${error}`);
}

/**
 * Claims and delivers every reminder that is due at `now`. Each task is claimed atomically,
 * so two server instances (or overlapping ticks) cannot send the same reminder twice, and the
 * notification carries a dedupe key as a second line of defence. Returns the number of
 * reminders processed successfully.
 */
async function sendDueReminders(now = new Date()) {
  // Release tasks abandoned by a crashed worker so they can be retried.
  await AppointmentReminder.updateMany(
    { status: 'processing', claimedAt: { $lt: new Date(now.getTime() - STALE_CLAIM_MS) } },
    { $set: { status: 'scheduled' }, $unset: { claimedAt: 1 } },
  );

  let sent = 0;
  for (;;) {
    // Claim before sending: the status transition guarantees exclusive ownership. Retryable
    // failures carry nextAttemptAt (backoff) and are not claimed again before it is due.
    const reminder = await AppointmentReminder.findOneAndUpdate(
      {
        status: 'scheduled',
        scheduledFor: { $lte: now },
        forStartAt: { $gt: now },
        $or: [{ nextAttemptAt: { $exists: false } }, { nextAttemptAt: { $lte: now } }],
      },
      {
        $set: { status: 'processing', claimedAt: now },
        $inc: { attempts: 1 },
        $unset: { nextAttemptAt: 1 },
      },
      { sort: { scheduledFor: 1 }, returnDocument: 'after' },
    );
    if (!reminder) break;

    const appointment = await Appointment.findById(reminder.appointment);
    // Rescheduled / cancelled after this task was claimed: reconcile instead of sending stale text.
    if (!appointment || appointment.status !== 'booked' || appointment.startAt.getTime() !== reminder.forStartAt.getTime()) {
      if (appointment && appointment.status === 'booked' && appointment.startAt.getTime() > now.getTime()) {
        const scheduledFor = new Date(appointment.startAt.getTime() - (reminder.leadMinutes || env.reminderLeadMinutes) * MINUTE);
        await AppointmentReminder.updateOne({ _id: reminder._id }, {
          $set: {
            status: 'scheduled', forStartAt: appointment.startAt, scheduledFor,
            clinic: appointment.clinic, patient: appointment.patient, doctor: appointment.doctor,
          },
          $unset: { claimedAt: 1 },
        });
      } else {
        await AppointmentReminder.updateOne({ _id: reminder._id }, {
          $set: {
            status: 'cancelled', cancelledAt: now,
            cancelReason: appointment ? `appointment_${appointment.status}` : 'appointment_missing',
          },
        });
      }
      continue;
    }

    try {
      const ctx = await buildReminderContext(appointment);
      const lead = reminder.leadMinutes || env.reminderLeadMinutes;
      const result = await notificationService.notify(appointment.patient, {
        type: 'reminder',
        title: leadTitle(lead),
        message: ctx.message,
        appointment: appointment._id,
        dedupeKey: `reminder:${appointment._id}:${appointment.startAt.toISOString()}`,
      }, { push: true, awaitDelivery: true, link: '/appointments' });

      const delivery = result?.delivery || { inApp: { status: 'failed', error: 'Notification failed', at: now } };
      const inAppOk = ['sent', 'skipped'].includes(delivery.inApp?.status);
      if (inAppOk) {
        await AppointmentReminder.updateOne({ _id: reminder._id }, {
          $set: { status: 'sent', sentAt: new Date(), delivery },
          $unset: { claimedAt: 1, lastError: 1 },
        });
        await Appointment.updateOne({ _id: appointment._id }, { $set: { reminderSentAt: new Date() } });
        sent += 1;
      } else {
        await settleFailure(reminder, now, {
          error: delivery.inApp?.error || 'Delivery failed',
          delivery,
        });
      }
    } catch (err) {
      logger.error(`Reminder delivery failed: ${err.message}`);
      await settleFailure(reminder, now, { error: err.message }).catch(() => {});
    }
  }

  // Appointments that already started no longer need a pending reminder.
  await AppointmentReminder.updateMany(
    { status: 'scheduled', forStartAt: { $lte: now } },
    { $set: { status: 'expired', cancelledAt: now, cancelReason: 'appointment_started' } },
  );
  return sent;
}

function startJobs() {
  let backfilled = false;
  const run = async () => {
    try {
      if (!backfilled) {
        await backfillReminders();
        backfilled = true;
      }
      await sendDueReminders();
      await sweepWaitlist();
    } catch (err) {
      logger.error(`Scheduled job failed: ${err.message}`);
    }
  };
  run();
  const timer = setInterval(run, 60 * 1000);
  return () => clearInterval(timer);
}

module.exports = {
  sendDueReminders,
  startJobs,
  scheduleReminder,
  safeSchedule,
  cancelReminder,
  backfillReminders,
  buildReminderContext,
  localParts,
  offsetLabel,
  retryDelayMs,
};
