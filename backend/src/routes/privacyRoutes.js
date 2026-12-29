const router = require('express').Router();
const c = require('../controllers/privacyController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');

// The privacy notice is public so it can be read before creating an account.
router.get('/notice', authLimiter, c.notice);

router.use(authenticate);
router.post('/consent', validate({ body: s.consentAccept }), c.acceptConsent);
router.post('/consent/withdraw', validate({ body: s.consentWithdraw }), c.withdrawConsent);
router.get('/export', c.exportData);
router.get('/requests', validate({ query: s.paging }), c.listRequests);
router.post('/requests', validate({ body: s.privacyRequest }), c.createRequest);

module.exports = router;
