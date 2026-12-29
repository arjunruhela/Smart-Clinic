const env = require('../../config/env');

// Central read-only view of the AI configuration. Secrets only ever live in env.ai.apiKey
// and are never returned to clients or written to logs.
const aiConfig = {
  provider: env.ai.provider,
  model: env.ai.model,
  timeoutMs: env.ai.timeoutMs,
  maxTokens: env.ai.maxTokens,
  contextMessages: env.ai.contextMessages,
  maxMessageChars: env.ai.maxMessageChars,
  historyMessages: env.ai.historyMessages,
  voiceProvider: env.ai.voiceProvider,
  rateLimitWindowMinutes: env.ai.rateLimitWindowMinutes,
  rateLimitMax: env.ai.rateLimitMax,
  apiKey: env.ai.apiKey,
  baseUrl: env.ai.baseUrl,
  externalOptIn: Boolean(env.ai.externalOptIn),
};

/**
 * True only when ALL external-processing gates are open:
 *  - the operator set AI_PROVIDER to an OpenAI-compatible provider,
 *  - a server-side API key is configured, and
 *  - the operator explicitly acknowledged external processing with AI_EXTERNAL_OPT_IN=true.
 * Without the explicit opt-in the app stays in deterministic rules mode even if a key exists.
 */
function isLlmConfigured() {
  return Boolean(aiConfig.externalOptIn)
    && Boolean(aiConfig.apiKey)
    && ['openai', 'openai-compatible', 'openai_compatible', 'compatible'].includes(aiConfig.provider);
}

/** Configuration that is safe to expose to authenticated clients (never the key). */
function publicConfig() {
  return {
    provider: isLlmConfigured() ? aiConfig.provider : 'rules',
    llmEnabled: isLlmConfigured(),
    model: isLlmConfigured() ? aiConfig.model : null,
    voiceProvider: aiConfig.voiceProvider,
    languages: ['en', 'hi'],
    maxMessageChars: aiConfig.maxMessageChars,
    externalProcessing: {
      enabled: isLlmConfigured(),
      requiresUserConsent: true,
      dataMinimization: 'Direct identifiers (emails, phone numbers, long numeric ids, URLs) are redacted before any external request; only the current conversation or verified analytics summary is sent.',
    },
  };
}

module.exports = { aiConfig, isLlmConfigured, publicConfig };
