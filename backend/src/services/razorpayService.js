const crypto = require('crypto');
const env = require('../config/env');

// Minimal Razorpay REST client + signature helpers. All secrets stay on the server;
// only the public key id is ever returned to the browser (via /payments/config).

const config = () => env.razorpay;
const isConfigured = () => Boolean(env.razorpay.keyId && env.razorpay.keySecret);
const isWebhookConfigured = () => Boolean(env.razorpay.webhookSecret);

async function request(method, path, body) {
  if (!isConfigured()) {
    const err = new Error('Razorpay is not configured');
    err.code = 'NOT_CONFIGURED';
    throw err;
  }
  const auth = Buffer.from(`${env.razorpay.keyId}:${env.razorpay.keySecret}`).toString('base64');
  let res;
  try {
    res = await fetch(`${env.razorpay.apiBase}${path}`, {
      method,
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      ...(body !== undefined && { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(12000),
    });
  } catch {
    const err = new Error('Could not reach the payment gateway');
    err.code = 'GATEWAY_UNREACHABLE';
    throw err;
  }
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    const err = new Error(data?.error?.description || `Payment gateway error (${res.status})`);
    err.code = 'GATEWAY_ERROR';
    err.gatewayStatus = res.status;
    err.gatewayCode = data?.error?.code;
    throw err;
  }
  return data;
}

// amountPaise is an integer amount in paise (INR 1.00 = 100).
const createOrder = ({ amountPaise, receipt, notes }) => request('POST', '/v1/orders', {
  amount: amountPaise,
  currency: 'INR',
  receipt,
  ...(notes && { notes }),
});

const fetchPayment = (paymentId) => request('GET', `/v1/payments/${encodeURIComponent(paymentId)}`);

const refundPayment = (paymentId, { amountPaise, notes } = {}) => request(
  'POST',
  `/v1/payments/${encodeURIComponent(paymentId)}/refund`,
  { ...(amountPaise != null && { amount: amountPaise }), ...(notes && { notes }) },
);

const safeEqual = (left, right) => {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
};

// Checkout handler signature: HMAC-SHA256("<order_id>|<payment_id>", key_secret).
function verifyCheckoutSignature({ orderId, paymentId, signature }) {
  if (!isConfigured() || !orderId || !paymentId || !signature) return false;
  const expected = crypto.createHmac('sha256', env.razorpay.keySecret)
    .update(`${orderId}|${paymentId}`).digest('hex');
  return safeEqual(signature, expected);
}

// Webhook signature: HMAC-SHA256(raw request body, webhook_secret).
function verifyWebhookSignature(rawBody, signature) {
  if (!isWebhookConfigured() || !rawBody || !signature) return false;
  const expected = crypto.createHmac('sha256', env.razorpay.webhookSecret)
    .update(rawBody).digest('hex');
  return safeEqual(signature, expected);
}

// Razorpay reports instruments such as "upi", "card", "netbanking", "wallet" (and others).
function mapMethod(method) {
  switch (String(method || '').toLowerCase()) {
    case 'upi': return 'upi';
    case 'card': return 'card';
    case 'netbanking': return 'netbanking';
    case 'wallet': return 'wallet';
    default: return 'razorpay';
  }
}

module.exports = {
  config,
  isConfigured,
  isWebhookConfigured,
  createOrder,
  fetchPayment,
  refundPayment,
  verifyCheckoutSignature,
  verifyWebhookSignature,
  mapMethod,
};
