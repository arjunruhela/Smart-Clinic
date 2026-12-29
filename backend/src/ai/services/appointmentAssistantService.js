const crypto = require('crypto');
const { audit } = require('../../services/auditService');
const appointmentService = require('../../services/appointmentService');
const Appointment = require('../../models/Appointment');
const time = require('../../utils/time');
const ApiError = require('../../utils/apiError');
const { SPECIALIZATION_LABELS_HI, detectLanguage } = require('../config/lexicon');
const {
  loadOwnedConversation, appendMessage, recordUsage, saveConversation, pendingIsActive, clearPending,
} = require('./conversationService');
const { parseBookingDate, formatDateLabel } = require('./dateRangeService');
const { DISCLAIMER } = require('./chatService');
const tools = require('../tools/healthcareTools');

const PENDING_TTL_MS = 10 * 60 * 1000;
const t = (lang, en, hi) => (lang === 'hi' ? hi : en);

const SUGGESTIONS = {
  en: [
    'Book a dermatologist tomorrow afternoon',
    'Show my upcoming appointments',
    'Find the earliest available doctor',
    'Clinics near me',
    'Reschedule my appointment',
    'Cancel my appointment',
  ],
  hi: [
    'कल दोपहर डर्मेटोलॉजिस्ट बुक करें',
    'मेरे अपॉइंटमेंट दिखाएँ',
    'सबसे जल्दी उपलब्ध डॉक्टर खोजें',
    'मेरे पास के क्लिनिक',
    'मेरा अपॉइंटमेंट रीशेड्यूल करें',
    'मेरा अपॉइंटमेंट कैंसिल करें',
  ],
};

/* --------------------------------- patterns -------------------------------- */

const YES_RE = /^(y|yes|yeah|yep|ok|okay|sure|confirm|confirmed|book it|proceed|go ahead|haan|ha|han|ji|ji haan|haan ji|theek|theek hai|thik hai|kar do|book kar do|confirm karo|हाँ|हां|जी|ठीक|कर दो|कन्फर्म|पुष्टि)\b/i;
const NO_RE = /^(n|no|nope|nahi|na|nai|mat|don't|dont|stop|cancel it|not now|ruko|रुको|नहीं|ना|मत)\b/i;
const CANCEL_RE = /\b(cancel|cancle|radd)\b|कैंसिल|रद्द/i;
const RESCHEDULE_RE = /\b(reschedule|re-schedule|reshedule|postpone|prepone)\b|रीशेड्यूल|तारीख\s*बदल/i;
const CHANGE_RE = /\b(change|shift|move|badal|badlo)\b|बदल/i;
const BOOK_VERB_RE = /\b(book|booking|schedule|reserve|fix|milna|karwana|karwao)\b|बुक|करवाना/i;
const APPOINTMENT_WORD_RE = /\b(appointment|appointments|booking|slot|visit|it)\b|अपॉइंटमेंट|स्लॉट/i;
const SHOW_UPCOMING_RE = /\b(my|upcoming|next|show|view|check|list|dikhao|dikhaiye|batao)\b[\s\S]*\bappointments?\b|\bappointments?\b[\s\S]*\b(dikhao|dikhaiye|batao|list|history)\b|मेरे\s*अपॉइंटमेंट|अपॉइंटमेंट\s*(दिखाओ|दिखाइए|बताओ)/i;
const ORG_NOUN = /\b(hospital|hospitals|clinic|clinics|diagnostic|centre|center|aspatal)\b|अस्पताल|क्लिनिक|सेंटर/i;
const NEARBY_RE = /\b(near\s*me|nearby|near\s+by|closest|nearest|around\s+me|paas|aas[-\s]?paas)\b|पास|आसपास/i;
const DOCTOR_WORD_RE = /\b(doctor|doctors|specialist|physician|surgeon|dentist|dermatologist|cardiologist|pediatrician|paediatrician|neurologist|orthopedic|orthopaedic|gynecologist|gynaecologist|ent|ophthalmologist|psychiatrist|gastroenterologist|endocrinologist|nephrologist|pulmonologist|urologist|oncologist)\b|डॉक्टर|विशेषज्ञ/i;
const EARLIEST_RE = /\b(earliest|soonest|asap|as\s+soon\s+as\s+possible|first\s+available|next\s+available|sabse\s+jaldi|sabse\s+pehle)\b|सबसे\s*जल्दी|जल्द\s*से\s*जल्द/i;
const FIND_DOCTOR_RE = /\b(find|search|show|suggest|another|different|other|list)\b[\s\S]*\b(doctor|doctors|specialist|physician|dermatologist|cardiologist|pediatrician|paediatrician|neurologist|orthopedic|orthopaedic|gynecologist|gynaecologist|ent|ophthalmologist|psychiatrist|gastroenterologist|endocrinologist|nephrologist|pulmonologist|urologist|oncologist|dentist)\b|\b(doctor|doctors|specialist)\b[\s\S]*\b(dikhao|dikhaiye|dhundo|chahiye)\b|दूसरा\s*डॉक्टर|अन्य\s*डॉक्टर|डॉक्टर\s*(दिखाओ|खोजो|चाहिए)/i;

/* ------------------------------ text utilities ----------------------------- */

const TIME_WINDOWS = [
  ['morning', /\b(morning|subah)\b|सुबह/i],
  ['afternoon', /\b(afternoon|dopahar)\b|दोपहर/i],
  ['evening', /\b(evening|shaam|sham)\b|शाम/i],
  ['night', /\b(night|raat)\b|रात/i],
];

function windowForMinutes(minutes) {
  if (minutes < 12 * 60) return 'morning';
  if (minutes < 17 * 60) return 'afternoon';
  if (minutes < 21 * 60) return 'evening';
  return 'night';
}

const minutesOfTime = (hhmm) => {
  const [h, m] = String(hhmm || '0:0').split(':').map(Number);
  return h * 60 + (m || 0);
};

function extractExactTime(raw) {
  const value = String(raw || '');
  let match = value.match(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)\b/i);
  if (match) {
    let hour = Number(match[1]);
    const minutes = Number(match[2] || 0);
    if (hour < 1 || hour > 12 || minutes > 59) return null;
    const pm = /^p/i.test(match[3]);
    if (pm && hour !== 12) hour += 12;
    if (!pm && hour === 12) hour = 0;
    return hour * 60 + minutes;
  }
  match = value.match(/\b([01]?\d|2[0-3]):([0-5]\d)\b/);
  if (match) return Number(match[1]) * 60 + Number(match[2]);
  if (/\bnoon\b/i.test(value)) return 12 * 60;
  return null;
}

function extractTimeWindow(raw) {
  const value = String(raw || '');
  for (const [key, pattern] of TIME_WINDOWS) if (pattern.test(value)) return key;
  return null;
}

/** Date / time-of-day / exact-time preferences from one user message. */
function extractPrefs(text, { now = new Date() } = {}) {
  const raw = String(text || '');
  const exactMinutes = extractExactTime(raw);
  const dateInfo = parseBookingDate(raw, { offsetMinutes: 330, now });
  const explicitWindow = extractTimeWindow(raw);
  return {
    date: dateInfo?.date || null,
    dateLabel: dateInfo?.label || null,
    timeWindow: explicitWindow || (exactMinutes != null ? windowForMinutes(exactMinutes) : null),
    exactMinutes,
    hasWhen: Boolean(dateInfo || explicitWindow || exactMinutes != null),
  };
}

function matchesPrefs(slot, { timeWindow, exactMinutes }) {
  const minutes = minutesOfTime(slot.time);
  if (exactMinutes != null) return minutes === Number(exactMinutes);
  if (timeWindow) return windowForMinutes(minutes) === timeWindow;
  return true;
}

const clean = (obj) => {
  const out = {};
  for (const [key, value] of Object.entries(obj || {})) {
    if (value === undefined || value === null) continue;
    if (Array.isArray(value) && value.length === 0) continue;
    out[key] = value;
  }
  return out;
};

const draftOf = (conversation) => ({ ...(conversation.draft || {}) });
const setDraft = (conversation, draft) => {
  conversation.draft = clean(draft || {});
  conversation.markModified('draft');
};

const prefsFromDraft = (draft) => ({
  date: draft.date || null,
  timeWindow: draft.timeWindow || null,
  exactMinutes: draft.exactMinutes ?? null,
});

function setPending(conversation, type, params, summary) {
  conversation.pendingAction = {
    token: crypto.randomUUID(),
    type,
    params,
    summary,
    expiresAt: new Date(Date.now() + PENDING_TTL_MS),
  };
  conversation.markModified('pendingAction');
}

function pendingPublic(conversation, now = new Date()) {
  if (!pendingIsActive(conversation, now)) return null;
  const pending = conversation.pendingAction;
  return { type: pending.type, summary: pending.summary, expiresAt: pending.expiresAt };
}

/* ----------------------------- response builders --------------------------- */

function respond({
  conversation, lang, intent, reply, cards = [], actions = [], results = {}, suggestions,
}) {
  const pending = pendingPublic(conversation);
  return {
    conversationId: String(conversation._id),
    scope: 'appointment',
    language: lang,
    intent,
    reply,
    cards,
    actions,
    results: { ...results, ...(pending && { pending: { type: pending.type, expiresAt: pending.expiresAt } }) },
    suggestions: suggestions === undefined ? SUGGESTIONS[lang] : suggestions,
    pending,
    disclaimer: DISCLAIMER[lang],
    provider: 'rules',
    llmUsed: false,
  };
}

const specLabel = (spec, lang) => (lang === 'hi' ? (SPECIALIZATION_LABELS_HI[String(spec).toLowerCase()] || spec) : spec);

const dateText = (date) => (date ? formatDateLabel(date) : '');

