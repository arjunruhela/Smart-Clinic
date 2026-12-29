const router = require('express').Router();
const c = require('../controllers/authController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');

router.post('/register', authLimiter, validate({ body: s.register }), c.register);
router.post('/login', authLimiter, validate({ body: s.login }), c.login);
router.post('/logout', authenticate, c.logout);
router.get('/me', authenticate, c.me);
router.patch('/me', authenticate, validate({ body: s.profile }), c.updateMe);
router.patch('/password', authLimiter, authenticate, validate({ body: s.changePassword }), c.changePassword);

// Account lifecycle (rate-limited, single-use hashed tokens delivered by email).
router.post('/verify-email', authLimiter, validate({ body: s.tokenOnly }), c.verifyEmail);
router.post('/resend-verification', authLimiter, validate({ body: s.emailOnly }), c.resendVerification);
router.post('/forgot-password', authLimiter, validate({ body: s.emailOnly }), c.forgotPassword);
router.post('/reset-password', authLimiter, validate({ body: s.resetPassword }), c.resetPassword);
router.patch('/email', authLimiter, authenticate, validate({ body: s.changeEmail }), c.requestEmailChange);
router.post('/verify-email-change', authLimiter, validate({ body: s.tokenOnly }), c.verifyEmailChange);

module.exports = router;
