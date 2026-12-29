import {
  useCallback, useEffect, useMemo, useRef, useState,
} from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowUpRight, BookOpen, Bot, Building2, CalendarDays, CalendarX2, Check, Clock3,
  Info, MapPin, Mic, MicOff, Send, Sparkles, Square, Stethoscope, Trash2, Volume2, VolumeX, X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AppProviders';
import { readSavedLocation } from '../hooks/useGeo';
import { useResource } from '../hooks/useResource';
import {
  VOICE_PRIVACY_NOTICE, speechSynthesisSupported, useSpeechInput, useSpeechOutput, voiceErrorMessage,
} from '../hooks/useVoice';
import {
  ORG_TYPE_LABEL, formatDate, formatDistance, formatINR, formatTime,
} from '../lib/format';
import {
  Avatar, Badge, Button, StatusBadge, cx,
} from './ui';

let sequence = 0;
const uid = () => {
  sequence += 1;
  return `m${Date.now().toString(36)}-${sequence}`;
};

// Mirrors the backend rule: consent counts only for the current notice version and only if it
// has not been withdrawn afterwards.
const consentActive = (user, purpose, version) => {
  if (!user || !version) return false;
  const time = (value) => new Date(value).getTime() || 0;
  const accepted = (user.consents || [])
    .filter((item) => item.purpose === purpose && item.version === version)
    .reduce((max, item) => Math.max(max, time(item.acceptedAt)), 0);
  if (!accepted) return false;
  const withdrawn = (user.consentWithdrawals || [])
    .filter((item) => item.purpose === purpose)
    .reduce((max, item) => Math.max(max, time(item.withdrawnAt)), 0);
  return accepted > withdrawn;
};

export const AI_MODE_META = {
  chat: {
    path: '/ai/assistant',
    title: 'AI Health Assistant',
    shortTitle: 'Health Assistant',
    greeting: 'Ask me about health, medicines or terms',
  },
  appointment: {
    path: '/ai/appointment',
    title: 'AI Appointment Assistant',
    shortTitle: 'Appointment Assistant',
    greeting: 'Book, reschedule or cancel a real appointment',
  },
};

const DEFAULT_SUGGESTIONS = {
  chat: [
    'Find a dermatologist near me',
    'Explain HbA1c',
    'Show my upcoming appointments',
    'Tips for better sleep',
    'How do I book an appointment?',
  ],
  appointment: [
    'Book a dermatologist tomorrow afternoon',
    'Show my upcoming appointments',
    'Find the earliest available doctor',
    'Clinics near me',
    'Reschedule my appointment',
    'Cancel my appointment',
  ],
};

const EMPTY_COPY = {
  chat: {
    title: 'Hello! I am your SmartClinic AI health assistant',
    body: 'I can explain medical terms in simple words, share general wellness tips, help you find real doctors and hospitals near you, show your appointments and guide you around SmartClinic.',
    bullets: [
      'Answers use real SmartClinic data only — no made-up doctors, fees or slots.',
      'I never diagnose conditions or prescribe medicines. For emergencies call 112 or 108.',
      'Type in English or Hindi, or tap the microphone and speak.',
    ],
  },
  appointment: {
    title: 'Let’s find you a real appointment',
    body: 'Tell me what you need in plain English or Hindi — for example “Book a dermatologist in Pune tomorrow afternoon”. I will show real doctors, real open slots and the consultation fee.',
    bullets: [
      'You can also ask me to show, reschedule or cancel your upcoming appointments.',
      'Nothing is booked, cancelled or rescheduled until you press Confirm.',
      'Only your own appointments are visible to you.',
    ],
  },
};

/* --------------------------------- voice bar -------------------------------- */

function languageName(lang) {
  return lang === 'hi' ? 'हिन्दी (Hindi)' : 'English';
}

/* ---------------------------------- cards ---------------------------------- */

