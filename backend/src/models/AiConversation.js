const { Schema, model } = require('mongoose');
const env = require('../config/env');

// One AI conversation belongs to exactly one user and one feature scope.
// `scope` separates the general healthcare assistant, the appointment assistant and
// the admin analytics assistant so each can keep its own draft / pending action.
const SCOPES = ['chat', 'appointment', 'analytics'];

const messageSchema = new Schema({
  role: { type: String, enum: ['user', 'assistant'], required: true },
  // User messages are stored trimmed and length-limited; assistant messages hold the reply text.
  text: { type: String, required: true, maxlength: 6000 },
  intent: { type: String, maxlength: 80 },
  // Structured payload (cards, tables, chart data) needed to re-render history faithfully.
  data: Schema.Types.Mixed,
  createdAt: { type: Date, default: Date.now },
}, { _id: false });

const pendingActionSchema = new Schema({
  token: String,
  type: { type: String, enum: ['book', 'cancel', 'reschedule'], required: true },
  // Resolved server-side parameters (doctorId, startAt, appointmentId ...). Never trusted from the client.
  params: Schema.Types.Mixed,
  summary: String,
  expiresAt: Date,
}, { _id: false });

const usageSchema = new Schema({
  requests: { type: Number, default: 0 },
  llmRequests: { type: Number, default: 0 },
  promptTokens: { type: Number, default: 0 },
  completionTokens: { type: Number, default: 0 },
  lastProvider: String,
  lastModel: String,
}, { _id: false });

const aiConversationSchema = new Schema({
  user: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  scope: { type: String, enum: SCOPES, required: true },
  title: { type: String, maxlength: 120, default: 'New conversation' },
  language: { type: String, enum: ['en', 'hi'], default: 'en' },
  messages: { type: [messageSchema], default: [] },
  // Appointment assistant workflow draft (specialization, doctorId, date, slots ...).
  draft: Schema.Types.Mixed,
  pendingAction: { type: pendingActionSchema, default: undefined },
  // Organization scope chosen for an analytics conversation (super admin only).
  organization: { type: Schema.Types.ObjectId, ref: 'Clinic' },
  usage: { type: usageSchema, default: () => ({}) },
  lastActiveAt: { type: Date, default: Date.now },
}, { timestamps: true });

aiConversationSchema.index({ user: 1, scope: 1, updatedAt: -1 });
aiConversationSchema.index({ updatedAt: -1 });
// Configurable retention for sensitive chat content. 0 disables automatic expiry.
if (env.retention.aiConversationDays > 0) {
  aiConversationSchema.index(
    { updatedAt: 1 },
    { name: 'ai_conversation_ttl', expireAfterSeconds: env.retention.aiConversationDays * 86400, partialFilterExpression: { updatedAt: { $type: 'date' } } },
  );
}

aiConversationSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.__v;
    return ret;
  },
});

const AiConversation = model('AiConversation', aiConversationSchema);
AiConversation.SCOPES = SCOPES;
module.exports = AiConversation;
