const router = require('express').Router();
const c = require('../controllers/clinicController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/', validate({ query: s.paging }), c.list);
router.get('/:id', validate({ params: s.idParam }), c.get);
router.post('/', authorize('admin'), validate({ body: s.clinicCreate }), c.create);
router.patch('/:id', authorize('admin'), validate({ params: s.idParam, body: s.clinicUpdate }), c.update);

module.exports = router;