function DoctorAiCard({ card, onNavigate }) {
  const org = card.org || {};
  const next = card.nextAvailable?.first;
  return (
    <article className="ai-card ai-card-doctor">
      <div className="ai-card-head">
        <Avatar name={card.name || 'Doctor'} size="md" />
        <div className="ai-card-title">
          <strong>{card.name || 'Doctor'}</strong>
          <span>{card.specialization || 'General'}{card.qualifications ? ` · ${card.qualifications}` : ''}</span>
        </div>
        {card.distanceKm != null && (
          <Badge tone="sky" icon={MapPin}>{formatDistance(card.distanceKm)}</Badge>
        )}
      </div>
      <div className="ai-card-meta">
        {org.name && (
          <span className="ai-card-org">
            <Building2 size={13} aria-hidden="true" />
            {org.name}{org.city ? `, ${org.city}` : ''}
          </span>
        )}
        <span className="ai-card-fee">{formatINR(card.consultationFee ?? 0)} consultation</span>
        {card.experienceYears > 0 && <span>{card.experienceYears} yrs experience</span>}
      </div>
      {next && (
        <p className="ai-card-next">
          <Clock3 size={13} aria-hidden="true" />
          Next opening: {formatDate(next.date, { weekday: true })} at {next.label || next.time}
        </p>
      )}
      <div className="ai-card-foot">
        <span className="ai-card-fine">
          <Info size={12} aria-hidden="true" /> Real listing from SmartClinic
        </span>
        <Button variant="secondary" size="sm" icon={ArrowUpRight} onClick={() => onNavigate(`/doctors/${card.id}`)}>
          View &amp; book
        </Button>
      </div>
    </article>
  );
}

function OrganizationAiCard({ card, onNavigate }) {
  const specs = Array.isArray(card.specializations) ? card.specializations : [];
  return (
    <article className="ai-card ai-card-org">
      <div className="ai-card-head">
        <span className="ai-card-icon"><Building2 size={18} aria-hidden="true" /></span>
        <div className="ai-card-title">
          <strong>{card.name}</strong>
          <span>{ORG_TYPE_LABEL[card.orgType] || 'Hospital / Clinic'}{card.city ? ` · ${card.city}` : ''}</span>
        </div>
        {card.distanceKm != null && (
          <Badge tone="sky" icon={MapPin}>{formatDistance(card.distanceKm)}</Badge>
        )}
      </div>
      <div className="ai-card-meta">
        {card.address && <span>{card.address}</span>}
        {card.phone && <span>{card.phone}</span>}
        {card.timings && <span>{card.timings}</span>}
      </div>
      {specs.length > 0 && (
        <div className="ai-card-chips">
          {specs.slice(0, 5).map((spec) => <span className="ai-chip" key={spec}>{spec}</span>)}
          {specs.length > 5 && <span className="ai-chip ai-chip-more">+{specs.length - 5}</span>}
        </div>
      )}
      <div className="ai-card-foot">
        <span className="ai-card-fine">
          <Info size={12} aria-hidden="true" /> Approved organization on SmartClinic
        </span>
        <Button variant="secondary" size="sm" icon={MapPin} onClick={() => onNavigate('/nearby')}>
          Open care finder
        </Button>
      </div>
    </article>
  );
}

function AppointmentAiCard({ card, onNavigate }) {
  const doctor = card.doctor || {};
  const org = card.org || {};
  const when = card.date ? `${formatDate(card.date, { weekday: true, year: true })} · ${card.timeLabel || card.time || ''}` : '';
  return (
    <article className="ai-card ai-card-appointment">
      <div className="ai-card-head">
        <span className="ai-card-icon"><CalendarDays size={18} aria-hidden="true" /></span>
        <div className="ai-card-title">
          <strong>{doctor.name || 'Doctor'}</strong>
          <span>{doctor.specialization || 'Consultation'}{org.name ? ` · ${org.name}` : ''}</span>
        </div>
        {card.status && <StatusBadge status={card.status} />}
      </div>
      <div className="ai-card-meta">
        {when && <span><CalendarDays size={13} aria-hidden="true" /> {when}</span>}
        {org.city && <span><MapPin size={13} aria-hidden="true" /> {org.city}</span>}
      </div>
      <div className="ai-card-foot">
        <span className="ai-card-fine">Appointment #{String(card.id || '').slice(-6).toUpperCase()}</span>
        <Button variant="secondary" size="sm" icon={ArrowUpRight} onClick={() => onNavigate('/appointments')}>
          Open appointments
        </Button>
      </div>
    </article>
  );
}

function TermAiCard({ card }) {
  return (
    <article className="ai-card ai-card-term">
      <div className="ai-card-head">
        <span className="ai-card-icon"><BookOpen size={18} aria-hidden="true" /></span>
        <div className="ai-card-title">
          <strong>{card.title}</strong>
          <span>General health information</span>
        </div>
      </div>
      <p className="ai-term-body">{card.body}</p>
    </article>
  );
}

