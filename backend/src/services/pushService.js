const webpush = require('web-push');
const env = require('../config/env');
const PushSubscription = require('../models/PushSubscription');
const logger = require('../utils/logger');

const configured = () => Boolean(env.vapid.publicKey && env.vapid.privateKey);

if (configured()) {
  try {
    webpush.setVapidDetails(env.vapid.subject, env.vapid.publicKey, env.vapid.privateKey);
  } catch (err) {
    logger.error(`Invalid VAPID configuration: ${err.message}`);
  }
}

// Sends a browser push notification to every subscription registered by the user.
// In test / unconfigured environments this cleanly reports "skipped".
async function sendPushToUser(userId, payload) {
  if (!configured()) {
    return { status: 'skipped', sent: 0, failed: 0, error: 'VAPID keys not configured' };
  }
  const subs = await PushSubscription.find({ user: userId }).limit(20);
  if (!subs.length) return { status: 'skipped', sent: 0, failed: 0, error: 'No browser subscriptions' };

  let sent = 0;
  let failed = 0;
  const stale = [];
  await Promise.all(subs.map(async (sub) => {
    try {
      await webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth } },
        JSON.stringify(payload),
        { timeout: 8000 },
      );
      sent += 1;
      sub.lastUsedAt = new Date();
      sub.failureCount = 0;
      await sub.save().catch(() => {});
    } catch (err) {
      failed += 1;
      if ([404, 410].includes(err.statusCode)) stale.push(sub._id);
      else {
        sub.failureCount += 1;
        await sub.save().catch(() => {});
      }
    }
  }));
  if (stale.length) await PushSubscription.deleteMany({ _id: { $in: stale } }).catch(() => {});

  const status = sent > 0 ? (failed > 0 ? 'partial' : 'sent') : 'failed';
  return { status, sent, failed, ...(sent === 0 && failed > 0 ? { error: 'Push delivery failed' } : {}) };
}

module.exports = { configured, sendPushToUser };
