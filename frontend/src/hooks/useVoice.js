import {
  useCallback, useEffect, useRef, useState,
} from 'react';

/**
 * Browser voice helpers for the SmartClinic AI assistants.
 *
 * Speech recognition and speech synthesis use the Web Speech API that ships with the browser.
 * IMPORTANT PRIVACY NOTE: browser implementations of SpeechRecognition commonly send the
 * recorded audio to the browser vendor's own speech service for transcription, so audio may
 * leave the device depending on the browser and OS — the web page does not control that.
 * The recognised transcript is only placed in the composer for the user to review and edit;
 * nothing is sent to SmartClinic until the user explicitly sends it. Callers must explain this
 * and obtain explicit consent before starting the microphone, and always offer typing as an
 * equivalent alternative. When the API is missing (or the microphone is blocked), callers
 * fall back to the normal text composer.
 */

export const VOICE_PRIVACY_NOTICE =
  "Voice input uses your browser's speech recognition. Depending on your browser and device, "
  + "the audio may be sent to the browser vendor's servers to turn speech into text. The "
  + "recognised text is shown in the message box for you to review and edit before anything "
  + 'is sent to SmartClinic. You can always type instead.';

const getRecognitionCtor = () => {
  if (typeof window === 'undefined') return null;
  return window.SpeechRecognition || window.webkitSpeechRecognition || null;
};

export const speechRecognitionSupported = () => Boolean(getRecognitionCtor());

export const speechSynthesisSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export const localeFor = (lang) => (lang === 'hi' ? 'hi-IN' : 'en-IN');

/** Friendly, actionable messages for the Web Speech error codes. */
export function voiceErrorMessage(code) {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone access was blocked. Allow microphone permission for this site in your browser settings, then try again — or type your message instead.';
    case 'no-speech':
      return 'No speech was detected. Tap the microphone and try again, or type your message instead.';
    case 'audio-capture':
      return 'No microphone was found. Connect a microphone or type your message instead.';
    case 'network':
      return 'The browser speech service could not be reached. Please try again or type your message instead.';
    case 'language-not-supported':
      return 'Voice recognition for this language is not available in this browser. Please type your message instead.';
    case 'unsupported':
      return 'Voice input is not supported in this browser. Please type your message instead.';
    case 'start-failed':
      return 'The microphone could not be started. Close other apps using it, or type your message instead.';
    default:
      return 'Voice input stopped unexpectedly. Please try again or type your message instead.';
  }
}

/**
 * One-shot speech recognition. `onFinal(text)` receives the recognised transcript; it is NEVER
 * sent automatically — the caller shows it in the composer so the user can review and confirm.
 */
export function useSpeechInput({ onFinal, onError } = {}) {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const recRef = useRef(null);
  const finalRef = useRef('');
  const errorRef = useRef(null);
  const cancelledRef = useRef(false);
  const callbacksRef = useRef({ onFinal, onError });
  callbacksRef.current = { onFinal, onError };

  const supported = speechRecognitionSupported();

  const stop = useCallback(() => {
    cancelledRef.current = true;
    try {
      recRef.current?.stop();
    } catch { /* already stopped */ }
    setListening(false);
    setInterim('');
  }, []);

  const start = useCallback((lang = 'en') => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      callbacksRef.current.onError?.('unsupported');
      return false;
    }
    try {
      recRef.current?.abort();
    } catch { /* ignore */ }
    const rec = new Ctor();
    rec.lang = localeFor(lang);
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    finalRef.current = '';
    errorRef.current = null;
    cancelledRef.current = false;
    rec.onresult = (event) => {
      let interimText = '';
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const chunk = result[0]?.transcript || '';
        if (result.isFinal) finalRef.current += chunk;
        else interimText += chunk;
      }
      setInterim(interimText);
    };
    rec.onerror = (event) => {
      errorRef.current = event?.error || 'error';
    };
    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      setInterim('');
      const text = finalRef.current.replace(/\s+/g, ' ').trim();
      if (cancelledRef.current) return;
      if (text) {
        callbacksRef.current.onFinal?.(text);
        return;
      }
      callbacksRef.current.onError?.(errorRef.current || 'no-speech');
    };
    recRef.current = rec;
    setInterim('');
    setListening(true);
    try {
      rec.start();
    } catch {
      recRef.current = null;
      setListening(false);
      callbacksRef.current.onError?.('start-failed');
      return false;
    }
    return true;
  }, []);

  useEffect(() => () => {
    cancelledRef.current = true;
    try {
      recRef.current?.abort();
    } catch { /* ignore */ }
  }, []);

  return {
    supported, listening, interim, start, stop,
  };
}

