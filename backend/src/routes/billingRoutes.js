const router = require('express').Router();
const c = require('../controllers/billingController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

const VIEWERS = authorize('patient', 'doctor', 'receptionist', 'org_admin', 'admin');
const STAFF = authorize('receptionist', 'org_admin', 'admin');

// Mounted at /api so the documented paths stay /api/invoices and /api/billing/reports.
router.get('/billing/reports', authenticate, authorize('receptionist', 'org_admin', 'admin'), validate({ query: s.billingReportQuery }), c.reports);

router.get('/invoices', authenticate, VIEWERS, validate({ query: s.invoiceList }), c.list);
router.post('/invoices', authenticate, STAFF, validate({ body: s.invoiceCreate }), c.create);
router.get('/invoices/:id', authenticate, VIEWERS, validate({ params: s.idParam }), c.get);
router.patch('/invoices/:id', authenticate, STAFF, validate({ params: s.idParam, body: s.invoiceUpdate }), c.update);
router.post('/invoices/:id/finalize', authenticate, STAFF, validate({ params: s.idParam }), c.finalize);
router.post('/invoices/:id/payments', authenticate, STAFF, validate({ params: s.idParam, body: s.paymentRecord }), c.recordPayment);
router.post('/invoices/:id/refund', authenticate, authorize('admin', 'org_admin'), validate({ params: s.idParam, body: s.refundBody }), c.refund);
router.get('/invoices/:id/pdf', authenticate, VIEWERS, validate({ params: s.idParam }), c.pdf);

module.exports = router;
