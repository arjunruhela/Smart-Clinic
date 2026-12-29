const router = require('express').Router();
const c = require('../controllers/adminController');
const privacy = require('../controllers/privacyController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

router.use(authenticate);
router.post('/staff', authorize('admin'), validate({ body: s.staffCreate }), c.createStaff);
router.get('/users', authorize('admin'), validate({ query: s.userList }), c.listUsers);
router.patch('/users/:id', authorize('admin'), validate({ params: s.idParam, body: s.userUpdate }), c.updateUser);
// Organization admins may view analytics and audit logs for their own organization only (scoped in controller).
router.get('/analytics', authorize('admin', 'org_admin'), validate({ query: s.analytics }), c.analytics);
router.get('/audit-logs', authorize('admin', 'org_admin'), validate({ query: s.auditList }), c.auditLogs);
router.get('/privacy-requests', authorize('admin'), validate({ query: s.privacyAdminList }), privacy.adminList);
router.patch('/privacy-requests/:id', authorize('admin'), validate({ params: s.idParam, body: s.privacyAdminUpdate }), privacy.adminUpdate);

module.exports = router;