function bookSummary(params, lang) {
  return lang === 'hi'
    ? `${params.orgName} में ${params.doctorName} (${specLabel(params.specialization, 'hi')}) के साथ ${dateText(params.date)} को ${params.label} पर अपॉइंटमेंट बुक करें — परामर्श शुल्क ₹${params.fee}।`
    : `Book ${params.doctorName} (${params.specialization}) at ${params.orgName} on ${dateText(params.date)} at ${params.label} — consultation fee ₹${params.fee}.`;
}

function cancelSummary(card, lang) {
  return lang === 'hi'
    ? `${card.doctor.name} (${specLabel(card.doctor.specialization, 'hi')}) के साथ ${dateText(card.date)} को ${card.timeLabel} वाला अपॉइंटमेंट (${card.org?.name || 'क्लिनिक'}) रद्द करें।`
    : `Cancel your appointment with ${card.doctor.name} (${card.doctor.specialization}) on ${dateText(card.date)} at ${card.timeLabel} at ${card.org?.name || 'the clinic'}.`;
}

function rescheduleSummary(params, lang) {
  return lang === 'hi'
    ? `${params.doctorName} के साथ आपका अपॉइंटमेंट ${dateText(params.oldDate)} ${params.oldLabel} से बदलकर ${dateText(params.date)} ${params.label} करें।`
    : `Move your appointment with ${params.doctorName} from ${dateText(params.oldDate)} at ${params.oldLabel} to ${dateText(params.date)} at ${params.label}.`;
}

function confirmResponse({
  conversation, lang, intent, summary, lead,
}) {
  const reply = [
    lead,
    t(lang, `Please confirm: ${summary}`, `कृपया पुष्टि करें: ${summary}`),
    t(lang,
      'Tap Confirm or reply YES to go ahead. Reply NO to cancel. Nothing changes until you confirm. This option is held for 10 minutes.',
      'आगे बढ़ने के लिए “पुष्टि करें” दबाएँ या YES लिखें। रद्द करने के लिए NO लिखें। पुष्टि से पहले कुछ नहीं बदलेगा। यह विकल्प 10 मिनट तक सुरक्षित है।'),
  ].filter(Boolean).join('\n\n');
  return respond({
    conversation,
    lang,
    intent,
    reply,
    actions: [
      { type: 'confirm', label: t(lang, 'Confirm', 'पुष्टि करें') },
      { type: 'decline', label: t(lang, 'Cancel', 'रद्द करें') },
    ],
    results: { requiresConfirmation: true, pendingType: conversation.pendingAction?.type, summary },
    suggestions: [],
  });
}

/* --------------------------- real slot computation ------------------------- */

function formatMinutes(minutes) {
  const hh24 = Math.floor(minutes / 60);
  const mm = String(minutes % 60).padStart(2, '0');
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return `${hh12}:${mm} ${hh24 >= 12 ? 'PM' : 'AM'}`;
}

async function fetchSlots({
  doctor, org, prefs = {}, now = new Date(), limit = 8,
}) {
  const offset = org.utcOffsetMinutes ?? 330;
  const today = time.localDate(now, offset);
  const date = prefs.date && prefs.date >= today ? prefs.date : null;
  const safePrefs = { ...prefs, date };
  const base = await tools.slotsForDoctor({
    doctor, org, date: date || undefined, limit: 80, searchDays: date ? 1 : 10, now,
  });
  let slots = base.slots.filter((slot) => matchesPrefs(slot, safePrefs));
  let flexible = false;
  if (!slots.length) {
    const alt = await tools.slotsForDoctor({
      doctor, org, limit: 24, searchDays: 14, now,
    });
    slots = alt.slots;
    flexible = true;
  }
  return { slots: slots.slice(0, limit), flexible };
}

const slotPublic = (slot, doctorId) => ({
  doctorId: String(doctorId),
  startAt: slot.startAt,
  endAt: slot.endAt,
  date: slot.date,
  time: slot.time,
  label: slot.label,
});

function doctorCardWithSlot(doctor, org, slot) {
  const card = { ...tools.doctorCard(doctor, org, null), type: 'doctor' };
  card.nextAvailable = slot
    ? {
      date: slot.date,
      count: 1,
      first: {
        startAt: slot.startAt, endAt: slot.endAt, date: slot.date, time: slot.time, label: slot.label,
      },
    }
    : null;
  return card;
}

function preferenceText(prefs, lang) {
  const parts = [];
  if (prefs.date) parts.push(t(lang, `on ${dateText(prefs.date)}`, `${dateText(prefs.date)} को`));
  if (prefs.exactMinutes != null) parts.push(t(lang, `at ${formatMinutes(prefs.exactMinutes)}`, `${formatMinutes(prefs.exactMinutes)} पर`));
  else if (prefs.timeWindow) {
    const hiWindow = {
      morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात',
    }[prefs.timeWindow];
    parts.push(t(lang, `in the ${prefs.timeWindow}`, `${hiWindow} समय में`));
  }
  return parts.join(' ');
}

const WINDOW_PLURAL = {
  morning: 'mornings', afternoon: 'afternoons', evening: 'evenings', night: 'nights',
};
const WINDOW_HI = {
  morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम', night: 'रात',
};

/**
 * Offers real open slots for one doctor (mode "book") or for moving an existing
 * appointment to that doctor's slots (mode "reschedule"). Never invents availability.
 */
async function offerDoctorSlots({
  conversation, draft, doctorRef, prefs, lang, now, mode = 'book', appointment = null, lead = null,
}) {
  const { doctor, org } = doctorRef;
  const spec = doctor.specialization || 'General';
  const doctorName = doctor.user?.name || 'Doctor';
  const fee = doctor.consultationFee ?? 0;
  const safePrefs = {
    date: prefs.date || null,
    timeWindow: prefs.timeWindow || null,
    exactMinutes: prefs.exactMinutes ?? null,
  };
  const hadPrefs = Boolean(safePrefs.date || safePrefs.timeWindow || safePrefs.exactMinutes != null);
  const { slots, flexible } = await fetchSlots({
    doctor, org, prefs: safePrefs, now, limit: 8,
  });

  const baseDraft = {
    ...draft,
    doctorId: String(doctor._id),
    specialization: spec,
    date: safePrefs.date || undefined,
    timeWindow: safePrefs.timeWindow || undefined,
    exactMinutes: safePrefs.exactMinutes ?? undefined,
    doctorCandidates: undefined,
  };
  if (mode === 'reschedule' && appointment) {
    baseDraft.rescheduleAppointmentId = String(appointment._id);
    baseDraft.reschedulePrefs = clean(safePrefs);
    baseDraft.cancelAppointmentId = undefined;
  } else {
    baseDraft.rescheduleAppointmentId = undefined;
    baseDraft.reschedulePrefs = undefined;
    baseDraft.cancelAppointmentId = undefined;
  }

  if (!slots.length) {
    setDraft(conversation, {
      ...baseDraft, date: undefined, timeWindow: undefined, exactMinutes: undefined,
    });
    const prefix = lead ? `${lead}\n\n` : '';
    const reply = mode === 'reschedule'
      ? t(lang,
        `${prefix}${doctorName} (${spec}) has no open slots in the next 14 days, so this appointment cannot be moved right now. You can cancel it or contact the clinic reception.`,
        `${prefix}${doctorName} (${specLabel(spec, 'hi')}) के पास अगले 14 दिनों में कोई खुला स्लॉट नहीं है, इसलिए यह अपॉइंटमेंट अभी नहीं बदला जा सकता। आप इसे रद्द कर सकते हैं या क्लिनिक रिसेप्शन से संपर्क करें।`)
      : t(lang,
        `${prefix}${doctorName} (${spec}) at ${org.name} has no open slots in the next 14 days. I only show real open slots, so I will not suggest a time here.`,
        `${prefix}${org.name} में ${doctorName} (${specLabel(spec, 'hi')}) के पास अगले 14 दिनों में कोई खुला स्लॉट नहीं है। मैं केवल असली खुले स्लॉट दिखाता हूँ।`);
    return respond({
      conversation,
      lang,
      intent: mode === 'reschedule' ? 'reschedule_no_slots' : 'book_no_slots',
      reply,
      cards: [doctorCardWithSlot(doctor, org, null)],
      actions: mode === 'reschedule' ? [] : [{ type: 'link', label: t(lang, 'Find another doctor', 'दूसरा डॉक्टर खोजें'), to: '/doctors' }],
      results: {
        doctorId: String(doctor._id), doctorName, specialization: spec, slots: [],
      },
      suggestions: mode === 'reschedule' ? [] : undefined,
    });
  }

  setDraft(conversation, baseDraft);

  let intro;
  if (flexible && hadPrefs) {
    const wanted = preferenceText(safePrefs, lang);
    intro = mode === 'reschedule'
      ? t(lang, `No open slots for ${doctorName} matched ${wanted}; here are the next available slots to move your appointment:`, `${doctorName} के लिए ${wanted} कोई खुला स्लॉट नहीं मिला; आपका अपॉइंटमेंट बदलने के लिए अगले उपलब्ध स्लॉट:`)
      : t(lang, `No open slots for ${doctorName} matched ${wanted}; here are the next available slots:`, `${doctorName} के लिए ${wanted} कोई खुला स्लॉट नहीं मिला; ये अगले उपलब्ध स्लॉट हैं:`);
  } else if (mode === 'reschedule') {
    const wanted = preferenceText(safePrefs, lang);
    intro = t(lang, `Choose a new open slot for your appointment with ${doctorName}${wanted ? ` ${wanted}` : ''}:`, `अपने अपॉइंटमेंट के लिए ${doctorName} के साथ नया खुला स्लॉट चुनें${wanted ? ` (${wanted})` : ''}:`);
  } else {
    const wanted = preferenceText(safePrefs, lang);
    intro = t(lang, `Open slots for ${doctorName}${wanted ? ` ${wanted}` : ''}:`, `${doctorName} के खुले स्लॉट${wanted ? ` (${wanted})` : ''}:`);
  }

  const lines = slots.map((slot, index) => `${index + 1}. ${dateText(slot.date)} — ${slot.label}`);
  const parts = [];
  if (lead) parts.push(lead);
  parts.push(intro);
  parts.push(`${t(lang, 'Doctor', 'डॉक्टर')}: ${doctorName} (${specLabel(spec, lang)}) · ${org.name}${org.city ? `, ${org.city}` : ''} · ₹${fee}`);
  parts.push(lines.join('\n'));
  parts.push(t(lang,
    'Tap a slot (or reply with a time) to continue. You will be asked to confirm before anything is booked.',
    'आगे बढ़ने के लिए स्लॉट दबाएँ (या समय लिखें)। कुछ भी बुक होने से पहले आपसे पुष्टि माँगी जाएगी।'));

  const slotActions = slots.map((slot) => ({
    type: 'select_slot',
    label: `${dateText(slot.date)} · ${slot.label}`,
    doctorId: String(doctor._id),
    startAt: slot.startAt,
  }));
  if (mode !== 'reschedule') {
    slotActions.push({ type: 'link', label: t(lang, 'Find another doctor', 'दूसरा डॉक्टर खोजें'), to: '/doctors' });
  }

  return respond({
    conversation,
    lang,
    intent: mode === 'reschedule' ? 'reschedule_slots' : 'book_slots',
    reply: parts.join('\n'),
    cards: [doctorCardWithSlot(doctor, org, slots[0])],
    actions: slotActions,
    results: {
      doctorId: String(doctor._id),
      doctorName,
      specialization: spec,
      orgId: String(org._id),
      orgName: org.name,
      fee,
      flexible,
      slots: slots.map((slot) => slotPublic(slot, doctor._id)),
      mode,
    },
    suggestions: [],
  });
}

