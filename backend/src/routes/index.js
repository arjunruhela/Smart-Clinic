const mongoose = require('mongoose');
const router = require('express').Router();
const lifecycle = require('../utils/lifecycle');

// Liveness: the process is up and serving HTTP. Never touches dependencies.
router.get('/health', (_req, res) => res.json({
  success: true,
  data: { status: 'ok', uptimeSeconds: Math.round(process.uptime()) },
}));

// Readiness: process is accepting traffic AND MongoDB answers a short ping.
router.get('/health/ready', async (_req, res) => {
  const notReady = () => res.status(503).json({
    success: false,
    error: { code: 'NOT_READY', message: 'Service is not ready' },
  });
  if (!lifecycle.isReady() || mongoose.connection.readyState !== 1) {
    notReady();
    return;
  }
  let timer;
  try {
    const timeout = new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('MongoDB ping timed out')), 1000);
    });
    await Promise.race([mongoose.connection.db.admin().command({ ping: 1 }), timeout]);
    res.json({ success: true, data: { status: 'ready' } });
  } catch {
    notReady();
  } finally {
    if (timer) clearTimeout(timer);
  }
});

router.use('/auth', require('./authRoutes'));
router.use('/privacy', require('./privacyRoutes'));
router.use('/organizations', require('./organizationRoutes'));
router.use('/org', require('./orgRoutes'));
router.use('/discover', require('./discoveryRoutes'));
router.use('/clinics', require('./clinicRoutes'));
router.use('/doctors', require('./doctorRoutes'));
router.use('/appointments', require('./appointmentRoutes'));
router.use('/patients', require('./patientRoutes'));
router.use('/prescriptions', require('./prescriptionRoutes'));
router.use('/waitlist', require('./waitlistRoutes'));
router.use('/notifications', require('./notificationRoutes'));
router.use('/payments', require('./paymentRoutes'));
// Invoices and billing reports live at /api/invoices and /api/billing/reports.
router.use('/', require('./billingRoutes'));
router.use('/admin', require('./adminRoutes'));
router.use('/ai', require('../ai/routes/aiRoutes'));

module.exports = router;
