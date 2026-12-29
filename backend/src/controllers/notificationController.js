const Notification = require('../models/Notification');
const PushSubscription = require('../models/PushSubscription');
const push = require('../services/pushService');
const env = require('../config/env');
const ApiError = require('../utils/apiError');
const { ok, paginate } = require('../utils/respond');

exports.list = async (req, res) => {
  const { type, ...page } = req.valid.query;
  const { items, meta } = await paginate(Notification, { user: req.user._id, ...(type && { type }) }, page);
  const unread = await Notification.countDocuments({ user: req.user._id, readAt: null });
  ok(res, items, 200, { ...meta, unread });
};

exports.read = async (req, res) => {
  const item = await Notification.findOneAndUpdate(
    { _id: req.valid.params.id, user: req.user._id }, { readAt: new Date() }, { returnDocument: 'after' },
  );
  if (!item) throw ApiError.notFound('Notification');
  ok(res, item);
};

exports.readAll = async (req, res) => {
  const result = await Notification.updateMany({ user: req.user._id, readAt: null }, { readAt: new Date() });
  ok(res, { updated: result.modifiedCount });
};

/* ---------------------------- browser push (Web Push) ---------------------------- */

exports.pushConfig = async (_req, res) => {
  const enabled = push.configured();
  ok(res, { enabled, publicKey: enabled ? env.vapid.publicKey : null });
};

exports.pushSubscribe = async (req, res) => {
  const { endpoint, keys, userAgent } = req.valid.body;
  // The endpoint identifies a browser install; re-subscribing moves it to the signed-in user.
  const sub = await PushSubscription.findOneAndUpdate(
    { endpoint },
    {
      $set: {
        user: req.user._id,
        keys: { p256dh: keys.p256dh, auth: keys.auth },
        failureCount: 0,
        ...(userAgent && { userAgent }),
      },
    },
    {
      upsert: true, returnDocument: 'after', setDefaultsOnInsert: true,
    },
  );
  ok(res, { id: sub._id, endpoint: sub.endpoint }, 201);
};

exports.pushUnsubscribe = async (req, res) => {
  const { endpoint } = req.valid.body;
  const result = endpoint
    ? await PushSubscription.deleteMany({ user: req.user._id, endpoint })
    : await PushSubscription.deleteMany({ user: req.user._id });
  ok(res, { removed: result.deletedCount });
};