async function loadAppointmentCard(id) {
  const doc = await Appointment.findById(id).populate(tools.APPOINTMENT_POPULATE);
  return doc ? { type: 'appointment', ...tools.appointmentCard(doc) } : null;
}

/* --------------------------- confirmed operations -------------------------- */

async function executionFailure({
  conversation, lang, now, type, params, error, appointment = null,
}) {
  const reason = error?.message || 'Something went wrong';
  const base = t(lang,
    `I could not complete that: ${reason}. No changes were made.`,
    `मैं यह पूरा नहीं कर सका: ${reason}। कोई बदलाव नहीं हुआ।`);
  if (type === 'book') {
    const ref = await tools.resolveDoctorById(params.doctorId);
    if (ref) {
      const offered = await offerDoctorSlots({
        conversation, draft: draftOf(conversation), doctorRef: ref, prefs: { date: params.date }, lang, now, mode: 'book',
      });
      return { ...offered, intent: 'book_failed', reply: `${base}\n\n${offered.reply}` };
    }
    return respond({
      conversation,
      lang,
      intent: 'book_failed',
      reply: base,
      results: { error: reason },
      actions: [{ type: 'link', label: t(lang, 'Find a doctor', 'डॉक्टर खोजें'), to: '/doctors' }],
    });
  }
  if (type === 'reschedule' && appointment) {
    const ref = await tools.resolveDoctorById(String(appointment.doctor));
    if (ref) {
      const offered = await offerDoctorSlots({
        conversation,
        draft: draftOf(conversation),
        doctorRef: ref,
        prefs: { date: params.date },
        lang,
        now,
        mode: 'reschedule',
        appointment,
      });
      return { ...offered, intent: 'reschedule_failed', reply: `${base}\n\n${offered.reply}` };
    }
  }
  return respond({
    conversation, lang, intent: `${type}_failed`, reply: base, results: { error: reason },
  });
}

async function executePending({
  user, conversation, draft, lang, req, now,
}) {
  const pending = conversation.pendingAction;
  const type = pending.type;
  const params = { ...(pending.params || {}) };
  clearPending(conversation);

  if (type === 'book') {
    try {
      const appointment = await appointmentService.book({
        actor: user,
        doctorId: params.doctorId,
        patientId: user._id,
        startAt: new Date(params.startAt),
        reason: params.reason,
      });
      await audit(req, 'appointment.booked', 'Appointment', appointment._id, {
        patient: user._id, clinic: appointment.clinic, metadata: { source: 'ai_assistant' },
      });
      await audit(req, 'ai.appointment_assistant', 'Appointment', appointment._id, {
        patient: user._id, clinic: appointment.clinic, metadata: { operation: 'book', stage: 'confirmed' },
      });
      setDraft(conversation, {});
      const card = await loadAppointmentCard(appointment._id);
      return respond({
        conversation,
        lang,
        intent: 'book_confirmed',
        reply: t(lang,
          `Done — your appointment is booked with ${params.doctorName} (${params.specialization}) at ${params.orgName} on ${dateText(params.date)} at ${params.label}. Consultation fee: ₹${params.fee}.`,
          `हो गया — ${params.orgName} में ${params.doctorName} (${specLabel(params.specialization, 'hi')}) के साथ ${dateText(params.date)} को ${params.label} पर आपका अपॉइंटमेंट बुक हो गया है। परामर्श शुल्क: ₹${params.fee}।`),
        cards: card ? [card] : [],
        actions: [{ type: 'link', label: t(lang, 'Open My Appointments', 'मेरे अपॉइंटमेंट खोलें'), to: '/appointments' }],
        results: {
          appointment: {
            id: String(appointment._id),
            status: appointment.status,
            date: appointment.date,
            startAt: appointment.startAt,
            doctorId: params.doctorId,
          },
        },
        suggestions: lang === 'hi' ? ['मेरे अपॉइंटमेंट दिखाएँ', 'कल डर्मेटोलॉजिस्ट बुक करें'] : ['Show my upcoming appointments', 'Book another appointment'],
      });
    } catch (error) {
      return executionFailure({
        conversation, lang, now, type, params, error,
      });
    }
  }

  if (type === 'cancel') {
    const appointment = await Appointment.findOne({ _id: params.appointmentId, patient: user._id });
    if (!appointment) {
      return respond({
        conversation,
        lang,
        intent: 'cancel_failed',
        reply: t(lang,
          'I could not find that appointment in your account. Nothing was changed.',
          'मुझे आपके खाते में वह अपॉइंटमेंट नहीं मिला। कुछ नहीं बदला गया।'),
        results: { error: 'Appointment not found' },
        suggestions: [],
      });
    }
    try {
      const updated = await appointmentService.cancel(appointment, {
        actor: user, reason: 'Cancelled via SmartClinic AI assistant',
      });
      await audit(req, 'appointment.cancelled', 'Appointment', updated._id, {
        patient: user._id, clinic: updated.clinic, metadata: { source: 'ai_assistant' },
      });
      await audit(req, 'ai.appointment_assistant', 'Appointment', updated._id, {
        patient: user._id, clinic: updated.clinic, metadata: { operation: 'cancel', stage: 'confirmed' },
      });
      setDraft(conversation, {});
      const card = await loadAppointmentCard(updated._id);
      return respond({
        conversation,
        lang,
        intent: 'cancel_confirmed',
        reply: t(lang,
          `Your appointment${params.label ? ` (${params.label})` : ''} has been cancelled.`,
          `आपका अपॉइंटमेंट${params.label ? ` (${params.label})` : ''} रद्द कर दिया गया है।`),
        cards: card ? [card] : [],
        actions: [{ type: 'link', label: t(lang, 'Open My Appointments', 'मेरे अपॉइंटमेंट खोलें'), to: '/appointments' }],
        results: { appointment: { id: String(updated._id), status: updated.status } },
        suggestions: lang === 'hi' ? ['डॉक्टर बुक करें', 'मेरे अपॉइंटमेंट दिखाएँ'] : ['Book a doctor', 'Show my upcoming appointments'],
      });
    } catch (error) {
      return respond({
        conversation,
        lang,
        intent: 'cancel_failed',
        reply: t(lang,
          `I could not cancel that appointment: ${error?.message || 'Something went wrong'}. No changes were made.`,
          `मैं वह अपॉइंटमेंट रद्द नहीं कर सका: ${error?.message || 'कुछ गड़बड़ हुई'}। कोई बदलाव नहीं हुआ।`),
        cards: appointmentCardFromDoc(appointment),
        results: { error: error?.message || 'error' },
        suggestions: [],
      });
    }
  }

  if (type === 'reschedule') {
    const appointment = await Appointment.findOne({ _id: params.appointmentId, patient: user._id });
    if (!appointment) {
      return respond({
        conversation,
        lang,
        intent: 'reschedule_failed',
        reply: t(lang,
          'I could not find that appointment in your account. Nothing was changed.',
          'मुझे आपके खाते में वह अपॉइंटमेंट नहीं मिला। कुछ नहीं बदला गया।'),
        results: { error: 'Appointment not found' },
        suggestions: [],
      });
    }
    try {
      const updated = await appointmentService.reschedule(appointment, new Date(params.startAt), user);
      await audit(req, 'appointment.rescheduled', 'Appointment', updated._id, {
        patient: user._id, clinic: updated.clinic, metadata: { source: 'ai_assistant' },
      });
      await audit(req, 'ai.appointment_assistant', 'Appointment', updated._id, {
        patient: user._id, clinic: updated.clinic, metadata: { operation: 'reschedule', stage: 'confirmed' },
      });
      setDraft(conversation, {});
      const card = await loadAppointmentCard(updated._id);
      return respond({
        conversation,
        lang,
        intent: 'reschedule_confirmed',
        reply: t(lang,
          `Done — your appointment with ${params.doctorName} (${params.specialization}) has been moved to ${dateText(params.date)} at ${params.label} at ${params.orgName}.`,
          `हो गया — ${params.doctorName} के साथ आपका अपॉइंटमेंट ${dateText(params.date)} को ${params.label} पर बदल दिया गया है (${params.orgName})।`),
        cards: card ? [card] : [],
        actions: [{ type: 'link', label: t(lang, 'Open My Appointments', 'मेरे अपॉइंटमेंट खोलें'), to: '/appointments' }],
        results: {
          appointment: {
            id: String(updated._id),
            status: updated.status,
            date: updated.date,
            startAt: updated.startAt,
          },
        },
        suggestions: lang === 'hi' ? ['मेरे अपॉइंटमेंट दिखाएँ'] : ['Show my upcoming appointments'],
      });
    } catch (error) {
      return executionFailure({
        conversation, lang, now, type, params, error, appointment: appointment.toObject(),
      });
    }
  }

  return respond({
    conversation, lang, intent: 'error', reply: t(lang, 'Nothing to do.', 'करने के लिए कुछ नहीं है।'), suggestions: [],
  });
}

