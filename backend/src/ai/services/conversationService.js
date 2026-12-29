const AiConversation = require('../../models/AiConversation');
const ApiError = require('../../utils/apiError');
const { aiConfig } = require('../config/aiConfig');

const MAX_TITLE = 80;
const MAX_STORED_TEXT = 4000;

const cleanText = (value, max = MAX_STORED_TEXT) => String(value || '').slice(0, max);

/** Loads a conversation only if it belongs to this user and scope. Other ids answer 404. */
async function loadOwnedConversation({ user, scope, conversationId }) {
  if (conversationId) {
    const conversation = await AiConversation.findOne({ _id: conversationId, user: user._id, scope });
    if (!conversation) throw ApiError.notFound('Conversation');
    return conversation;
  }
  return new AiConversation({ user: user._id, scope });
}

function makeTitle(text) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  if (!value) return 'New conversation';
  return value.length > MAX_TITLE ? `${value.slice(0, MAX_TITLE - 1)}…` : value;
}

/** Appends a message and keeps only the configured recent window. */
function appendMessage(conversation, message) {
  const firstUser = !conversation.messages.some((item) => item.role === 'user');
  conversation.messages.push({
    role: message.role,
    text: cleanText(message.text),
    ...(message.intent && { intent: String(message.intent).slice(0, 80) }),
    ...(message.data !== undefined && { data: message.data }),
    createdAt: message.createdAt || new Date(),
  });
  const limit = aiConfig.historyMessages;
  if (conversation.messages.length > limit) {
    conversation.messages.splice(0, conversation.messages.length - limit);
  }
  if (message.role === 'user' && firstUser) conversation.title = makeTitle(message.text);
  conversation.lastActiveAt = new Date();
  return conversation;
}

/** Records a request (and optional LLM usage) against the conversation for cost tracking. */
function recordUsage(conversation, { llm, error } = {}) {
  const usage = conversation.usage || {};
  usage.requests = (usage.requests || 0) + 1;
  if (llm && !llm.error) {
    usage.llmRequests = (usage.llmRequests || 0) + 1;
    usage.promptTokens = (usage.promptTokens || 0) + (llm.usage?.promptTokens || 0);
    usage.completionTokens = (usage.completionTokens || 0) + (llm.usage?.completionTokens || 0);
    usage.lastProvider = llm.provider || usage.lastProvider;
    usage.lastModel = llm.model || usage.lastModel;
  } else if (llm?.error) {
    usage.lastProvider = 'rules-fallback';
  } else {
    usage.lastProvider = 'rules';
  }
  if (error) usage.lastError = String(error).slice(0, 120);
  conversation.usage = usage;
}

/** Recent messages in provider format; bounded by contextMessages and max message length. */
function recentContext(conversation) {
  const limit = aiConfig.contextMessages;
  return conversation.messages
    .slice(-limit)
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .map((message) => ({
      role: message.role,
      content: cleanText(message.text, aiConfig.maxMessageChars),
    }));
}

function pendingIsActive(conversation, now = new Date()) {
  const pending = conversation.pendingAction;
  if (!pending) return false;
  return Boolean(pending.expiresAt && pending.expiresAt.getTime() > now.getTime());
}

function clearPending(conversation) {
  conversation.pendingAction = undefined;
  conversation.markModified('pendingAction');
}

async function saveConversation(conversation) {
  conversation.lastActiveAt = new Date();
  await conversation.save();
  return conversation;
}

/** Summary shape for the history list (no internal draft / pending action internals). */
function summary(conversation) {
  const last = conversation.messages[conversation.messages.length - 1];
  return {
    id: String(conversation._id),
    scope: conversation.scope,
    title: conversation.title,
    language: conversation.language,
    messageCount: conversation.messages.length,
    lastMessage: last ? { role: last.role, text: cleanText(last.text, 160), createdAt: last.createdAt } : null,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
  };
}

function detail(conversation) {
  return {
    ...summary(conversation),
    messages: conversation.messages.map((message) => ({
      role: message.role,
      text: message.text,
      ...(message.intent && { intent: message.intent }),
      ...(message.data !== undefined && { data: message.data }),
      createdAt: message.createdAt,
    })),
  };
}

async function listConversations({ user, scope, page = 1, limit = 20 }) {
  const filter = { user: user._id, ...(scope && { scope }) };
  const [items, total] = await Promise.all([
    AiConversation.find(filter).sort({ updatedAt: -1 }).skip((page - 1) * limit).limit(limit).lean(),
    AiConversation.countDocuments(filter),
  ]);
  return {
    items: items.map((item) => ({
      id: String(item._id),
      scope: item.scope,
      title: item.title,
      language: item.language,
      messageCount: item.messages?.length || 0,
      lastMessage: item.messages?.length
        ? {
          role: item.messages[item.messages.length - 1].role,
          text: cleanText(item.messages[item.messages.length - 1].text, 160),
          createdAt: item.messages[item.messages.length - 1].createdAt,
        }
        : null,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt,
    })),
    meta: { page, limit, total },
  };
}

async function getOwnedConversation({ user, id }) {
  const conversation = await AiConversation.findOne({ _id: id, user: user._id });
  if (!conversation) throw ApiError.notFound('Conversation');
  return conversation;
}

async function deleteOwnedConversation({ user, id }) {
  const result = await AiConversation.findOneAndDelete({ _id: id, user: user._id });
  if (!result) throw ApiError.notFound('Conversation');
  return { id: String(result._id), scope: result.scope };
}

module.exports = {
  loadOwnedConversation,
  appendMessage,
  recordUsage,
  recentContext,
  pendingIsActive,
  clearPending,
  saveConversation,
  summary,
  detail,
  listConversations,
  getOwnedConversation,
  deleteOwnedConversation,
  makeTitle,
};
