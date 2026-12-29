const router = require('express').Router();
const c = require('../controllers/patientController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.post('/', authorize('receptionist', 'org_admin', 'admin'), validate({ body: s.patientRegister }), c.register);
router.get('/', authorize('receptionist', 'org_admin', 'admin'), validate({ query: s.patientSearch }), c.search);
router.get('/me/history', authorize('patient'), c.history);
router.get('/me/consultations', authorize('patient'), validate({ query: s.paging }), c.myConsultations);
router.get('/me/prescriptions', authorize('patient'), validate({ query: s.paging }), c.myPrescriptions);
router.get('/:id/history', authorize('patient', 'doctor'), validate({ params: s.idParam }), c.history);

module.exports = router;