function appointmentCardFromDoc(doc) {
  // Best-effort card for an unpopulated appointment (used only in failure messages).
  return {
    type: 'appointment',
    id: String(doc._id),
    status: doc.status,
    date: doc.date,
    startAt: new Date(doc.startAt).toISOString(),
  };
}

function declinePending({
  conversation, lang, req,
}) {
  const pending = conversation.pendingAction;
  const type = pending?.type;
  clearPending(conversation);
  audit(req, 'ai.appointment_assistant', 'AiConversation', conversation._id, {
    metadata: { operation: type, stage: 'declined' },
  });
  return respond({
    conversation,
    lang,
    intent: 'declined',
    reply: t(lang, 'Okay, I have not made any changes.', 'ठीक है, मैंने कोई बदलाव नहीं किया।'),
    suggestions: [],
  });
}

/* ------------------------------- choice lists ------------------------------ */

function draftPrefs(merged) {
  return clean({
    date: merged.date,
    timeWindow: merged.timeWindow,
    exactMinutes: merged.exactMinutes,
    city: merged.city,
    specialization: merged.specialization,
    lat: merged.lat,
    lng: merged.lng,
    excludeDoctorIds: merged.excludeDoctorIds,
  });
}

async function offerDoctorChoices(ctx, candidates, merged) {
  const {
    conversation, draft, lang, now,
  } = ctx;
  const list = [];
  for (const candidate of candidates.slice(0, 6)) {
    const ref = await tools.resolveDoctorById(candidate.id);
    if (!ref) continue;
    const { slots } = await fetchSlots({
      doctor: ref.doctor, org: ref.org, prefs: merged, now, limit: 1,
    });
    list.push({
      ...candidate,
      type: 'doctor',
      nextAvailable: slots[0] ? { date: slots[0].date, count: 1, first: slots[0] } : null,
    });
  }
  if (!list.length) {
    return respond({
      conversation,
      lang,
      intent: 'book_no_doctors',
      reply: t(lang,
        'I could not find any real listed doctors matching that request right now. Please try another specialization or city.',
        'इस अनुरोध से मेल खाता कोई असली सूचीबद्ध डॉक्टर अभी नहीं मिला। कृपया दूसरी विशेषज्ञता या शहर आज़माएँ।'),
      actions: [{ type: 'link', label: t(lang, 'Open doctor directory', 'डॉक्टर सूची खोलें'), to: '/doctors' }],
      suggestions: SUGGESTIONS[lang].slice(0, 3),
    });
  }

  setDraft(conversation, {
    ...draftPrefs(merged),
    doctorCandidates: list.map((item) => item.id),
    doctorId: undefined,
    rescheduleAppointmentId: undefined,
    reschedulePrefs: undefined,
  });

  const lines = list.map((card) => {
    const next = card.nextAvailable?.first;
    const orgText = card.org ? `${card.org.name}${card.org.city ? `, ${card.org.city}` : ''}` : '';
    const nextText = next
      ? t(lang, `next open: ${dateText(next.date)} ${next.label}`, `अगला खुला: ${dateText(next.date)} ${next.label}`)
      : t(lang, 'no open slots in the next 10 days', 'अगले 10 दिनों में कोई खुला स्लॉट नहीं');
    return `• ${card.name} — ${specLabel(card.specialization, lang)}${card.experienceYears ? `, ${card.experienceYears} ${t(lang, 'yrs exp', 'वर्ष अनुभव')}` : ''} — ₹${card.consultationFee} — ${orgText} — ${nextText}`;
  });
  const who = merged.specialization ? ` ${merged.specialization}` : '';
  const where = merged.city ? ` ${t(lang, `in ${merged.city}`, `in ${merged.city}`)}` : '';
  const heading = t(lang, `I found ${list.length} doctor${list.length === 1 ? '' : 's'}${who}${where}. Choose a doctor to see real open slots and fees:`, `${merged.city ? `${merged.city} में ` : ''}${merged.specialization ? `${specLabel(merged.specialization, 'hi')} के ` : ''}${list.length} डॉक्टर मिले। असली खुले स्लॉट और फीस देखने के लिए डॉक्टर चुनें:`);
  const actions = list.map((card) => ({
    type: 'select_doctor',
    doctorId: card.id,
    label: `${card.name} — ${card.specialization} — ₹${card.consultationFee}`,
  }));
  actions.push({ type: 'link', label: t(lang, 'Open doctor directory', 'डॉक्टर सूची खोलें'), to: '/doctors' });

  return respond({
    conversation,
    lang,
    intent: 'doctor_choices',
    reply: `${heading}\n${lines.join('\n')}\n\n${t(lang, 'You will see only real listed doctors and their actual open slots.', 'आपको केवल असली सूचीबद्ध डॉक्टर और उनके वास्तविक खुले स्लॉट दिखेंगे।')}`,
    cards: list,
    actions,
    results: {
      total: list.length,
      specialization: merged.specialization || null,
      city: merged.city || null,
      doctors: list.map((card) => ({
        id: card.id,
        name: card.name,
        specialization: card.specialization,
        consultationFee: card.consultationFee,
        org: card.org ? { id: card.org.id, name: card.org.name, city: card.org.city || '' } : null,
        nextAvailable: card.nextAvailable?.first || null,
      })),
    },
    suggestions: [],
  });
}

async function handleDoctorSearchOrBook(ctx, { excludeCurrent = false } = {}) {
  const {
    conversation, draft, lang, text, location, now,
  } = ctx;
  const prefs = extractPrefs(text, { now });
  const typedCity = await tools.resolveRequestedCity(text);
  const specMatch = await tools.matchSpecialization(text);
  const explicitWindow = extractTimeWindow(text);
  const mentioned = text ? await tools.findDoctorsMentionedInText(text) : [];

  const excludes = new Set(draft.excludeDoctorIds || []);
  let currentDoctorId = draft.doctorId || null;
  if (excludeCurrent && currentDoctorId) {
    excludes.add(currentDoctorId);
    currentDoctorId = null;
  }
  const hasLocation = Number.isFinite(location?.lat) && Number.isFinite(location?.lng);
  const merged = {
    date: prefs.date || draft.date || null,
    timeWindow: prefs.timeWindow || (explicitWindow ? null : (draft.timeWindow || null)),
    exactMinutes: prefs.exactMinutes ?? (explicitWindow ? null : (draft.exactMinutes ?? null)),
    city: typedCity || (hasLocation ? null : (draft.city || null)),
    specialization: specMatch.specialization || draft.specialization || null,
    lat: hasLocation ? location.lat : (typedCity ? undefined : draft.lat),
    lng: hasLocation ? location.lng : (typedCity ? undefined : draft.lng),
    excludeDoctorIds: [...excludes],
  };

  // 1. A real doctor's name was typed in this message.
  if (mentioned.length === 1) {
    const ref = mentioned[0];
    merged.specialization = ref.doctor.specialization || 'General';
    return offerDoctorSlots({
      ...ctx, draft: { ...draft, excludeDoctorIds: merged.excludeDoctorIds }, doctorRef: ref, prefs: merged, lang, now, mode: 'book',
    });
  }
  if (mentioned.length > 1) {
    const candidates = mentioned.map(({ doctor, org }) => doctorCardWithSlot(doctor, org, null));
    return offerDoctorChoices(ctx, candidates, merged);
  }

  // 2. Continue with the doctor already chosen unless the user gave a new specialization.
  if (currentDoctorId && !specMatch.specialization) {
    const ref = await tools.resolveDoctorById(currentDoctorId);
    const cityOk = ref && (!merged.city || String(ref.org.city || '').toLowerCase() === String(merged.city).toLowerCase());
    if (ref && cityOk) {
      return offerDoctorSlots({
        ...ctx, draft: { ...draft, excludeDoctorIds: merged.excludeDoctorIds }, doctorRef: ref, prefs: merged, lang, now, mode: 'book',
      });
    }
  }

  // 3. Search real listed doctors in approved organizations.
  const { doctors } = await tools.searchDoctors({
    specialization: merged.specialization || undefined,
    city: merged.city || undefined,
    lat: merged.city ? undefined : merged.lat,
    lng: merged.city ? undefined : merged.lng,
    limit: 12,
    withAvailability: false,
  });
  const candidates = doctors.filter((card) => !merged.excludeDoctorIds.includes(card.id)).slice(0, 6);

  if (!candidates.length) {
    const known = await tools.listSpecializations();
    setDraft(conversation, {
      ...draft, ...draftPrefs(merged), doctorId: undefined, doctorCandidates: undefined,
    });
    const specText = merged.specialization ? `${merged.specialization} doctor` : 'doctor';
    const where = merged.city ? ` in ${merged.city}` : '';
    const reply = known.length
      ? t(lang,
        `I could not find any real listed ${specText}${where} in approved SmartClinic organizations right now. I only show real listed doctors, so I will not make one up. Available specializations include: ${known.slice(0, 8).join(', ')}.`,
        `मुझे अभी ${merged.city ? `${merged.city} में ` : ''}${merged.specialization ? `${specLabel(merged.specialization, 'hi')} ` : ''}कोई असली सूचीबद्ध डॉक्टर स्वीकृत SmartClinic संस्थानों में नहीं मिला। मैं केवल असली डॉक्टर दिखाता हूँ। उपलब्ध विशेषज्ञताएँ: ${known.slice(0, 8).join(', ')}।`)
      : t(lang,
        `I could not find any real listed ${specText}${where} in approved SmartClinic organizations right now.`,
        `मुझे अभी ${merged.city ? `${merged.city} में ` : ''}कोई असली सूचीबद्ध डॉक्टर स्वीकृत SmartClinic संस्थानों में नहीं मिला।`);
    const suggestions = known.slice(0, 3).map((name) => t(lang, `Book a ${name} doctor`, `${name} डॉक्टर बुक करें`));
    return respond({
      conversation,
      lang,
      intent: 'book_no_doctors',
      reply,
      cards: [],
      actions: [
        { type: 'link', label: t(lang, 'Open doctor directory', 'डॉक्टर सूची खोलें'), to: '/doctors' },
        { type: 'link', label: t(lang, 'Search doctors (any specialization)', 'डॉक्टर खोजें (कोई भी विशेषज्ञता)'), to: '/doctors' },
      ],
      results: {
        total: 0, specialization: merged.specialization || null, city: merged.city || null, specializations: known,
      },
      suggestions: suggestions.length ? suggestions : SUGGESTIONS[lang].slice(0, 3),
    });
  }

  if (candidates.length === 1) {
    const ref = await tools.resolveDoctorById(candidates[0].id);
    if (ref) {
      return offerDoctorSlots({
        ...ctx, draft: { ...draft, excludeDoctorIds: merged.excludeDoctorIds }, doctorRef: ref, prefs: merged, lang, now, mode: 'book',
      });
    }
  }
  return offerDoctorChoices(ctx, candidates, merged);
}

