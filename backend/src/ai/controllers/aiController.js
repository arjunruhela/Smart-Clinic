const { ok } = require('../../utils/respond');
const { audit } = require('../../services/auditService');
const { publicConfig } = require('../config/aiConfig');
const chatService = require('../services/chatService');
const appointmentAssistantService = require('../services/appointmentAssistantService');
const analyticsAssistantService = require('../services/analyticsAssistantService');
const voiceAssistantService = require('../services/voiceAssistantService');
const conversations = require('../services/conversationService');

function withVoiceIfNeeded(result, body) {
  if (body.inputMode !== 'voice') return result;
  return {
    ...voiceAssistantService.attachVoice(result, result.language),
    transcript: { confirmed: body.transcriptConfirmed !== false },
  };
}

exports.config = async (_req, res) => {
  ok(res, {
    ...publicConfig(),
    voice: voiceAssistantService.voiceConfig(),
    features: {
      chat: true, appointmentAssistant: true, voice: true, analytics: true,
    },
    disclaimer: chatService.DISCLAIMER,
    suggestions: {
      chat: chatService.SUGGESTIONS,
      appointment: appointmentAssistantService.SUGGESTIONS,
      analytics: analyticsAssistantService.ALL_SUGGESTIONS,
    },
  });
};

exports.chat = async (req, res) => {
  const body = req.valid.body;
  const result = await chatService.chat({
    user: req.user,
    message: body.message,
    language: body.language,
    conversationId: body.conversationId,
    location: body.location,
    inputMode: body.inputMode || 'text',
    req,
  });
  ok(res, withVoiceIfNeeded(result, body));
};

exports.appointmentAssistant = async (req, res) => {
  const body = req.valid.body;
  const result = await appointmentAssistantService.handle({
    user: req.user,
    message: body.message,
    language: body.language,
    conversationId: body.conversationId,
    location: body.location,
    selection: body.selection,
    confirm: body.confirm,
    inputMode: body.inputMode || 'text',
    req,
  });
  ok(res, withVoiceIfNeeded(result, body));
};

exports.analytics = async (req, res) => {
  const body = req.valid.body;
  const result = await analyticsAssistantService.handle({
    user: req.user,
    question: body.question,
    conversationId: body.conversationId,
    language: body.language,
    range: body.range,
    clinicId: body.clinicId,
    req,
  });
  ok(res, result);
};

exports.listConversations = async (req, res) => {
  const { scope, page, limit } = req.valid.query;
  const { items, meta } = await conversations.listConversations({
    user: req.user, scope, page, limit,
  });
  ok(res, { items }, 200, meta);
};

exports.getConversation = async (req, res) => {
  const conversation = await conversations.getOwnedConversation({
    user: req.user, id: req.valid.params.id,
  });
  ok(res, conversations.detail(conversation));
};

exports.deleteConversation = async (req, res) => {
  const { id } = req.valid.params;
  const removed = await conversations.deleteOwnedConversation({ user: req.user, id });
  await audit(req, 'ai.conversation_deleted', 'AiConversation', id, {
    metadata: { scope: removed.scope },
  });
  ok(res, { id: removed.id, deleted: true });
};