export function AiCard({ card, onNavigate }) {
  if (!card || typeof card !== 'object') return null;
  switch (card.type) {
    case 'doctor': return <DoctorAiCard card={card} onNavigate={onNavigate} />;
    case 'organization': return <OrganizationAiCard card={card} onNavigate={onNavigate} />;
    case 'appointment': return <AppointmentAiCard card={card} onNavigate={onNavigate} />;
    case 'term': return <TermAiCard card={card} />;
    default: return null;
  }
}

/* --------------------------------- actions --------------------------------- */

const ACTION_META = {
  confirm: { variant: 'primary', icon: Check },
  decline: { variant: 'secondary', icon: X },
  select_doctor: { variant: 'secondary', icon: Stethoscope },
  select_slot: { variant: 'secondary', icon: Clock3 },
  select_appointment: { variant: 'secondary', icon: CalendarX2 },
};

function AiActions({ actions, busy, onAction }) {
  const list = (actions || []).filter((action) => action && (action.type === 'link' || ACTION_META[action.type]));
  if (!list.length) return null;
  return (
    <div className="ai-actions" role="group" aria-label="Suggested actions">
      {list.map((action, index) => {
        const meta = action.type === 'link'
          ? { variant: 'secondary', icon: ArrowUpRight }
          : ACTION_META[action.type];
        const key = `${action.type}-${action.to || action.doctorId || action.appointmentId || ''}-${index}`;
        return (
          <Button
            key={key}
            variant={meta.variant}
            size="sm"
            icon={meta.icon}
            disabled={busy}
            className={cx('ai-action-btn', `ai-action-${action.type}`)}
            onClick={() => onAction(action)}
          >
            {action.label}
          </Button>
        );
      })}
    </div>
  );
}

/* ------------------------------- chat panel -------------------------------- */

