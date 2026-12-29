const Notification = require('../models/Notification');
const User = require('../models/User');
const { emit } = require('../sockets');
const { sendEmail } = require('./emailService');
const { sendPushToUser } = require('./pushService');
const logger = require('../utils/logger');

/**
 * Creates an in-app notification, pushes it over Socket.IO, and (optionally awaited) sends
 * email and browser push. `dedupeKey` makes retries idempotent.
 *
 * Returns `{ doc, delivery, duplicate }` or null on unexpected failure; notification problems
 * never undo the action that triggered them.
 */
async function notify(userId, {
  type, title, message, appointment, dedupeKey,
}, {
  push = false, awaitDelivery = false, link,
} = {}) {
  try {
    let doc;
    let duplicate = false;
    try {
      doc = await Notification.create({
        user: userId, type, title, message, appointment,
        ...(dedupeKey && { dedupeKey }),
      });
    } catch (err) {
      if (err.code === 11000 && dedupeKey) {
        doc = await Notification.findOne({ dedupeKey });
        duplicate = true;
      } else throw err;
    }
    if (duplicate) {
      return {
        duplicate: true,
        doc,
        delivery: { inApp: { status: 'skipped', at: new Date(), error: 'Already delivered' } },
      };
    }

    const emitted = emit(`user:${userId}`, 'notification:new', {
      id: doc.id, type, title, message, ...(appointment && { appointment: String(appointment) }),
    });
    const now = new Date();
    const base = {
      inApp: { status: 'sent', at: now, notificationId: doc._id },
      socket: { status: emitted ? 'sent' : 'skipped', at: now },
    };

    const finalize = async () => {
      const user = await User.findById(userId).select('email');
      const emailStatus = await sendEmail(user?.email, title, link ? `${message}\n\nOpen: ${link}` : message);
      let pushResult = { status: 'not_sent' };
      if (push) {
        pushResult = await sendPushToUser(String(userId), {
          title,
          body: message,
          tag: dedupeKey || String(doc._id),
          url: link || '/app',
          data: { appointmentId: appointment ? String(appointment) : undefined, type, notificationId: String(doc._id) },
        });
      }
      doc.emailStatus = emailStatus;
      if (push) doc.pushStatus = pushResult.status;
      await doc.save().catch(() => {});
      const at = new Date();
      return {
        email: { status: emailStatus, at },
        ...(push && {
          push: {
            status: pushResult.status, at, ...(pushResult.error && { error: pushResult.error }),
          },
        }),
      };
    };

    if (awaitDelivery) {
      const extra = await finalize();
      return { doc, delivery: { ...base, ...extra } };
    }
    // Email and push are sent in the background so requests are not held up by SMTP / push services.
    finalize().catch((err) => logger.warn(`Notification delivery update failed: ${err.message}`));
    return { doc, delivery: base };
  } catch (err) {
    logger.error(`Notification failed: ${err.message}`);
    return null;
  }
}

module.exports = { notify };
