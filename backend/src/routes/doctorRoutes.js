const router = require('express').Router();
const c = require('../controllers/doctorController');
const queue = require('../controllers/queueController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

const byId = validate({ params: s.idParam });
const managers = authorize('admin', 'org_admin', 'doctor');

router.use(authenticate);
router.get('/', validate({ query: s.doctorList }), c.list);
router.post('/', authorize('admin', 'org_admin'), validate({ body: s.doctorCreate }), c.create);
router.get('/:id', byId, c.get);
router.patch('/:id', managers, validate({ params: s.idParam, body: s.doctorUpdate }), c.update);
router.get('/:id/availability', byId, c.availability);
router.put('/:id/availability', managers, validate({ params: s.idParam, body: s.weekly }), c.setWeekly);
router.post('/:id/leaves', managers, validate({ params: s.idParam, body: s.leave }), c.addLeave);
router.delete('/:id/availability/:availabilityId', managers, validate({ params: s.availabilityParam }), c.removeAvailability);
router.get('/:id/slots', validate({ params: s.idParam, query: s.slotsQuery }), c.slots);
router.get('/:id/queue', authorize('admin', 'org_admin', 'doctor', 'receptionist'), byId, queue.doctorQueue);

module.exports = router;
