const router = require('express').Router();
const c = require('../controllers/notificationController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate } = require('../middleware/auth');

router.use(authenticate);
router.get('/push/config', c.pushConfig);
router.post('/push/subscribe', validate({ body: s.pushSubscribe }), c.pushSubscribe);
router.post('/push/unsubscribe', validate({ body: s.pushUnsubscribe }), c.pushUnsubscribe);
router.get('/', validate({ query: s.notificationList }), c.list);
router.patch('/read-all', c.readAll);
router.patch('/:id/read', validate({ params: s.idParam }), c.read);

module.exports = router;