async function chooseDoctorSelection(ctx) {
  const {
    conversation, draft, lang, selection, now,
  } = ctx;
  const ref = await tools.resolveDoctorById(selection.doctorId);
  if (!ref) {
    return respond({
      conversation,
      lang,
      intent: 'doctor_unavailable',
      reply: t(lang,
        'That doctor is no longer available in an approved organization. No appointment was created. Please search again.',
        'वह डॉक्टर अब किसी स्वीकृत संस्थान में उपलब्ध नहीं है। कोई अपॉइंटमेंट नहीं बना। कृपया फिर से खोजें।'),
      actions: [{ type: 'link', label: t(lang, 'Find doctors', 'डॉक्टर खोजें'), to: '/doctors' }],
      suggestions: [],
    });
  }
  return offerDoctorSlots({
    ...ctx, doctorRef: ref, prefs: prefsFromDraft(draft), lang, now, mode: 'book',
  });
}

async function handleSlotSelection(ctx) {
  const {
    conversation, draft, lang, selection, user, now,
  } = ctx;
  const rescheduleId = draft.rescheduleAppointmentId || null;
  let appointment = null;
  if (rescheduleId) {
    appointment = await Appointment.findOne({ _id: rescheduleId, patient: user._id });
    if (!appointment || appointment.status !== 'booked' || appointment.startAt <= now) {
      setDraft(conversation, {
        ...draft, rescheduleAppointmentId: undefined, reschedulePrefs: undefined, doctorId: undefined,
      });
      return respond({
        conversation,
        lang,
        intent: 'reschedule_unavailable',
        reply: t(lang,
          'That appointment can no longer be rescheduled here (it may have been cancelled, completed or already started). No changes were made.',
          'वह अपॉइंटमेंट अब यहाँ से रीशेड्यूल नहीं हो सकता (शायद रद्द, पूरा या शुरू हो चुका है)। कोई बदलाव नहीं हुआ।'),
        suggestions: [],
      });
    }
  }
  const ref = await tools.resolveDoctorById(selection.doctorId);
  if (!ref) {
    return respond({
      conversation,
      lang,
      intent: 'slot_invalid',
      reply: t(lang,
        'That doctor is no longer available in an approved organization. Nothing was booked.',
        'वह डॉक्टर अब किसी स्वीकृत संस्थान में उपलब्ध नहीं है। कुछ बुक नहीं हुआ।'),
      suggestions: [],
    });
  }
  if (rescheduleId && String(appointment.doctor) !== String(ref.doctor._id)) {
    return respond({
      conversation,
      lang,
      intent: 'slot_invalid',
      reply: t(lang,
        'That slot belongs to a different doctor. Rescheduling keeps the same doctor — to change the doctor, cancel this appointment and book a new one.',
        'वह स्लॉट किसी दूसरे डॉक्टर का है। रीशेड्यूल में डॉक्टर वही रहता है — डॉक्टर बदलने के लिए यह अपॉइंटमेंट रद्द करके नया बुक करें।'),
      suggestions: [],
    });
  }
  const offset = ref.org.utcOffsetMinutes ?? 330;
  const chosen = new Date(selection.startAt);
  if (Number.isNaN(chosen.getTime())) throw ApiError.badRequest('Invalid slot time');
  const date = time.localDate(chosen, offset);
  const open = await tools.slotsForDoctor({
    doctor: ref.doctor, org: ref.org, date, limit: 80, now,
  });
  const match = open.slots.find((slot) => new Date(slot.startAt).getTime() === chosen.getTime());
  const mode = rescheduleId ? 'reschedule' : 'book';
  const reapplyPrefs = rescheduleId ? (draft.reschedulePrefs || {}) : prefsFromDraft(draft);

  if (!match) {
    return offerDoctorSlots({
      ...ctx,
      doctorRef: ref,
      prefs: reapplyPrefs,
      lang,
      now,
      mode,
      appointment,
      lead: t(lang,
        'That slot is no longer open, so nothing was booked. Here are the current open slots:',
        'वह स्लॉट अब खुला नहीं है, इसलिए कुछ बुक नहीं हुआ। ये वर्तमान खुले स्लॉट हैं:'),
    });
  }

  const spec = ref.doctor.specialization || 'General';
  const doctorName = ref.doctor.user?.name || 'Doctor';
  const fee = ref.doctor.consultationFee ?? 0;

  if (rescheduleId && appointment.startAt.getTime() === chosen.getTime()) {
    return respond({
      conversation,
      lang,
      intent: 'slot_invalid',
      reply: t(lang,
        'That is already the time of this appointment. Please pick a different open slot.',
        'यह इस अपॉइंटमेंट का वर्तमान समय ही है। कृपया कोई दूसरा खुला स्लॉट चुनें।'),
      suggestions: [],
    });
  }

  const slot = {
    startAt: match.startAt, endAt: match.endAt, date: match.date, time: match.time, label: match.label,
  };

  if (rescheduleId) {
    const oldSlot = tools.formatSlot(appointment.startAt, appointment.endAt, offset);
    const params = {
      appointmentId: String(appointment._id),
      doctorId: String(ref.doctor._id),
      startAt: slot.startAt,
      endAt: slot.endAt,
      date: slot.date,
      time: slot.time,
      label: slot.label,
      doctorName,
      specialization: spec,
      orgName: ref.org.name,
      fee,
      oldDate: appointment.date,
      oldLabel: oldSlot.label,
      reason: `Rescheduled via SmartClinic AI assistant (${spec})`,
    };
    const summary = rescheduleSummary(params, lang);
    setDraft(conversation, {
      doctorId: String(ref.doctor._id),
      specialization: spec,
      rescheduleAppointmentId: String(appointment._id),
      reschedulePrefs: clean(reapplyPrefs),
    });
    setPending(conversation, 'reschedule', params, summary);
    await audit(ctx.req, 'ai.appointment_assistant', 'AiConversation', conversation._id, {
      metadata: { operation: 'reschedule', stage: 'confirmation_requested' },
    });
    return confirmResponse({
      conversation, lang, intent: 'reschedule_confirm', summary,
    });
  }

  const params = {
    doctorId: String(ref.doctor._id),
    startAt: slot.startAt,
    endAt: slot.endAt,
    date: slot.date,
    time: slot.time,
    label: slot.label,
    doctorName,
    specialization: spec,
    orgName: ref.org.name,
    fee,
    reason: `Consultation (${spec})`,
  };
  const summary = bookSummary(params, lang);
  setDraft(conversation, {
    ...draft,
    doctorId: String(ref.doctor._id),
    specialization: spec,
    doctorCandidates: undefined,
    rescheduleAppointmentId: undefined,
    reschedulePrefs: undefined,
  });
  setPending(conversation, 'book', params, summary);
  await audit(ctx.req, 'ai.appointment_assistant', 'AiConversation', conversation._id, {
    metadata: { operation: 'book', stage: 'confirmation_requested' },
  });
  return confirmResponse({ conversation, lang, intent: 'book_confirm', summary });
}

/* --------------------------------- commands -------------------------------- */

const kindLabel = (type) => String(type || '').replace(/_/g, ' ');

async function handleUpcoming({ conversation, lang, user }) {
  const upcoming = await tools.patientUpcomingAppointments(user._id, { limit: 5 });
  if (!upcoming.length) {
    return respond({
      conversation,
      lang,
      intent: 'upcoming_appointments',
      reply: t(lang,
        'You have no upcoming appointments right now. Would you like to book one?',
        'अभी आपका कोई आने वाला अपॉइंटमेंट नहीं है। क्या आप नया बुक करना चाहेंगे?'),
      actions: [{ type: 'link', label: t(lang, 'Book an appointment', 'अपॉइंटमेंट बुक करें'), to: '/ai/appointment' }],
      results: { upcoming: [] },
      suggestions: SUGGESTIONS[lang].slice(0, 3),
    });
  }
  const lines = upcoming.map((a) => `• ${a.doctor.name} (${a.doctor.specialization}) — ${dateText(a.date)} ${a.timeLabel} — ${a.org?.name || ''} — ${String(a.status).replace('_', ' ')}`);
  return respond({
    conversation,
    lang,
    intent: 'upcoming_appointments',
    reply: t(lang,
      `Here ${upcoming.length === 1 ? 'is' : 'are'} your next ${upcoming.length} appointment${upcoming.length === 1 ? '' : 's'}:\n${lines.join('\n')}`,
      `आपके अगले ${upcoming.length} अपॉइंटमेंट:\n${lines.join('\n')}`),
    cards: upcoming.map((a) => ({ type: 'appointment', ...a })),
    actions: [{ type: 'link', label: t(lang, 'Open My Appointments', 'मेरे अपॉइंटमेंट खोलें'), to: '/appointments' }],
    results: {
      upcoming: upcoming.map((a) => ({
        id: a.id, date: a.date, startAt: a.startAt, status: a.status, doctorName: a.doctor.name,
      })),
    },
    suggestions: lang === 'hi'
      ? ['मेरा अपॉइंटमेंट रीशेड्यूल करें', 'मेरा अपॉइंटमेंट कैंसिल करें', 'डॉक्टर बुक करें']
      : ['Reschedule my appointment', 'Cancel my appointment', 'Book a doctor'],
  });
}

