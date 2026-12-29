const { aiConfig, isLlmConfigured } = require('../config/aiConfig');

/**
 * Optional OpenAI-compatible Chat Completions provider.
 *
 * Security notes:
 *  - The API key stays server-side and is never logged or returned.
 *  - The provider is only used for conversational phrasing / general Q&A. Every number,
 *    doctor, slot, appointment and organization fact is computed by backend services first.
 *  - When no key is configured (the default), callers use their deterministic fallbacks.
 */
class ProviderError extends Error {
  constructor(message, code = 'AI_PROVIDER_ERROR') {
    super(message);
    this.name = 'ProviderError';
    this.code = code;
  }
}

/**
 * Minimises free text before it can leave the server to an external provider. Direct
 * identifiers are replaced with placeholders; clinical meaning is otherwise preserved so the
 * model can still phrase the deterministic answer. This is a technical safeguard, not a
 * substitute for a DPA/legal assessment of the provider.
 */
function redactForExternal(text) {
  return String(text ?? '')
    // URLs (may contain tokens, ids or query strings).
    .replace(/https?:\/\/[^\s)]+/gi, '[link]')
    // Email addresses.
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
    // 12-digit government ids (Aadhaar-style, with optional spaces/hyphens).
    .replace(/\b\d{4}[\s-]?\d{4}[\s-]?\d{4}\b/g, '[id]')
    // 10+ digit numbers (phone numbers, account/order ids).
    .replace(/\b\d{10,}\b/g, '[number]')
    // Phone numbers with separators: +91 98765 43210, 98765-43210, etc.
    .replace(/(?<!\w)(?:\+?\d{1,3}[\s-]?)?(?:\d[\s-]?){9,13}\d(?!\w)/g, '[phone]');
}

function sanitizeMessages(messages = []) {
  return messages.map((message) => ({
    ...message,
    content: redactForExternal(message.content),
  }));
}

function isTimeout(error) {
  return error?.name === 'AbortError' || error?.name === 'TimeoutError';
}

async function complete({
  system, messages, json = false, maxTokens = aiConfig.maxTokens, temperature = 0.3,
}) {
  if (!isLlmConfigured()) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), aiConfig.timeoutMs);
  try {
    const response = await fetch(`${aiConfig.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiConfig.apiKey}`,
      },
      body: JSON.stringify({
        model: aiConfig.model,
        temperature,
        max_tokens: Math.min(4000, Math.max(32, maxTokens)),
        messages: [
          ...(system ? [{ role: 'system', content: system }] : []),
          ...sanitizeMessages(messages),
        ],
        ...(json && { response_format: { type: 'json_object' } }),
      }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const message = payload?.error?.message || `AI provider returned HTTP ${response.status}`;
      throw new ProviderError(String(message).slice(0, 240), 'AI_PROVIDER_ERROR');
    }
    const text = payload?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new ProviderError('AI provider returned an empty response', 'AI_PROVIDER_EMPTY');
    return {
      text,
      provider: aiConfig.provider,
      model: payload?.model || aiConfig.model,
      usage: {
        promptTokens: Number(payload?.usage?.prompt_tokens) || 0,
        completionTokens: Number(payload?.usage?.completion_tokens) || 0,
      },
    };
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (isTimeout(error)) throw new ProviderError('AI provider timed out', 'AI_PROVIDER_TIMEOUT');
    throw new ProviderError('AI provider is unreachable', 'AI_PROVIDER_UNREACHABLE');
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Calls the provider for general conversational text and returns `null` when the provider
 * is not configured or the call fails. Callers keep their deterministic reply either way.
 */
async function completeOrNull(options) {
  try {
    return await complete(options);
  } catch (error) {
    return { error: error.code || 'AI_PROVIDER_ERROR' };
  }
}

module.exports = {
  ProviderError,
  isLlmConfigured,
  complete,
  completeOrNull,
  aiConfig,
  redactForExternal,
  sanitizeMessages,
};
