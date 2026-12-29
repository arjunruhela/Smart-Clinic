const router = require('express').Router();
const c = require('../controllers/discoveryController');
const validate = require('../middleware/validate');
const s = require('../validators/schemas');

// Public directory of approved organizations and doctors. No private data is returned.
router.get('/organizations', validate({ query: s.discoverOrgs }), c.listOrganizations);
router.get('/organizations/:id', validate({ params: s.idParam }), c.getOrganization);
router.get('/doctors', validate({ query: s.discoverDoctors }), c.listDoctors);
router.get('/doctors/:id', validate({ params: s.idParam }), c.getDoctor);
router.get('/meta', c.meta);

module.exports = router;