async function handleNearby({
  conversation, draft, lang, text, location,
}) {
  const city = await tools.resolveRequestedCity(text);
  const lat = Number.isFinite(location?.lat) ? location.lat : draft.lat;
  const lng = Number.isFinite(location?.lng) ? location.lng : draft.lng;
  const type = /hospital|aspatal|अस्पताल/i.test(text) ? 'hospital'
    : (/diagnostic|lab\b|जाँच/i.test(text) ? 'diagnostic_center' : undefined);
  const useGeo = !city && Number.isFinite(lat) && Number.isFinite(lng);
  const { organizations, total } = await tools.searchOrganizations({
    city: city || undefined,
    lat: useGeo ? lat : undefined,
    lng: useGeo ? lng : undefined,
    radiusKm: 25,
    type,
    limit: 6,
  });
  if (!organizations.length) {
    return respond({
      conversation,
      lang,
      intent: 'nearby_orgs',
      reply: t(lang,
        `I could not find any approved${type ? ` ${kindLabel(type)}` : ' hospital or clinic'}${city ? ` in ${city}` : ' matching that search'} right now. I only list real approved organizations.`,
        `इस खोज से मेल खाता कोई स्वीकृत${type ? ' अस्पताल/क्लिनिक' : ' अस्पताल या क्लिनिक'}${city ? ` ${city} में` : ''} अभी नहीं मिला।`),
      actions: [{ type: 'link', label: t(lang, 'Open care finder', 'केयर फाइंडर खोलें'), to: '/nearby' }],
      results: { city: city || null, total: 0 },
      suggestions: lang === 'hi' ? ['मेरे पास डॉक्टर खोजें', 'डॉक्टर बुक करें'] : ['Find a doctor near me', 'Book a doctor'],
    });
  }
  const lines = organizations.map((org) => {
    const dist = Number.isFinite(org.distanceKm) ? ` — ${org.distanceKm} km` : '';
    const fee = Number.isFinite(org.minConsultationFee) ? ` — ${t(lang, 'fees from', 'फीस शुरू')} ₹${org.minConsultationFee}` : '';
    const docs = org.doctorCount
      ? ` — ${org.doctorCount} ${t(lang, `doctor${org.doctorCount === 1 ? '' : 's'}`, 'डॉक्टर')}`
      : '';
    return `• ${org.name} (${kindLabel(org.type || 'clinic')}) — ${org.address}${org.city ? `, ${org.city}` : ''}${dist}${fee}${docs}`;
  });
  const heading = t(lang,
    `I found ${total} approved organization${total === 1 ? '' : 's'}${city ? ` in ${city}` : useGeo ? ' within 25 km of your location' : ''}${type ? ` (${kindLabel(type)})` : ''}:`,
    `${city ? `${city} में ` : useGeo ? 'आपके स्थान से 25 किमी के भीतर ' : ''}${total} स्वीकृत संस्थान मिले:`);
  return respond({
    conversation,
    lang,
    intent: 'nearby_orgs',
    reply: `${heading}\n${lines.join('\n')}\n\n${t(lang, 'Open the care finder to see them on the map.', 'नक्शे पर देखने के लिए केयर फाइंडर खोलें।')}`,
    cards: organizations.map((org) => ({ type: 'organization', ...org })),
    actions: [{ type: 'link', label: t(lang, 'Open care finder', 'केयर फाइंडर खोलें'), to: '/nearby' }],
    results: {
      city: city || null,
      total,
      organizations: organizations.map((org) => ({
        id: org.id, name: org.name, city: org.city, distanceKm: org.distanceKm ?? null,
      })),
    },
    suggestions: lang === 'hi' ? ['मेरे पास डॉक्टर खोजें', 'डॉक्टर बुक करें'] : ['Find a doctor near me', 'Book a doctor'],
  });
}

async function handleEarliest(ctx) {
  const {
    conversation, draft, lang, text, location, now,
  } = ctx;
  const prefs = extractPrefs(text, { now });
  const typedCity = await tools.resolveRequestedCity(text);
  const specMatch = await tools.matchSpecialization(text);
  const mentioned = text ? await tools.findDoctorsMentionedInText(text) : [];
  const specialization = specMatch.specialization || mentioned[0]?.doctor?.specialization || draft.specialization || null;
  const city = typedCity || (location ? null : (draft.city || null)) || null;
  const lat = Number.isFinite(location?.lat) ? location.lat : (typedCity ? undefined : draft.lat);
  const lng = Number.isFinite(location?.lng) ? location.lng : (typedCity ? undefined : draft.lng);
  const date = prefs.date || null;
  const timeWindow = prefs.timeWindow || null;
  const exactMinutes = prefs.exactMinutes ?? null;

  const refs = [];
  if (mentioned.length) refs.push(...mentioned.slice(0, 5));
  else {
    const { doctors } = await tools.searchDoctors({
      specialization: specialization || undefined,
      city: city || undefined,
      lat: city ? undefined : lat,
      lng: city ? undefined : lng,
      limit: 8,
      withAvailability: false,
    });
    for (const card of doctors.slice(0, 6)) {
      const ref = await tools.resolveDoctorById(card.id);
      if (ref) refs.push(ref);
    }
  }

  const wantsPrefs = Boolean(date || timeWindow || exactMinutes != null);
  const filterPrefs = { date, timeWindow, exactMinutes };
  const results = [];
  for (const ref of refs.slice(0, 6)) {
    let found = null;
    let strict = false;
    if (wantsPrefs) {
      const base = await tools.slotsForDoctor({
        doctor: ref.doctor, org: ref.org, date: date || undefined, limit: 80, searchDays: date ? 1 : 10, now,
      });
      const matched = base.slots.filter((slot) => matchesPrefs(slot, filterPrefs));
      if (matched.length) {
        found = matched[0];
        strict = true;
      }
    }
    if (!found) {
      const flex = await tools.slotsForDoctor({
        doctor: ref.doctor, org: ref.org, limit: 10, searchDays: 14, now,
      });
      found = flex.slots[0] || null;
      strict = false;
    }
    if (!found) continue;
    results.push({ card: doctorCardWithSlot(ref.doctor, ref.org, found), earliest: found, strict });
  }
  results.sort((a, b) => new Date(a.earliest.startAt) - new Date(b.earliest.startAt) || a.card.name.localeCompare(b.card.name));
  const top = results.slice(0, 5);

  setDraft(conversation, {
    specialization,
    city,
    lat,
    lng,
    date: date || undefined,
    timeWindow: timeWindow || undefined,
    exactMinutes: exactMinutes ?? undefined,
    doctorCandidates: top.map((item) => item.card.id),
    doctorId: undefined,
    rescheduleAppointmentId: undefined,
    reschedulePrefs: undefined,
    cancelAppointmentId: undefined,
  });

  if (!top.length) {
    return respond({
      conversation,
      lang,
      intent: 'earliest_slots',
      reply: t(lang,
        `No open slots were found for ${specialization ? `${specialization} ` : ''}doctors${city ? ` in ${city}` : ''} in the next 14 days. I only show real availability.`,
        `${city ? `${city} में ` : ''}${specialization ? `${specLabel(specialization, 'hi')} ` : ''}डॉक्टरों के लिए अगले 14 दिनों में कोई खुला स्लॉट नहीं मिला। मैं केवल असली उपलब्धता दिखाता हूँ।`),
      actions: [{ type: 'link', label: t(lang, 'Open doctor directory', 'डॉक्टर सूची खोलें'), to: '/doctors' }],
      results: {
        earliest: [], specialization: specialization || null, city: city || null,
      },
      suggestions: SUGGESTIONS[lang].slice(0, 3),
    });
  }

  const anyStrict = top.some((item) => item.strict);
  const prefLine = wantsPrefs ? preferenceText({ date, timeWindow, exactMinutes }, lang) : '';
  const intro = wantsPrefs && !anyStrict
    ? t(lang, `No open slot matched ${prefLine}, so here are the earliest real openings:`, `${prefLine} कोई खुला स्लॉट नहीं मिला, इसलिए ये सबसे जल्दी असली खुले स्लॉट हैं:`)
    : t(lang,
      `Earliest real openings${specialization ? ` for ${specialization}` : ''}${city ? ` in ${city}` : ''}${prefLine ? ` (${prefLine})` : ''}:`,
      `${city ? `${city} में ` : ''}${specialization ? `${specLabel(specialization, 'hi')} के लिए ` : ''}सबसे जल्दी उपलब्ध असली स्लॉट${prefLine ? ` (${prefLine})` : ''}:`);
  const lines = top.map(({ card, earliest, strict }) => `• ${card.name} (${card.specialization}) — ${card.org?.name || ''} — ₹${card.consultationFee} — ${dateText(earliest.date)} ${earliest.label}${wantsPrefs && !strict ? ` (${t(lang, 'not your preferred time', 'आपका पसंदीदा समय नहीं')})` : ''}`);

  const actions = top.slice(0, 3).map(({ card, earliest }) => ({
    type: 'select_slot',
    label: `${card.name} · ${dateText(earliest.date)} · ${earliest.label}`,
    doctorId: card.id,
    startAt: earliest.startAt,
  }));
  for (const { card } of top.slice(0, 3)) {
    actions.push({ type: 'select_doctor', doctorId: card.id, label: `${t(lang, 'See slots', 'स्लॉट देखें')}: ${card.name}` });
  }

  return respond({
    conversation,
    lang,
    intent: 'earliest_slots',
    reply: `${intro}\n${lines.join('\n')}\n\n${t(lang, 'Tap a slot to continue — you will confirm before anything is booked.', 'आगे बढ़ने के लिए स्लॉट दबाएँ — बुक होने से पहले आप पुष्टि करेंगे।')}`,
    cards: top.map(({ card }) => card),
    actions,
    results: {
      specialization: specialization || null,
      city: city || null,
      earliest: top.map(({ card, earliest, strict }) => ({
        doctorId: card.id,
        name: card.name,
        specialization: card.specialization,
        fee: card.consultationFee,
        org: card.org ? { id: card.org.id, name: card.org.name } : null,
        date: earliest.date,
        time: earliest.time,
        label: earliest.label,
        startAt: earliest.startAt,
        matchesPreference: strict,
      })),
    },
    suggestions: [],
  });
}

