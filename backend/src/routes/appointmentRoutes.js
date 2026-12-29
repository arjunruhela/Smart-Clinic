const router = require('express').Router();
const c = require('../controllers/appointmentController');
const records = require('../controllers/consultationController');
const queue = require('../controllers/queueController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

const byId = validate({ params: s.idParam });
const withBody = (body) => validate({ params: s.idParam, body });
const FRONT_DESK = ['receptionist', 'org_admin', 'admin'];

router.use(authenticate);
router.get('/', validate({ query: s.appointmentList }), c.list);
router.post('/', authorize('patient', ...FRONT_DESK), validate({ body: s.book }), c.book);
router.post('/walk-in', authorize(...FRONT_DESK), validate({ body: s.walkIn }), c.walkIn);
router.get('/:id', byId, c.get);
router.patch('/:id/reschedule', authorize('patient', ...FRONT_DESK), withBody(s.reschedule), c.reschedule);
router.post('/:id/cancel', withBody(s.cancel), c.cancel);
router.post('/:id/check-in', authorize(...FRONT_DESK), byId, c.checkIn);
router.post('/:id/no-show', authorize(...FRONT_DESK, 'doctor'), byId, c.noShow);
router.post('/:id/start', authorize('doctor'), byId, c.start);
router.post('/:id/complete', authorize('doctor'), byId, c.complete);
router.get('/:id/queue-position', authorize('patient', ...FRONT_DESK, 'doctor'), byId, queue.position);
router.put('/:id/consultation', authorize('doctor'), withBody(s.consultation), records.save);
router.get('/:id/consultation', authorize('doctor', 'patient'), byId, records.get);
router.post('/:id/prescriptions', authorize('doctor'), withBody(s.prescription), records.issuePrescription);

module.exports = router;
