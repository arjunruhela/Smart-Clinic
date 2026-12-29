const router = require('express').Router();
const c = require('../controllers/waitlistController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate, authorize('patient'));
router.post('/', validate({ body: s.waitlistJoin }), c.join);
router.get('/', validate({ query: s.paging }), c.mine);
router.delete('/:id', validate({ params: s.idParam }), c.leave);
router.post('/:id/claim', validate({ params: s.idParam, body: s.claim }), c.claim);

module.exports = router;