/* ------------------------------ cancel / reschedule ------------------------ */

async function resolveTargetAppointment({
  user, draft, draftKey, text, forcedId, now,
}) {
  const bookable = await tools.patientBookableAppointments(user._id, { now });
  if (forcedId) {
    const found = bookable.find((item) => String(item.doc._id) === String(forcedId));
    if (found) return { target: found, bookable };
    const doc = await Appointment.findOne({ _id: forcedId, patient: user._id });
    if (!doc) return { error: 'not_found', bookable };
    return { error: doc.status !== 'booked' ? 'status' : 'past', status: doc.status, bookable };
  }
  if (!bookable.length) return { empty: true, bookable };
  const stored = draft[draftKey];
  if (stored) {
    const found = bookable.find((item) => String(item.doc._id) === String(stored));
    if (found) return { target: found, bookable };
  }
  const mentioned = text ? await tools.findDoctorsMentionedInText(text) : [];
  if (mentioned.length) {
    const ids = new Set(mentioned.map((m) => String(m.doctor._id)));
    const matched = bookable.filter((item) => ids.has(String(item.doc.doctor?._id || item.doc.doctor)));
    if (matched.length === 1) return { target: matched[0], bookable };
    if (matched.length > 1) return { ambiguous: true, matches: matched, bookable };
  }
  if (bookable.length === 1) return { target: bookable[0], bookable };
  return { ambiguous: true, matches: bookable, bookable };
}

function targetErrorMessage({ resolved, lang, verb }) {
  const isCancel = verb === 'cancel';
  if (resolved.error === 'not_found') {
    return t(lang, 'I could not find that appointment in your account. Nothing was changed.', 'मुझे आपके खाते में वह अपॉइंटमेंट नहीं मिला। कुछ नहीं बदला गया।');
  }
  if (resolved.error === 'status') {
    return t(lang,
      `That appointment is "${String(resolved.status).replace('_', ' ')}", so it cannot be ${isCancel ? 'cancelled' : 'rescheduled'} here. Only future booked appointments can be ${isCancel ? 'self-cancelled' : 'rescheduled'} — please contact the clinic reception.`,
      `वह अपॉइंटमेंट "${resolved.status}" स्थिति में है, इसलिए यहाँ से ${isCancel ? 'रद्द' : 'रीशेड्यूल'} नहीं हो सकता। केवल भविष्य के बुक अपॉइंटमेंट ही ${isCancel ? 'खुद रद्द' : 'रीशेड्यूल'} हो सकते हैं — कृपया क्लिनिक रिसेप्शन से संपर्क करें।`);
  }
  return t(lang,
    `That appointment has already started or passed, so it cannot be ${isCancel ? 'cancelled' : 'rescheduled'} here. Please contact the clinic reception.`,
    `वह अपॉइंटमेंट शुरू हो चुका है या बीत चुका है, इसलिए यहाँ से ${isCancel ? 'रद्द' : 'रीशेड्यूल'} नहीं हो सकता। कृपया क्लिनिक रिसेप्शन से संपर्क करें।`);
}

async function handleCancel(ctx) {
  const {
    conversation, draft, lang, text, user, now, selection,
  } = ctx;
  const forcedId = selection?.kind === 'appointment' ? selection.appointmentId : undefined;
  const resolved = await resolveTargetAppointment({
    user, draft, draftKey: 'cancelAppointmentId', text, forcedId, now,
  });
  if (resolved.empty) {
    setDraft(conversation, {
      ...draft, cancelAppointmentId: undefined, rescheduleAppointmentId: undefined, reschedulePrefs: undefined,
    });
    return respond({
      conversation,
      lang,
      intent: 'cancel_unavailable',
      reply: t(lang,
        'You have no upcoming booked appointments that can be cancelled here. Only future booked appointments can be self-cancelled — for a checked-in, started or past appointment please contact the clinic reception.',
        'रद्द करने के लिए आपका कोई आगामी बुक किया हुआ अपॉइंटमेंट नहीं है। केवल भविष्य के बुक किए अपॉइंटमेंट ही खुद रद्द हो सकते हैं — चेक-इन, शुरू या पुराने अपॉइंटमेंट के लिए क्लिनिक रिसेप्शन से संपर्क करें।'),
      suggestions: [],
    });
  }
  if (resolved.error) {
    return respond({
      conversation,
      lang,
      intent: 'cancel_unavailable',
      reply: targetErrorMessage({ resolved, lang, verb: 'cancel' }),
      suggestions: [],
    });
  }
  if (resolved.ambiguous) {
    setDraft(conversation, { ...draft, cancelAppointmentId: undefined });
    const cards = resolved.matches.map(({ card }) => ({ type: 'appointment', ...card }));
    const actions = resolved.matches.map(({ doc, card }) => ({
      type: 'select_appointment',
      action: 'cancel',
      appointmentId: String(doc._id),
      label: `${t(lang, 'Cancel', 'रद्द करें')}: ${card.doctor.name} — ${dateText(card.date)} ${card.timeLabel}`,
    }));
    return respond({
      conversation,
      lang,
      intent: 'cancel_choices',
      reply: t(lang,
        `Which appointment would you like to cancel? You have ${resolved.matches.length} upcoming booked appointments:`,
        `आप कौन-सा अपॉइंटमेंट रद्द करना चाहेंगे? आपके ${resolved.matches.length} आगामी बुक अपॉइंटमेंट हैं:`),
      cards,
      actions,
      results: {
        appointments: resolved.matches.map(({ card }) => ({
          id: card.id, date: card.date, time: card.timeLabel, doctorName: card.doctor.name,
        })),
      },
      suggestions: [],
    });
  }

  const { doc, card } = resolved.target;
  const summary = cancelSummary(card, lang);
  setDraft(conversation, { ...draft, cancelAppointmentId: String(doc._id) });
  setPending(conversation, 'cancel', {
    appointmentId: String(doc._id),
    label: `${card.doctor.name} — ${dateText(card.date)} ${card.timeLabel}`,
  }, summary);
  await audit(ctx.req, 'ai.appointment_assistant', 'AiConversation', conversation._id, {
    metadata: { operation: 'cancel', stage: 'confirmation_requested' },
  });
  return confirmResponse({
    conversation, lang, intent: 'cancel_confirm', summary,
  });
}

