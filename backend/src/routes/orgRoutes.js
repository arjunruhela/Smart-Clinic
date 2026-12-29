const router = require('express').Router();
const c = require('../controllers/organizationController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');
const { authenticate, authorize } = require('../middleware/auth');

// Organization-admin tools. Every route is scoped to the caller's own organization.
router.use(authenticate, authorize('org_admin'));
router.get('/profile', c.profile);
router.patch('/profile', validate({ body: s.orgProfileUpdate }), c.updateProfile);
router.get('/dashboard', c.dashboard);
router.get('/staff', c.listStaff);
router.post('/staff', validate({ body: s.orgStaffCreate }), c.createStaff);
router.patch('/staff/:id', validate({ params: s.idParam, body: s.orgStaffUpdate }), c.updateStaff);

module.exports = router;
