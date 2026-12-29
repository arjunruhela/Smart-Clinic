const router = require('express').Router();
const c = require('../controllers/aiController');
const s = require('../validators/aiSchemas');
const validate = require('../../middleware/validate');
const { authenticate, authorize } = require('../../middleware/auth');
const { aiLimiter } = require('../../middleware/rateLimit');

// Every AI endpoint is authenticated and rate limited. API keys never leave the backend.
router.use(aiLimiter, authenticate);

router.get('/config', c.config);

// Patient-facing assistants.
router.post('/chat', authorize('patient'), validate({ body: s.chatBody }), c.chat);
router.post('/appointment-assistant', authorize('patient'), validate({ body: s.appointmentBody }), c.appointmentAssistant);

// Admin analytics assistant (org_admin is always scoped to their own organization).
router.post('/analytics', authorize('admin', 'org_admin'), validate({ body: s.analyticsBody }), c.analytics);

// Conversation history: any authenticated user sees and manages only their own conversations.
router.get('/conversations', validate({ query: s.conversationList }), c.listConversations);
router.get('/conversations/:id', validate({ params: s.idParam }), c.getConversation);
router.delete('/conversations/:id', validate({ params: s.idParam }), c.deleteConversation);

module.exports = router;
