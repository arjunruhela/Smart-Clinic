const ApiError = require('../../utils/apiError');
const { aiConfig } = require('../config/aiConfig');
const { detectLanguage } = require('../config/lexicon');
const chatService = require('./chatService');
const appointmentAssistantService = require('./appointmentAssistantService');

/**
 * Voice assistant helpers.
 *
 * Speech recognition and speech synthesis run in the browser (Web Speech API) so no audio is
 * uploaded or stored and the browser can fall back to typed text whenever the microphone or
 * speech engine is unavailable. This service normalises the recognised transcript, detects the
 * spoken language (English / Hindi) and routes the text through the exact same authenticated AI
 * services as typed messages, so answers are identical and always based on real data.
 */

const MAX_TRANSCRIPT_CHARS = 1500;
const VOICE_LOCALES = { en: 'en-IN', hi: 'hi-IN' };

/** Cleans a raw speech transcript: strips control characters and collapses whitespace. */
function normalizeTranscript(input, maxChars = MAX_TRANSCRIPT_CHARS) {
  const text = String(input || '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!text) throw ApiError.badRequest('No speech transcript was provided');
  return text.slice(0, Math.max(200, Math.min(4000, maxChars)));
}

/** Client-facing voice capabilities for a language. Never contains secrets. */
function voiceMeta(lang = 'en') {
  const language = lang === 'hi' ? 'hi' : 'en';
  return {
    enabled: true,
    language,
    locale: VOICE_LOCALES[language],
    recognition: 'browser',
    synthesis: 'browser',
    provider: aiConfig.voiceProvider,
    ttsProvider: 'browser',
    inputMode: 'voice',
    requiresTranscriptConfirmation: true,
    textFallback: true,
    note: 'Speech recognition and playback use the browser Web Speech API; if the microphone or speech engine is unavailable, type your message instead.',
  };
}

/** Voice configuration included in GET /api/ai/config. */
function voiceConfig() {
  return {
    provider: aiConfig.voiceProvider,
    recognition: 'browser',
    synthesis: 'browser',
    languages: [
      { code: 'en', locale: 'en-IN', label: 'English' },
      { code: 'hi', locale: 'hi-IN', label: 'हिन्दी' },
    ],
    transcriptConfirmation: true,
    textFallback: true,
    locales: VOICE_LOCALES,
  };
}

/** Adds the voice descriptor to a service response produced from a voice input. */
function attachVoice(response, language) {
  if (!response || typeof response !== 'object') return response;
  return { ...response, voice: voiceMeta(response.language || language) };
}

/**
 * Optional single entry point for voice turns. `mode` picks the general chat assistant or the
 * appointment booking assistant; the transcript is treated exactly like typed text.
 */
async function handle({
  mode = 'chat',
  user,
  transcript,
  language,
  confirmed = true,
  conversationId,
  location,
  selection,
  confirmAction,
  req,
}) {
  const message = normalizeTranscript(transcript, aiConfig.maxMessageChars);
  const lang = detectLanguage(message, language);
  const common = {
    user,
    message,
    language: lang,
    conversationId,
    location,
    inputMode: 'voice',
    req,
  };
  if (mode === 'appointment') {
    const result = await appointmentAssistantService.handle({
      ...common,
      selection,
      confirm: confirmAction === true ? true : undefined,
    });
    return { ...attachVoice(result, lang), transcript: { text: message, language: lang, confirmed: Boolean(confirmed) } };
  }
  const result = await chatService.chat(common);
  return { ...attachVoice(result, lang), transcript: { text: message, language: lang, confirmed: Boolean(confirmed) } };
}

module.exports = {
  normalizeTranscript,
  voiceMeta,
  voiceConfig,
  attachVoice,
  handle,
  VOICE_LOCALES,
  MAX_TRANSCRIPT_CHARS,
};
