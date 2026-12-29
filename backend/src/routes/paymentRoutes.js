const router = require('express').Router();
const c = require('../controllers/paymentController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

const PAYERS = authorize('patient', 'receptionist', 'org_admin', 'admin');

// Razorpay calls this endpoint directly (no bearer token); authenticity comes from the HMAC signature.
router.post('/razorpay/webhook', c.webhook);

router.get('/config', authenticate, c.config);
router.get('/', authenticate, authorize('patient', 'receptionist', 'org_admin', 'admin'), validate({ query: s.paymentList }), c.list);
router.post('/razorpay/order', authenticate, PAYERS, validate({ body: s.razorpayOrderBody }), c.createOrder);
router.post('/razorpay/verify', authenticate, PAYERS, validate({ body: s.razorpayVerifyBody }), c.verify);

module.exports = router;
