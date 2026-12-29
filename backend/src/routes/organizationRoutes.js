const router = require('express').Router();
const c = require('../controllers/organizationController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');
const { authLimiter } = require('../middleware/rateLimit');

// Public self-registration: creates a pending organization and its owner (org_admin) account.
router.post('/register', authLimiter, validate({ body: s.orgRegister }), c.register);

// Platform (super) administrator review tools.
router.get('/', authenticate, authorize('admin'), validate({ query: s.orgList }), c.list);
router.get('/:id', authenticate, authorize('admin'), validate({ params: s.idParam }), c.get);
router.patch('/:id/review', authenticate, authorize('admin'), validate({ params: s.idParam, body: s.orgReview }), c.review);

module.exports = router;