export function AiChatPanel({
  mode = 'chat',
  conversationId = null,
  reloadKey = 0,
  compact = false,
  config = null,
  fallbackSuggestions = null,
  onConversationId,
  onHistoryChanged,
  onNavigate,
  onClose,
  onOpenFull,
  onOpenAppointment,
  headerTitle = null,
}) {
  const navigate = useNavigate();
  const { user, refresh } = useAuth();
  const noticeRes = useResource('/privacy/notice');
  const notice = noticeRes.data;
  const voiceConsentActive = consentActive(user, 'voice_input', notice?.version);
  const externalConsentActive = consentActive(user, 'external_ai', notice?.version);
  const meta = AI_MODE_META[mode] || AI_MODE_META.chat;
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [loadingConversation, setLoadingConversation] = useState(false);
  const [pending, setPending] = useState(null);
  const [voiceLang, setVoiceLang] = useState('en');
  const [voiceDraft, setVoiceDraft] = useState(null);
  const [voiceError, setVoiceError] = useState(null);
  const [voiceConsentOpen, setVoiceConsentOpen] = useState(false);
  const [consentBusy, setConsentBusy] = useState(false);
  const [readAloud, setReadAloud] = useState(true);
  const [lastLanguage, setLastLanguage] = useState('en');

  const convRef = useRef(conversationId);
  if (conversationId !== convRef.current) convRef.current = conversationId;
  const busyRef = useRef(false);
  const readAloudRef = useRef(true);
  readAloudRef.current = readAloud;
  const scrollRef = useRef(null);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  const speechOut = useSpeechOutput();
  const speechOutRef = useRef(speechOut);
  speechOutRef.current = speechOut;

  const go = useCallback((to) => {
    if (onNavigate) onNavigate(to);
    else navigate(to);
  }, [navigate, onNavigate]);

  /* -------------------------- load a saved conversation ------------------------- */

  useEffect(() => {
    let cancelled = false;
    const id = convRef.current;
    setError(null);
    setPending(null);
    setVoiceError(null);
    setVoiceDraft(null);
    setInput('');
    speechOutRef.current.stop();
    if (!id) {
      setMessages([]);
      setLoadingConversation(false);
      return () => { cancelled = true; };
    }
    setLoadingConversation(true);
    api(`/ai/conversations/${id}`)
      .then(({ data }) => {
        if (cancelled) return;
        const restored = (data.messages || []).map((message) => ({
          id: uid(),
          role: message.role,
          text: message.text || '',
          data: message.data || {},
          language: data.language || 'en',
        }));
        setMessages(restored);
        setLastLanguage(data.language || 'en');
      })
      .catch((err) => {
        if (cancelled) return;
        setMessages([]);
        setError(err?.status === 404
          ? 'That conversation could not be found. Start a new chat instead.'
          : (err?.message || 'Could not load this conversation.'));
        if (err?.status === 404) {
          convRef.current = null;
          onConversationId?.(null);
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingConversation(false);
      });
    return () => { cancelled = true; };
    // Only reload when the parent asks to (new chat / history click / first mount).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reloadKey, mode]);

  /* --------------------------------- scrolling -------------------------------- */

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller) return;
    scroller.scrollTop = scroller.scrollHeight;
  }, [messages, busy, pending, loadingConversation, voiceDraft]);

  /* ---------------------------------- talking --------------------------------- */

  const submit = useCallback(async ({
    text = '', selection = null, confirm = false, viaVoice = false, actionLabel = '',
  }) => {
    if (busyRef.current) return;
    const trimmed = String(text || '').trim();
    if (!trimmed && !selection && confirm !== true) return;
    const bubbleText = trimmed || actionLabel || (confirm ? 'Confirm' : '');
    const userMessage = {
      id: uid(), role: 'user', text: bubbleText, voice: viaVoice,
    };
    busyRef.current = true;
    setBusy(true);
    setError(null);
    setVoiceError(null);
    setVoiceDraft(null);
    setInput('');
    setMessages((prev) => [...prev, userMessage]);
    speechOutRef.current.stop();
    try {
      let data;
      if (mode === 'chat') {
        const location = readSavedLocation();
        const body = {
          message: trimmed,
          ...(convRef.current && { conversationId: convRef.current }),
          ...(viaVoice && { inputMode: 'voice', transcriptConfirmed: true }),
          ...(location && Number.isFinite(location.lat) && Number.isFinite(location.lng)
            ? { location: { lat: location.lat, lng: location.lng } } : {}),
        };
        ({ data } = await api('/ai/chat', { method: 'POST', body }));
      } else {
        const body = {
          ...(convRef.current && { conversationId: convRef.current }),
          ...(trimmed ? { message: trimmed } : {}),
          ...(selection ? { selection } : {}),
          ...(!trimmed && !selection && confirm === true ? { confirm: true } : {}),
          ...(viaVoice && { inputMode: 'voice', transcriptConfirmed: true }),
        };
        ({ data } = await api('/ai/appointment-assistant', { method: 'POST', body }));
      }

      const assistantMessage = {
        id: uid(),
        role: 'assistant',
        text: data.reply || '',
        language: data.language || 'en',
        data: {
          cards: Array.isArray(data.cards) ? data.cards : [],
          actions: Array.isArray(data.actions) ? data.actions : [],
          suggestions: Array.isArray(data.suggestions) ? data.suggestions : [],
          intent: data.intent,
          provider: data.provider,
          llmUsed: data.llmUsed,
          voice: data.voice || null,
        },
      };
      setMessages((prev) => [...prev, assistantMessage]);
      setPending(data.pending || null);
      setLastLanguage(data.language || 'en');
      if (data.conversationId && data.conversationId !== convRef.current) {
        convRef.current = data.conversationId;
        onConversationId?.(data.conversationId);
      }
      onHistoryChanged?.();
      if (viaVoice && readAloudRef.current && speechOutRef.current.supported) {
        speechOutRef.current.speak(data.reply || '', data.language || voiceLang);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((item) => item.id !== userMessage.id));
      setError(err?.message || 'The assistant could not answer right now. Please try again.');
      if (trimmed && !selection && confirm !== true) {
        setInput(trimmed);
        if (viaVoice) setVoiceDraft(trimmed);
      }
      if (err?.status === 404 && convRef.current) {
        convRef.current = null;
        onConversationId?.(null);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [mode, onConversationId, onHistoryChanged, voiceLang]);

  /* ---------------------------------- voice ----------------------------------- */

  const handleVoiceFinal = useCallback((text) => {
    setVoiceError(null);
    setVoiceDraft(text);
    setInput(text);
    setTimeout(() => {
      const node = inputRef.current;
      if (node) {
        node.focus();
        try {
          node.setSelectionRange(text.length, text.length);
        } catch { /* not all input types support selection */ }
      }
    }, 30);
  }, []);

  const handleVoiceError = useCallback((code) => {
    setVoiceError(voiceErrorMessage(code));
  }, []);

  const speechIn = useSpeechInput({ onFinal: handleVoiceFinal, onError: handleVoiceError });

  const startListening = () => {
    setVoiceError(null);
    setError(null);
    speechOutRef.current.stop();
    if (speechIn.listening) {
      speechIn.stop();
      return;
    }
    // Unsupported browsers get the normal "not supported" message from useSpeechInput.
    if (!speechIn.supported) {
      speechIn.start(voiceLang);
      return;
    }
    // Recording only starts after the user has accepted the voice-input notice on the
    // current privacy notice version. Typing is always available without any consent.
    if (!voiceConsentActive) {
      setVoiceConsentOpen(true);
      return;
    }
    setVoiceConsentOpen(false);
    speechIn.start(voiceLang);
  };

  const grantVoiceConsent = async () => {
    setConsentBusy(true);
    setVoiceError(null);
    try {
      await api('/privacy/consent', {
        method: 'POST',
        body: { purpose: 'voice_input', context: 'ai_chat' },
      });
      await refresh();
      setVoiceConsentOpen(false);
      speechIn.start(voiceLang);
    } catch (err) {
      setVoiceError(err?.message || 'Could not record your consent. Please try again or type instead.');
    } finally {
      setConsentBusy(false);
    }
  };

  const stopListening = () => speechIn.stop();

  const handleSend = () => {
    const text = input.trim();
    if (!text || busy) return;
    const viaVoice = voiceDraft !== null;
    submit({ text, viaVoice });
  };

  /* --------------------------------- actions ---------------------------------- */

  const handleSuggestion = (text) => {
    if (busy) return;
    setVoiceDraft(null);
    submit({ text });
  };

  const handleAction = (action) => {
    if (busy || !action) return;
    if (action.type === 'link' && action.to) {
      go(action.to);
      return;
    }
    if (action.type === 'confirm') {
      submit({ selection: { kind: 'confirm' }, actionLabel: action.label || 'Confirm' });
      return;
    }
    if (action.type === 'decline') {
      submit({ selection: { kind: 'decline' }, actionLabel: action.label || 'Cancel' });
      return;
    }
    if (action.type === 'select_doctor' && action.doctorId) {
      submit({ selection: { kind: 'doctor', doctorId: action.doctorId }, actionLabel: action.label });
      return;
    }
    if (action.type === 'select_slot' && action.doctorId && action.startAt) {
      submit({
        selection: { kind: 'slot', doctorId: action.doctorId, startAt: action.startAt },
        actionLabel: action.label,
      });
      return;
    }
    if (action.type === 'select_appointment' && action.appointmentId) {
      submit({
        selection: {
          kind: 'appointment',
          appointmentId: action.appointmentId,
          action: action.action === 'reschedule' ? 'reschedule' : 'cancel',
        },
        actionLabel: action.label,
      });
    }
  };

  /* --------------------------------- derived ---------------------------------- */

  const welcomeSuggestions = useMemo(() => {
    if (Array.isArray(fallbackSuggestions) && fallbackSuggestions.length) return fallbackSuggestions;
    const fromConfig = config?.suggestions?.[mode]?.[voiceLang] || config?.suggestions?.[mode]?.en;
    if (Array.isArray(fromConfig) && fromConfig.length) return fromConfig;
    return DEFAULT_SUGGESTIONS[mode] || DEFAULT_SUGGESTIONS.chat;
  }, [config, fallbackSuggestions, mode, voiceLang]);

  const emptyCopy = EMPTY_COPY[mode] || EMPTY_COPY.chat;
  const lastMessageId = messages.length ? messages[messages.length - 1].id : null;
  const lastAssistantId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].role === 'assistant') return messages[i].id;
    }
    return null;
  }, [messages]);
  const canSend = Boolean(input.trim()) && !busy && !speechIn.listening;
  const maxChars = config?.maxMessageChars || 1500;
  // Only advertise the external model when the deployment has one AND the user has consented.
  const llmEnabled = Boolean(config?.llmEnabled) && externalConsentActive;
  const providerLabel = llmEnabled
    ? `AI model${config?.model ? ` · ${config.model}` : ''} + verified data`
    : 'Built-in rules engine · real data only';

  const handleComposerKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent?.isComposing) {
      event.preventDefault();
      handleSend();
    }
  };

  return (
    <div className={cx('ai-chat-panel', compact && 'is-compact')}>
      {compact && (
        <header className="ai-chat-compact-head">
          <span className="ai-bot-mark"><Sparkles size={16} aria-hidden="true" /></span>
          <div className="ai-chat-compact-title">
            <strong>{headerTitle || meta.title}</strong>
            <small>{providerLabel}</small>
          </div>
          {onOpenAppointment && mode !== 'appointment' && (
            <button type="button" className="text-btn" onClick={onOpenAppointment}>Book</button>
          )}
          {onOpenFull && (
            <button type="button" className="text-btn" onClick={onOpenFull}>Full page</button>
          )}
          {onClose && (
            <button type="button" className="icon-btn" aria-label="Close AI assistant" onClick={onClose}>
              <X size={17} />
            </button>
          )}
        </header>
      )}

      <div className="ai-chat-status">
        <span className="ai-status-pill">
          <span className="ai-status-dot" aria-hidden="true" />
          {providerLabel}
        </span>
        <span className="ai-status-note">
          {mode === 'chat' ? 'General health information, not a medical diagnosis.' : 'Confirmation required before any change.'}
        </span>
      </div>

      <div className="ai-messages" ref={scrollRef} aria-live="polite" aria-label="Conversation">
        {loadingConversation && (
          <div className="ai-loading" role="status">
            <span className="ai-typing" aria-hidden="true"><i /><i /><i /></span>
            Loading conversation…
          </div>
        )}

        {!loadingConversation && messages.length === 0 && (
          <div className="ai-welcome">
            <span className="ai-welcome-icon"><Bot size={26} aria-hidden="true" /></span>
            <strong>{emptyCopy.title}</strong>
            <p>{emptyCopy.body}</p>
            <ul className="ai-welcome-list">
              {emptyCopy.bullets.map((line) => <li key={line}>{line}</li>)}
            </ul>
            <div className="ai-suggestions" role="group" aria-label="Suggested questions">
              {welcomeSuggestions.slice(0, compact ? 4 : 6).map((text) => (
                <button
                  key={text}
                  type="button"
                  className="ai-suggestion"
                  disabled={busy}
                  onClick={() => handleSuggestion(text)}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>
        )}

        {messages.map((message) => {
          const isUser = message.role === 'user';
          const data = message.data || {};
          const cards = Array.isArray(data.cards) ? data.cards : [];
          const actions = Array.isArray(data.actions) ? data.actions : [];
          const suggestions = Array.isArray(data.suggestions) ? data.suggestions : [];
          const isLastAssistant = message.id === lastAssistantId;
          const isLatest = message.id === lastMessageId;
          return (
            <div key={message.id} className={cx('ai-msg', isUser ? 'is-user' : 'is-assistant')}>
              {!isUser && (
                <span className="ai-msg-avatar" aria-hidden="true"><Sparkles size={15} /></span>
              )}
              <div className="ai-msg-body">
                <div className="ai-bubble">
                  <p className="ai-bubble-text">{message.text}</p>
                </div>

                {!isUser && cards.length > 0 && (
                  <div className="ai-cards">
                    {cards.map((card, index) => (
                      <AiCard key={`${card?.id || card?.key || 'card'}-${index}`} card={card} onNavigate={go} />
                    ))}
                  </div>
                )}

                {!isUser && actions.length > 0 && (
                  <AiActions actions={actions} busy={busy} onAction={handleAction} />
                )}

                {!isUser && isLastAssistant && isLatest && !busy && suggestions.length > 0 && (
                  <div className="ai-suggestions ai-suggestions-followup" role="group" aria-label="Follow-up questions">
                    {suggestions.slice(0, compact ? 3 : 4).map((text) => (
                      <button
                        key={text}
                        type="button"
                        className="ai-suggestion"
                        onClick={() => handleSuggestion(text)}
                      >
                        {text}
                      </button>
                    ))}
                  </div>
                )}

                {!isUser && speechOut.supported && (
                  <div className="ai-msg-tools">
                    <button
                      type="button"
                      className="ai-listen-btn"
                      onClick={() => speechOut.speak(message.text, message.language || 'en')}
                    >
                      <Volume2 size={13} aria-hidden="true" />
                      Listen{(message.language || 'en') === 'hi' ? ' (हिन्दी)' : ''}
                    </button>
                    {data.llmUsed && <span className="ai-msg-badge">AI-polished · numbers verified</span>}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {busy && (
          <div className="ai-msg is-assistant">
            <span className="ai-msg-avatar" aria-hidden="true"><Sparkles size={15} /></span>
            <div className="ai-msg-body">
              <div className="ai-bubble ai-bubble-typing" role="status" aria-label="Assistant is thinking">
                <span className="ai-typing" aria-hidden="true"><i /><i /><i /></span>
                <span>Checking real clinic data…</span>
              </div>
            </div>
          </div>
        )}

        <div ref={endRef} />
      </div>

      <div className="ai-composer">
        {error && (
          <div className="ai-alert ai-alert-error" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{error}</span>
            <button type="button" className="ai-alert-close" aria-label="Dismiss error" onClick={() => setError(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        {pending && (
          <div className="ai-pending-bar" role="status">
            <span className="ai-pending-icon"><Check size={14} aria-hidden="true" /></span>
            <div>
              <strong>Waiting for your confirmation</strong>
              <span>{pending.summary}</span>
              <small>
                Nothing changes until you confirm.
                {pending.expiresAt ? ` Hold expires at ${formatTime(pending.expiresAt)}.` : ''}
              </small>
            </div>
          </div>
        )}

        {voiceConsentOpen && !speechIn.listening && (
          <div className="ai-voice-consent" role="dialog" aria-label="Voice input consent">
            <Mic size={16} aria-hidden="true" />
            <div>
              <strong>Allow voice input?</strong>
              <span>{VOICE_PRIVACY_NOTICE}</span>
              <span className="small">
                Recording starts only after you allow it. You can withdraw this consent any time in{' '}
                <Link to="/privacy-rights" className="text-link">Privacy &amp; data rights</Link>, or simply keep typing instead.
              </span>
            </div>
            <div className="ai-voice-consent-actions">
              <Button variant="primary" size="sm" loading={consentBusy} onClick={grantVoiceConsent}>Allow &amp; start</Button>
              <Button variant="secondary" size="sm" disabled={consentBusy} onClick={() => setVoiceConsentOpen(false)}>Type instead</Button>
            </div>
          </div>
        )}

        {speechIn.listening && (
          <div className="ai-voice-live" role="status">
            <span className="ai-mic-pulse" aria-hidden="true" />
            <div>
              <strong>Listening in {languageName(voiceLang)}…</strong>
              <span>{speechIn.interim || 'Speak now — your words will appear below for you to review before sending.'}</span>
            </div>
            <Button variant="secondary" size="sm" icon={Square} onClick={stopListening}>Stop</Button>
          </div>
        )}

        {voiceDraft !== null && !speechIn.listening && (
          <div className="ai-voice-draft" role="status">
            <Mic size={15} aria-hidden="true" />
            <div>
              <strong>Recognised from your microphone</strong>
              <span>Review or edit the text below, then press <em>Send voice message</em>. Nothing is sent until you confirm.</span>
            </div>
            <button
              type="button"
              className="ai-alert-close"
              aria-label="Discard voice transcript"
              onClick={() => { setVoiceDraft(null); setInput(''); }}
            >
              <X size={14} />
            </button>
          </div>
        )}

        {voiceError && (
          <div className="ai-alert ai-alert-warning" role="alert">
            <AlertTriangle size={15} aria-hidden="true" />
            <span>{voiceError}</span>
            <button type="button" className="ai-alert-close" aria-label="Dismiss voice message" onClick={() => setVoiceError(null)}>
              <X size={14} />
            </button>
          </div>
        )}

        <div className="ai-composer-box">
          <textarea
            ref={inputRef}
            className="input textarea ai-input"
            rows={compact ? 1 : 2}
            value={input}
            maxLength={maxChars}
            placeholder={mode === 'chat'
              ? 'Ask about health, terms, doctors, or your appointments…'
              : 'e.g. Book a dermatologist tomorrow afternoon…'}
            aria-label={mode === 'chat' ? 'Message the AI health assistant' : 'Message the AI appointment assistant'}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={handleComposerKeyDown}
            disabled={busy}
          />
          <div className="ai-composer-actions">
            <div className="ai-voice-controls">
              <button
                type="button"
                className={cx('ai-mic-btn', speechIn.listening && 'is-listening')}
                onClick={startListening}
                aria-label={speechIn.listening ? 'Stop listening' : 'Speak your message'}
                aria-pressed={speechIn.listening}
                title={speechIn.listening ? 'Stop listening' : 'Speak your message (English / Hindi)'}
              >
                {speechIn.listening ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
              </button>
              <div className="ai-lang-toggle" role="group" aria-label="Spoken language">
                <button
                  type="button"
                  className={cx('ai-lang-btn', voiceLang === 'en' && 'is-active')}
                  aria-pressed={voiceLang === 'en'}
                  onClick={() => setVoiceLang('en')}
                  disabled={speechIn.listening}
                >
                  EN
                </button>
                <button
                  type="button"
                  className={cx('ai-lang-btn', voiceLang === 'hi' && 'is-active')}
                  aria-pressed={voiceLang === 'hi'}
                  onClick={() => setVoiceLang('hi')}
                  disabled={speechIn.listening}
                >
                  हिं
                </button>
              </div>
              <button
                type="button"
                className={cx('ai-voice-toggle', readAloud && 'is-on')}
                onClick={() => {
                  setReadAloud((value) => {
                    if (value) speechOutRef.current.stop();
                    return !value;
                  });
                }}
                aria-pressed={readAloud}
                title={readAloud ? 'Spoken replies are on for voice messages' : 'Spoken replies are off'}
                aria-label={readAloud ? 'Turn spoken replies off' : 'Turn spoken replies on'}
              >
                {readAloud ? <Volume2 size={15} aria-hidden="true" /> : <VolumeX size={15} aria-hidden="true" />}
                <span>{readAloud ? 'Read aloud' : 'Muted'}</span>
              </button>
              {speechOut.speaking && (
                <button
                  type="button"
                  className="ai-stop-btn"
                  onClick={() => speechOut.stop()}
                  aria-label="Stop reading the reply aloud"
                >
                  <Square size={12} aria-hidden="true" /> Stop
                </button>
              )}
              {!speechSynthesisSupported() && (
                <span className="ai-voice-unsupported">Read-aloud not supported here</span>
              )}
            </div>
            <Button
              variant="primary"
              size="sm"
              icon={Send}
              loading={busy}
              disabled={!canSend}
              onClick={handleSend}
              className="ai-send-btn"
            >
              {voiceDraft !== null ? 'Send voice message' : 'Send'}
            </Button>
          </div>
        </div>
        <p className="ai-composer-note">
          {mode === 'chat'
            ? 'General health information only — not a diagnosis or prescription. For emergencies call 112 or 108.'
            : 'Real doctors, real slots and real fees only. You confirm every booking, cancellation or reschedule.'}
        </p>
        <p className="ai-composer-note ai-processing-note">
          {config?.externalProcessing?.enabled
            ? (externalConsentActive
              ? 'External AI processing is enabled and you have consented to it. Direct identifiers are redacted before text leaves this server.'
              : (
                <>
                  External AI processing is enabled on this deployment, but you have not consented, so replies come from the
                  built-in rules engine. <Link to="/privacy-rights" className="text-link">Review AI consent</Link>.
                </>
              ))
            : 'Replies come from the built-in rules engine; your messages are not sent to an external AI provider.'}
          {' '}Voice input is optional and uses your browser&apos;s speech recognition.
        </p>
      </div>
    </div>
  );
}

/* ----------------------------- shared history ------------------------------ */

export function AiConversationHistory({
  items = [], loading = false, activeId = null, onSelect, onDelete, deletingId = null, emptyTitle, emptyText,
}) {
  return (
    <div className="ai-history-list">
      {loading && items.length === 0 && (
        <div className="ai-history-empty">Loading conversations…</div>
      )}
      {!loading && items.length === 0 && (
        <div className="ai-history-empty">
          <strong>{emptyTitle || 'No conversations yet'}</strong>
          <span>{emptyText || 'Your past chats will appear here so you can pick up where you left off.'}</span>
        </div>
      )}
      {items.map((item) => (
        <div key={item.id} className={cx('ai-history-item', item.id === activeId && 'is-active')}>
          <button
            type="button"
            className="ai-history-open"
            onClick={() => onSelect?.(item)}
            aria-current={item.id === activeId ? 'true' : undefined}
          >
            <strong>{item.title || 'New conversation'}</strong>
            <span>
              {item.lastMessage?.text || `${item.messageCount || 0} messages`}
            </span>
            <small>{formatRelative(item.updatedAt || item.createdAt)}</small>
          </button>
          {onDelete && (
            <button
              type="button"
              className="ai-history-delete"
              aria-label={`Delete conversation: ${item.title || 'New conversation'}`}
              title="Delete conversation"
              disabled={deletingId === item.id}
              onClick={() => onDelete(item)}
            >
              <Trash2 size={15} aria-hidden="true" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}

function formatRelative(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const diff = Date.now() - date.getTime();
  const minute = 60000;
  const hour = 60 * minute;
  const day = 24 * hour;
  if (diff < minute) return 'Just now';
  if (diff < hour) return `${Math.floor(diff / minute)} min ago`;
  if (diff < day) return `${Math.floor(diff / hour)} h ago`;
  if (diff < 7 * day) return `${Math.floor(diff / day)} d ago`;
  return formatDate(date, { weekday: false, year: true });
}
