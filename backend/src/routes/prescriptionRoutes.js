const router = require('express').Router();
const c = require('../controllers/consultationController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.get('/:id/pdf', authorize('patient', 'doctor'), validate({ params: s.idParam }), c.getPrescriptionPdf);
router.get('/:id', authorize('patient', 'doctor'), validate({ params: s.idParam }), c.getPrescription);
router.put('/:id', authorize('doctor'), validate({ params: s.idParam, body: s.prescriptionUpdate }), c.updatePrescription);
router.post('/:id/revoke', authorize('doctor'), validate({ params: s.idParam, body: s.revoke }), c.revokePrescription);

module.exports = router;