async function handleReschedule(ctx) {
  const {
    conversation, draft, lang, text, user, now, selection,
  } = ctx;
  const forcedId = selection?.kind === 'appointment' ? selection.appointmentId : undefined;
  const resolved = await resolveTargetAppointment({
    user, draft, draftKey: 'rescheduleAppointmentId', text, forcedId, now,
  });
  if (resolved.empty) {
    setDraft(conversation, { ...draft, rescheduleAppointmentId: undefined, reschedulePrefs: undefined });
    return respond({
      conversation,
      lang,
      intent: 'reschedule_unavailable',
      reply: t(lang,
        'You have no upcoming booked appointments that can be rescheduled here. Only future booked appointments can be rescheduled — for others please contact the clinic reception.',
        'रीशेड्यूल करने के लिए आपका कोई आगामी बुक किया हुआ अपॉइंटमेंट नहीं है। केवल भविष्य के बुक अपॉइंटमेंट ही रीशेड्यूल हो सकते हैं — बाकी के लिए क्लिनिक रिसेप्शन से संपर्क करें।'),
      suggestions: [],
    });
  }
  if (resolved.error) {
    return respond({
      conversation,
      lang,
      intent: 'reschedule_unavailable',
      reply: targetErrorMessage({ resolved, lang, verb: 'reschedule' }),
      suggestions: [],
    });
  }
  if (resolved.ambiguous) {
    setDraft(conversation, { ...draft, rescheduleAppointmentId: undefined, reschedulePrefs: undefined });
    const cards = resolved.matches.map(({ card }) => ({ type: 'appointment', ...card }));
    const actions = resolved.matches.map(({ doc, card }) => ({
      type: 'select_appointment',
      action: 'reschedule',
      appointmentId: String(doc._id),
      label: `${t(lang, 'Reschedule', 'रीशेड्यूल करें')}: ${card.doctor.name} — ${dateText(card.date)} ${card.timeLabel}`,
    }));
    return respond({
      conversation,
      lang,
      intent: 'reschedule_choices',
      reply: t(lang,
        `Which appointment would you like to reschedule? You have ${resolved.matches.length} upcoming booked appointments:`,
        `आप कौन-सा अपॉइंटमेंट रीशेड्यूल करना चाहेंगे? आपके ${resolved.matches.length} आगामी बुक अपॉइंटमेंट हैं:`),
      cards,
      actions,
      results: {
        appointments: resolved.matches.map(({ card }) => ({
          id: card.id, date: card.date, time: card.timeLabel, doctorName: card.doctor.name,
        })),
      },
      suggestions: [],
    });
  }

  const { doc: appt, card } = resolved.target;
  const prefsNow = extractPrefs(text, { now });
  const sameAsDraft = draft.rescheduleAppointmentId && String(draft.rescheduleAppointmentId) === String(appt._id);
  const prev = sameAsDraft ? (draft.reschedulePrefs || {}) : {};
  const hasPrev = prev.date || prev.timeWindow || prev.exactMinutes != null;
  const merged = prefsNow.hasWhen ? prefsNow : (hasPrev ? prev : null);

  if (!merged) {
    setDraft(conversation, {
      ...draft,
      rescheduleAppointmentId: String(appt._id),
      reschedulePrefs: undefined,
      cancelAppointmentId: undefined,
    });
    return respond({
      conversation,
      lang,
      intent: 'reschedule_need_time',
      reply: t(lang,
        `Sure — what new date and time would you like for your appointment with ${card.doctor.name} (${card.doctor.specialization}) on ${dateText(card.date)} at ${card.timeLabel}? You can say e.g. "tomorrow afternoon" or "Friday 11:30 am".`,
        `ठीक है — ${card.doctor.name} (${specLabel(card.doctor.specialization, 'hi')}) के साथ ${dateText(card.date)} ${card.timeLabel} वाले अपॉइंटमेंट के लिए नई तारीख और समय क्या रखें? जैसे "कल दोपहर" या "शुक्रवार सुबह 11:30" कहें।`),
      cards: [{ type: 'appointment', ...card }],
      actions: [],
      results: { appointment: { id: card.id, date: card.date, startAt: card.startAt } },
      suggestions: lang === 'hi'
        ? ['कल दोपहर', 'परसों सुबह 11:00 बजे', 'इस शुक्रवार दोपहर']
        : ['Tomorrow afternoon', 'Day after tomorrow 11:00 am', 'This Friday morning'],
    });
  }

  const ref = await tools.resolveDoctorById(String(appt.doctor?._id || appt.doctor));
  if (!ref) {
    return respond({
      conversation,
      lang,
      intent: 'reschedule_unavailable',
      reply: t(lang,
        'The doctor for this appointment is no longer available in an approved organization, so it cannot be rescheduled here. You can cancel it or contact the clinic reception.',
        'इस अपॉइंटमेंट के डॉक्टर अब किसी स्वीकृत संस्थान में उपलब्ध नहीं हैं, इसलिए यहाँ से रीशेड्यूल नहीं हो सकता। आप इसे रद्द कर सकते हैं या क्लिनिक रिसेप्शन से संपर्क करें।'),
      cards: [{ type: 'appointment', ...card }],
      actions: [{
        type: 'select_appointment',
        action: 'cancel',
        appointmentId: String(appt._id),
        label: t(lang, 'Cancel this appointment', 'यह अपॉइंटमेंट रद्द करें'),
      }],
      suggestions: [],
    });
  }

  const lead = t(lang,
    `Rescheduling your appointment with ${card.doctor.name} (${card.doctor.specialization}), currently ${dateText(card.date)} at ${card.timeLabel}.`,
    `${card.doctor.name} (${specLabel(card.doctor.specialization, 'hi')}) के साथ आपका अपॉइंटमेंट, अभी ${dateText(card.date)} ${card.timeLabel} पर है।`);
  return offerDoctorSlots({
    ...ctx, doctorRef: ref, prefs: merged, lang, now, mode: 'reschedule', appointment: appt, lead,
  });
}

async function handleAppointmentSelection(ctx) {
  if (ctx.selection?.action === 'reschedule') return handleReschedule(ctx);
  return handleCancel(ctx);
}

/* --------------------------------- routing --------------------------------- */

async function route(ctx) {
  const {
    conversation, lang, text, selection, confirm, now,
  } = ctx;
  const kind = selection?.kind;
  const hasPending = pendingIsActive(conversation, now);
  const hadPending = Boolean(conversation.pendingAction) && !hasPending;
  if (hasPending) {
    if (kind === 'confirm' || confirm === true || YES_RE.test(text)) return executePending(ctx);
    if (kind === 'decline' || NO_RE.test(text)) return declinePending(ctx);
    // Any other instruction supersedes the pending action without executing it.
    clearPending(conversation);
  } else if (hadPending) {
    clearPending(conversation); // expired
    if (kind === 'confirm' || confirm === true || YES_RE.test(text)) {
      return respond({
        conversation,
        lang,
        intent: 'no_pending',
        reply: t(lang,
          'That confirmation request has expired (options are held for 10 minutes), so nothing was changed. Please choose the slot again if you still want to book.',
          'वह पुष्टि अनुरोध समय-समाप्त हो गया है (विकल्प केवल 10 मिनट तक सुरक्षित रहते हैं), इसलिए कुछ नहीं बदला गया। बुक करना हो तो कृपया स्लॉट फिर से चुनें।'),
        suggestions: SUGGESTIONS[lang],
      });
    }
    if (kind === 'decline' || NO_RE.test(text)) {
      return respond({
        conversation,
        lang,
        intent: 'nothing_to_decline',
        reply: t(lang, 'That request already expired, so there is nothing to cancel and nothing was changed.', 'वह अनुरोध पहले ही समाप्त हो चुका है, इसलिए रद्द करने को कुछ नहीं है और कुछ नहीं बदला।'),
        suggestions: SUGGESTIONS[lang],
      });
    }
  }
  if (kind === 'confirm') {
    return respond({
      conversation,
      lang,
      intent: 'no_pending',
      reply: t(lang, 'There is nothing waiting for confirmation right now. Nothing was changed.', 'अभी पुष्टि के लिए कुछ लंबित नहीं है। कुछ नहीं बदला गया।'),
      suggestions: SUGGESTIONS[lang],
    });
  }
  if (kind === 'decline') {
    return respond({
      conversation,
      lang,
      intent: 'nothing_to_decline',
      reply: t(lang, 'There is nothing waiting to cancel right now.', 'अभी रद्द करने के लिए कुछ लंबित नहीं है।'),
      suggestions: SUGGESTIONS[lang],
    });
  }

  ctx.draft = draftOf(conversation);
  if (kind === 'doctor') return chooseDoctorSelection(ctx);
  if (kind === 'slot') return handleSlotSelection(ctx);
  if (kind === 'appointment') return handleAppointmentSelection(ctx);

  const changingAppointment = CHANGE_RE.test(text) && /appointment|booking|slot|time|अपॉइंटमेंट|समय/i.test(text);
  if (CANCEL_RE.test(text) && !RESCHEDULE_RE.test(text) && !changingAppointment) return handleCancel(ctx);
  if (RESCHEDULE_RE.test(text) || changingAppointment) return handleReschedule(ctx);
  if (SHOW_UPCOMING_RE.test(text) && !BOOK_VERB_RE.test(text)) return handleUpcoming(ctx);

  const nearbyOrg = ORG_NOUN.test(text)
    && (NEARBY_RE.test(text) || /\b(in|at|near|around|show|find|list|closest|nearest|dikhao)\b|में|दिखाओ|खोजो/i.test(text))
    && !BOOK_VERB_RE.test(text)
    && !DOCTOR_WORD_RE.test(text);
  if (nearbyOrg) return handleNearby(ctx);
  if (EARLIEST_RE.test(text)) return handleEarliest(ctx);
  if (FIND_DOCTOR_RE.test(text)) return handleDoctorSearchOrBook(ctx, { excludeCurrent: true });
  // A date/time reply to "what new date and time would you like?" continues the reschedule.
  if (ctx.draft.rescheduleAppointmentId && extractPrefs(text, { now }).hasWhen) return handleReschedule(ctx);
  return handleDoctorSearchOrBook(ctx, { excludeCurrent: false });
}

function syntheticText(selection, confirm) {
  if (selection?.kind === 'confirm' || confirm === true) return 'Confirm';
  if (selection?.kind === 'decline') return 'No, cancel';
  if (selection?.kind === 'doctor') return 'Select doctor';
  if (selection?.kind === 'slot') return 'Select slot';
  if (selection?.kind === 'appointment') return selection.action === 'reschedule' ? 'Reschedule appointment' : 'Cancel appointment';
  return '';
}

/* --------------------------------- entry ---------------------------------- */

async function handle({
  user, message, language, conversationId, location, selection, confirm, inputMode = 'text', req,
}) {
  const conversation = await loadOwnedConversation({ user, scope: 'appointment', conversationId });
  const text = String(message || '').trim();
  const shown = text || syntheticText(selection, confirm);
  if (!shown) throw ApiError.badRequest('Send a message or choose an option');
  const lang = text
    ? detectLanguage(text, language)
    : ((language === 'en' || language === 'hi') ? language : (conversation.language || 'en'));
  conversation.language = lang;
  appendMessage(conversation, { role: 'user', text: shown });

  const now = new Date();
  const ctx = {
    user, conversation, lang, text, selection, confirm, location, now, req, draft: draftOf(conversation),
  };
  let result;
  try {
    result = await route(ctx);
  } catch (error) {
    clearPending(conversation);
    if (error instanceof ApiError) {
      result = respond({
        conversation,
        lang,
        intent: 'error',
        reply: error.message,
        results: { error: error.message },
        suggestions: SUGGESTIONS[lang],
      });
    } else {
      throw error;
    }
  }

  appendMessage(conversation, {
    role: 'assistant',
    text: result.reply,
    intent: result.intent,
    data: clean({ cards: result.cards, actions: result.actions, suggestions: result.suggestions }),
  });
  recordUsage(conversation, {});
  await saveConversation(conversation);

  await audit(req, 'ai.appointment_assistant', 'AiConversation', conversation._id, {
    metadata: {
      intent: result.intent,
      inputMode: inputMode === 'voice' ? 'voice' : 'text',
      language: lang,
      pending: result.pending?.type || null,
    },
  });

  return {
    ...result,
    conversationId: String(conversation._id),
    pending: pendingPublic(conversation, new Date()),
  };
}

module.exports = {
  handle,
  SUGGESTIONS,
  _internal: {
    extractPrefs, extractExactTime, extractTimeWindow, fetchSlots, handleDoctorSearchOrBook,
  },
};