/** Splits a reply into short utterances so long answers are not cut off by the browser. */
function chunkForSpeech(text, maxLength = 190) {
  const clean = String(text || '')
    .replace(/[•·]/g, ', ')
    .replace(/₹\s?/g, ' rupees ')
    .replace(/[#*_`>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  const sentences = clean.replace(/([.!?।])\s+/g, '$1\u0000').split('\u0000');
  const chunks = [];
  let current = '';
  const pushCurrent = () => {
    if (current.trim()) chunks.push(current.trim());
    current = '';
  };
  for (const sentence of sentences) {
    if ((current + sentence).length <= maxLength) {
      current += `${sentence} `;
    } else {
      pushCurrent();
      if (sentence.length <= maxLength) {
        current = `${sentence} `;
      } else {
        // Very long sentence: break on word boundaries.
        let piece = '';
        for (const word of sentence.split(' ')) {
          if ((piece + word).length > maxLength) {
            chunks.push(piece.trim());
            piece = '';
          }
          piece += `${word} `;
        }
        if (piece.trim()) chunks.push(piece.trim());
      }
    }
  }
  pushCurrent();
  return chunks;
}

/** Speech playback through window.speechSynthesis with queueing and a manual stop. */
export function useSpeechOutput() {
  const [speaking, setSpeaking] = useState(false);
  const runRef = useRef(0);
  const supported = speechSynthesisSupported();

  const stop = useCallback(() => {
    runRef.current += 1;
    if (supported) {
      try {
        window.speechSynthesis.cancel();
      } catch { /* ignore */ }
    }
    setSpeaking(false);
  }, [supported]);

  const speak = useCallback((text, lang = 'en') => {
    if (!supported) return false;
    const chunks = chunkForSpeech(text);
    if (!chunks.length) return false;
    const synth = window.speechSynthesis;
    runRef.current += 1;
    const run = runRef.current;
    try {
      synth.cancel();
    } catch { /* ignore */ }
    const locale = localeFor(lang);
    const languagePrefix = lang === 'hi' ? 'hi' : 'en';
    let index = 0;

    const next = () => {
      if (run !== runRef.current) return;
      if (index >= chunks.length) {
        setSpeaking(false);
        return;
      }
      const utterance = new window.SpeechSynthesisUtterance(chunks[index]);
      index += 1;
      utterance.lang = locale;
      utterance.rate = 0.98;
      utterance.pitch = 1;
      try {
        const voices = synth.getVoices?.() || [];
        const voice = voices.find((item) => String(item.lang || '').toLowerCase() === locale.toLowerCase())
          || voices.find((item) => String(item.lang || '').toLowerCase().startsWith(languagePrefix));
        if (voice) utterance.voice = voice;
      } catch { /* default voice */ }
      utterance.onend = next;
      utterance.onerror = () => {
        if (run === runRef.current) setSpeaking(false);
      };
      try {
        synth.speak(utterance);
      } catch {
        setSpeaking(false);
      }
    };

    setSpeaking(true);
    next();
    return true;
  }, [supported]);

  useEffect(() => () => {
    runRef.current += 1;
    if (speechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch { /* ignore */ }
    }
  }, []);

  return {
    supported, speaking, speak, stop,
  };
}
