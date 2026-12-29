const { audit } = require('../../services/auditService');
const { aiConfig } = require('../config/aiConfig');
const {
  detectLanguage, isEmergency, asksForDiagnosisOrPrescription,
  MEDICAL_TERMS, WELLNESS_TOPICS, NAV_TARGETS,
} = require('../config/lexicon');
const {
  loadOwnedConversation, appendMessage, recordUsage, saveConversation,
} = require('./conversationService');
const { completeOrNull } = require('./providerService');
const tools = require('../tools/healthcareTools');
const { hasActiveConsent } = require('../../services/privacyService');

const DISCLAIMER = {
  en: 'This is general health information from SmartClinic AI, not a medical diagnosis or prescription. Please consult a doctor for personal medical advice.',
  hi: 'यह SmartClinic AI द्वारा सामान्य स्वास्थ्य जानकारी है, यह कोई चिकित्सकीय निदान या पर्ची नहीं है। व्यक्तिगत सलाह के लिए डॉक्टर से परामर्श लें।',
};

const SUGGESTIONS = {
  en: [
    'Find a dermatologist near me',
    'Explain HbA1c',
    'Show my upcoming appointments',
    'Tips for better sleep',
    'How do I book an appointment?',
  ],
  hi: [
    'मेरे पास डर्मेटोलॉजिस्ट खोजें',
    'HbA1c क्या है?',
    'मेरे अपॉइंटमेंट दिखाएँ',
    'अच्छी नींद के लिए सुझाव',
    'अपॉइंटमेंट कैसे बुक करें?',
  ],
};

const t = (lang, en, hi) => (lang === 'hi' ? hi : en);

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Longest aliases first so "blood pressure" wins over "bp" and "complete blood count" over "cbc".
const TERM_ALIASES = MEDICAL_TERMS
  .flatMap((term) => term.aliases.map((alias) => ({ term, alias: alias.toLowerCase() })))
  .sort((a, b) => b.alias.length - a.alias.length);

function aliasMatches(raw, alias) {
  if (/^[\x00-\x7f]+$/.test(alias)) {
    return new RegExp(`(^|[^a-z0-9])${escapeRegex(alias)}([^a-z0-9]|$)`, 'i').test(raw);
  }
  return raw.includes(alias);
}

function findTerm(text) {
  const raw = String(text || '').toLowerCase();
  return TERM_ALIASES.find(({ alias }) => aliasMatches(raw, alias))?.term || null;
}

const TERM_QUESTION = /\b(what\s+is|what's|whats|explain|define|meaning|mean|kya\s+hai|kya\s+hota|matlab|क्या\s+है|मतलब|समझाइए|समझाओ)\b|क्या\s*है|मतलब/i;
const FIND_DOCTOR = /\b(find|search|show|need|see|book|looking\s+for|suggest|any|chahiye|dikhao|dhundo|ढूंढ|खोज|दिखाओ|चाहिए)\b[\s\S]*\b(doctor|doctors|specialist|physician|surgeon|dentist|डॉक्टर|विशेषज्ञ)\b|\b(doctor|doctors|specialist|physician|dentist|डॉक्टर)\b[\s\S]*\b(near|nearby|around|available|for|chahiye|चाहिए|के\s*पास|पास)\b|\b(find|search|show|suggest)\b[\s\S]*\b(dermatologist|cardiologist|pediatrician|paediatrician|neurologist|orthopedic|orthopaedic|gynecologist|gynaecologist|ent|ophthalmologist|psychiatrist|gastroenterologist|endocrinologist|nephrologist|pulmonologist|urologist|oncologist|dentist)\b/i;
const NEARBY = /\b(near\s*me|nearby|near\s+by|closest|nearest|around\s+me|paas|aas[-\s]?paas|पास|आसपास)\b/i;
const ORG_NOUN = /\b(hospital|hospitals|clinic|clinics|diagnostic|centre|center|aspatal|अस्पताल|क्लिनिक|सेंटर)\b/i;
const MY_APPOINTMENTS = /\b(my|upcoming|booked|next|show|view|check|list)\b[\s\S]*\bappointments?\b|\bappointments?\b[\s\S]*\b(dikhao|dikhaiye|batao|list|history|दिखाओ|दिखाइए|बताओ)\b|मेरे\s*अपॉइंटमेंट|अपॉइंटमेंट\s*(दिखाओ|दिखाइए|बताओ)/i;
const HELP = /\b(help|what can you do|who are you|how can you help|madad|kya kar sakte)\b|मदद|क्या\s*कर\s*सकते|तुम\s*कौन/i;

/* ------------------------------- reply builders ------------------------------ */

function emergencyReply(lang) {
  return {
    intent: 'emergency',
    reply: t(lang,
      'This may be a medical emergency. Please call 112 (all emergencies) or 108 (ambulance) right now, or go to the nearest hospital emergency department immediately. Do not wait for an online reply or drive yourself if you feel very unwell. SmartClinic AI cannot handle emergencies.',
      'यह एक मेडिकल इमरजेंसी हो सकती है। कृपया तुरंत 112 (सभी आपातकाल) या 108 (एम्बुलेंस) पर कॉल करें या नजदीकी अस्पताल के इमरजेंसी विभाग में जाएँ। ऑनलाइन जवाब का इंतज़ार न करें और तबीयत बहुत खराब हो तो खुद गाड़ी न चलाएँ। SmartClinic AI आपात स्थिति नहीं संभाल सकता।'),
    cards: [],
    actions: [{ type: 'link', label: t(lang, 'Find care nearby', 'आस-पास देखभाल खोजें'), to: '/nearby' }],
    suggestions: lang === 'hi'
      ? ['आस-पास अस्पताल खोजें', 'डॉक्टर खोजें']
      : ['Find a hospital near me', 'Find a doctor near me'],
  };
}

function refusalReply(lang) {
  return {
    intent: 'diagnosis_or_prescription_refusal',
    reply: t(lang,
      'I cannot diagnose a condition, tell you what illness you have, or prescribe or choose medicines for you — that needs a qualified doctor who can examine you. I can explain medical terms, share general wellness information, help you find a doctor and book an appointment.',
      'मैं कोई बीमारी जाँच (निदान) नहीं कर सकता, यह नहीं बता सकता कि आपको कौन-सी बीमारी है, और न ही दवा लिख या सुझा सकता हूँ — इसके लिए योग्य डॉक्टर द्वारा जाँच जरूरी है। मैं चिकित्सा शब्द समझा सकता हूँ, सामान्य सेहत की जानकारी दे सकता हूँ, डॉक्टर खोजने और अपॉइंटमेंट बुक करने में मदद कर सकता हूँ।'),
    cards: [],
    actions: [{ type: 'link', label: t(lang, 'Book an appointment', 'अपॉइंटमेंट बुक करें'), to: '/book' }],
    suggestions: lang === 'hi'
      ? ['डॉक्टर कैसे खोजें?', 'HbA1c क्या है?', 'सामान्य चिकित्सक खोजें']
      : ['Find a general physician', 'Explain HbA1c', 'How do I book an appointment?'],
  };
}

function helpReply(lang) {
  return {
    intent: 'help',
    reply: t(lang,
      'I am the SmartClinic AI Healthcare Assistant. I can:\n• Explain medical terms and lab tests in simple English or Hindi\n• Share general wellness tips\n• Find doctors by specialization, city or near you\n• Find nearby hospitals, clinics and diagnostic centres\n• Show your upcoming appointments\n• Help you book, reschedule or cancel appointments (you can also use the Appointment Assistant for step-by-step booking)\n\nI never diagnose conditions, prescribe medicines or invent doctors, fees or slots. For emergencies call 112 or 108.',
      'मैं SmartClinic AI हेल्थकेयर असिस्टेंट हूँ। मैं ये काम कर सकता हूँ:\n• चिकित्सा शब्द और लैब जाँचें आसान हिंदी या अंग्रेज़ी में समझाना\n• सामान्य सेहत के सुझाव देना\n• विशेषज्ञता, शहर या आपके पास के डॉक्टर खोजना\n• आस-पास के अस्पताल, क्लिनिक और डायग्नोस्टिक सेंटर खोजना\n• आपके आने वाले अपॉइंटमेंट दिखाना\n• अपॉइंटमेंट बुक, रीशेड्यूल या कैंसिल करने में मदद करना (स्टेप-बाय-स्टेप बुकिंग के लिए अपॉइंटमेंट असिस्टेंट भी है)\n\nमैं बीमारी निदान, दवा या नकली डॉक्टर/फीस/स्लॉट नहीं बताता। आपात स्थिति में 112 या 108 पर कॉल करें।'),
    cards: [],
    actions: [
      { type: 'link', label: t(lang, 'Open Appointment Assistant', 'अपॉइंटमेंट असिस्टेंट खोलें'), to: '/ai/appointment' },
      { type: 'link', label: t(lang, 'Find doctors', 'डॉक्टर खोजें'), to: '/doctors' },
    ],
    suggestions: SUGGESTIONS[lang],
  };
}

function termReply(term, lang) {
  return {
    intent: 'medical_term',
    results: { term: term.key },
    reply: lang === 'hi'
      ? `${term.titleHi || term.title}\n\n${term.hi}\n\nयह सामान्य जानकारी है। अपनी रिपोर्ट के नतीजों का मतलब अपने डॉक्टर से समझें।`
      : `${term.title}\n\n${term.en}\n\nThis is general information. Ask your doctor what your own report values mean for you.`,
    cards: [{ type: 'term', key: term.key, title: lang === 'hi' ? (term.titleHi || term.title) : term.title, body: lang === 'hi' ? term.hi : term.en }],
    actions: [{ type: 'link', label: t(lang, 'Find a doctor', 'डॉक्टर खोजें'), to: '/doctors' }],
    suggestions: lang === 'hi'
      ? ['मेरे पास डॉक्टर खोजें', 'मेरे अपॉइंटमेंट दिखाएँ', 'सामान्य चिकित्सक खोजें']
      : ['Find a doctor near me', 'Show my upcoming appointments', 'Tips for better sleep'],
  };
}

function wellnessReply(topic, lang) {
  return {
    intent: 'wellness',
    results: { topic: topic.key },
    reply: lang === 'hi' ? topic.hi : topic.en,
    cards: [],
    actions: [{ type: 'link', label: t(lang, 'Book a doctor', 'डॉक्टर बुक करें'), to: '/book' }],
    suggestions: SUGGESTIONS[lang].slice(0, 3),
  };
}

async function doctorSearchReply({ text, lang, location }) {
  const { specialization, known } = await tools.matchSpecialization(text);
  const city = await tools.resolveRequestedCity(text);
  const lat = Number.isFinite(location?.lat) ? location.lat : undefined;
  const lng = Number.isFinite(location?.lng) ? location.lng : undefined;
  const { doctors, total } = await tools.searchDoctors({
    specialization: specialization || undefined,
    city,
    lat: city ? undefined : lat,
    lng: city ? undefined : lng,
    limit: 5,
  });

  const label = specialization || t(lang, 'doctor', 'डॉक्टर');
  const specCards = doctors.map((doctor) => ({ ...doctor, type: 'doctor' }));
  if (!doctors.length) {
    const realSpecs = (known || []).slice(0, 6);
    return {
      intent: 'doctor_search',
      results: {
        specialization: specialization || null, city: city || null, total: 0, specializations: known,
      },
      reply: t(lang,
        `I could not find any ${specialization || 'doctor'}${city ? ` in ${city}` : ''} in approved SmartClinic organizations right now. I only show real listed doctors, so I will not make one up.`
        + (realSpecs.length ? ` Available specializations include: ${realSpecs.join(', ')}.` : ''),
        `मुझे अभी ${city ? `${city} में ` : ''}${specialization || 'कोई डॉक्टर'} स्वीकृत SmartClinic संस्थानों में नहीं मिला। मैं केवल असली सूचीबद्ध डॉक्टर दिखाता हूँ।`
        + (realSpecs.length ? ` उपलब्ध विशेषज्ञताएँ: ${realSpecs.join(', ')}।` : '')),
      cards: [],
      actions: [{ type: 'link', label: t(lang, 'Open doctor directory', 'डॉक्टर सूची खोलें'), to: '/doctors' }],
      suggestions: realSpecs.slice(0, 3).map((spec) => t(lang, `Find a ${spec} doctor`, `${spec} डॉक्टर खोजें`)),
    };
  }

  const lines = doctors.map((doc) => {
    const fee = `₹${doc.consultationFee}`;
    const place = doc.org ? `${doc.org.name}${doc.org.city ? `, ${doc.org.city}` : ''}` : '';
    const next = doc.nextAvailable?.first
      ? t(lang, `next available ${doc.nextAvailable.first.label}`, `अगला उपलब्ध समय ${doc.nextAvailable.first.label}`)
      : '';
    return `• ${doc.name} — ${doc.specialization}${doc.experienceYears ? `, ${doc.experienceYears} yr exp` : ''} — ${fee} — ${place}${next ? ` (${next})` : ''}`;
  });
  const heading = t(lang, `I found ${total} real listed doctor${total === 1 ? '' : 's'}${specialization ? ` for ${specialization}` : ''}${city ? ` in ${city}` : ''}:`,
    `${city ? `${city} में ` : ''}${specialization ? `${specialization} के ` : ''}${total} असली सूचीबद्ध डॉक्टर मिले:`);
  return {
    intent: 'doctor_search',
    results: {
      specialization: specialization || null, city: city || null, total, specializations: known,
    },
    reply: `${heading}\n${lines.join('\n')}\n\n${t(lang, 'Open a profile to see real fees and book an open slot, or ask the Appointment Assistant to book.', 'असली फीस देखने और खुला स्लॉट बुक करने के लिए प्रोफ़ाइल खोलें, या अपॉइंटमेंट असिस्टेंट से बुक करें।')}`,
    cards: specCards,
    actions: [{ type: 'link', label: t(lang, 'Book with Appointment Assistant', 'अपॉइंटमेंट असिस्टेंट से बुक करें'), to: '/ai/appointment' }],
    suggestions: SUGGESTIONS[lang].slice(0, 3),
  };
}

async function nearbyReply({ text, lang, location }) {
  const city = await tools.resolveRequestedCity(text);
  const lat = Number.isFinite(location?.lat) ? location.lat : undefined;
  const lng = Number.isFinite(location?.lng) ? location.lng : undefined;
  const type = /\bhospital|aspatal|अस्पताल/i.test(text) ? 'hospital'
    : (/\bdiagnostic|lab\b|जाँच/i.test(text) ? 'diagnostic_center' : undefined);
  const useGeo = !city && Number.isFinite(lat) && Number.isFinite(lng);
  const { organizations, total } = await tools.searchOrganizations({
    city, lat: useGeo ? lat : undefined, lng: useGeo ? lng : undefined,
    radiusKm: 25, type, limit: 5,
  });

  if (!organizations.length) {
    return {
      intent: 'nearby_search',
      results: { city: city || null, total: 0 },
      reply: t(lang,
        `I could not find any approved${type ? ` ${type.replace('_', ' ')}` : ' hospital or clinic'}${city ? ` in ${city}` : ' matching that search'} right now. You can browse all listed organizations in the care finder.`,
        `इस खोज से मेल खाता कोई स्वीकृत${type ? ' अस्पताल/क्लिनिक' : ' अस्पताल या क्लिनिक'}${city ? ` ${city} में` : ''} अभी नहीं मिला। आप केयर फाइंडर में सभी सूचीबद्ध संस्थान देख सकते हैं।`),
      cards: [],
      actions: [{ type: 'link', label: t(lang, 'Open care finder', 'केयर फाइंडर खोलें'), to: '/nearby' }],
      suggestions: ['Find a hospital near me', 'Find a dermatologist'],
    };
  }
  const lines = organizations.map((org) => {
    const kind = String(org.type || 'clinic').replace('_', ' ');
    const dist = Number.isFinite(org.distanceKm) ? ` — ${org.distanceKm} km away` : '';
    const fee = Number.isFinite(org.minConsultationFee) ? ` — ${t(lang, 'fees from', 'फीस शुरू')} ₹${org.minConsultationFee}` : '';
    return `• ${org.name} (${kind}) — ${org.address}${org.city ? `, ${org.city}` : ''}${dist}${fee}${org.emergencyPhone ? ` — ${t(lang, 'emergency', 'इमरजेंसी')}: ${org.emergencyPhone}` : ''}`;
  });
  const heading = t(lang,
    `I found ${total} approved organization${total === 1 ? '' : 's'}${city ? ` in ${city}` : useGeo ? ' within 25 km of your location' : ''}${type ? ` (${type.replace('_', ' ')})` : ''}:`,
    `${city ? `${city} में ` : useGeo ? 'आपके स्थान से 25 किमी के भीतर ' : ''}${total} स्वीकृत संस्थान मिले:`);
  return {
    intent: 'nearby_search',
    results: { city: city || null, total, organizations: organizations.map((org) => ({ id: org.id, name: org.name })) },
    reply: `${heading}\n${lines.join('\n')}\n\n${t(lang, 'Open the care finder to see them on the map, or ask me to find a doctor.', 'नक्शे पर देखने के लिए केयर फाइंडर खोलें, या मुझसे डॉक्टर खोजने को कहें।')}`,
    cards: organizations.map((org) => ({ ...org, type: 'organization' })),
    actions: [{ type: 'link', label: t(lang, 'Open care finder', 'केयर फाइंडर खोलें'), to: '/nearby' }],
    suggestions: ['Find a doctor near me', 'How do I book an appointment?'],
  };
}

async function appointmentsReply({ user, lang }) {
  const upcoming = await tools.patientUpcomingAppointments(user._id, { limit: 5 });
  if (!upcoming.length) {
    return {
      intent: 'my_appointments',
      results: { upcoming: [] },
      reply: t(lang,
        'You have no upcoming appointments right now. Would you like to book one?',
        'अभी आपका कोई आने वाला अपॉइंटमेंट नहीं है। क्या आप नया बुक करना चाहेंगे?'),
      cards: [],
      actions: [{ type: 'link', label: t(lang, 'Book an appointment', 'अपॉइंटमेंट बुक करें'), to: '/book' }],
      suggestions: ['Book a doctor tomorrow morning', 'Find a physician near me'],
    };
  }
  const lines = upcoming.map((a) => `• ${a.doctor.name} (${a.doctor.specialization}) — ${a.date} at ${a.timeLabel} — ${a.org?.name || 'Clinic'} — ${a.status.replace('_', ' ')}`);
  return {
    intent: 'my_appointments',
    results: { upcoming: upcoming.map((a) => ({ id: a.id, date: a.date, status: a.status })) },
    reply: t(lang,
      `Here ${upcoming.length === 1 ? 'is' : 'are'} your next ${upcoming.length} appointment${upcoming.length === 1 ? '' : 's'}:\n${lines.join('\n')}\n\nYou can manage them in My Appointments.`,
      `आपके अगले ${upcoming.length} अपॉइंटमेंट:\n${lines.join('\n')}\n\nआप इन्हें 'मेरे अपॉइंटमेंट' में प्रबंधित कर सकते हैं।`),
    cards: upcoming.map((a) => ({ ...a, type: 'appointment' })),
    actions: [{ type: 'link', label: t(lang, 'Open My Appointments', 'मेरे अपॉइंटमेंट खोलें'), to: '/appointments' }],
    suggestions: ['Cancel my appointment', 'Reschedule my appointment', 'Book a doctor'],
  };
}

function navigationReply(target, lang) {
  const label = lang === 'hi' ? target.labelHi : target.labelEn;
  const descriptions = {
    book: ['Choose an organization, doctor, date and an open slot. You need to be logged in as a patient.', 'संस्थान, डॉक्टर, तारीख और खुला स्लॉट चुनें। इसके लिए मरीज़ के रूप में लॉगिन होना जरूरी है।'],
    doctors: ['Browse real doctors, filter by specialization, city or fee, and open a profile to book.', 'असली डॉक्टर देखें, विशेषज्ञता, शहर या फीस से छाँटें और बुक करने के लिए प्रोफ़ाइल खोलें।'],
    nearby: ['Search approved hospitals, clinics and diagnostic centres near you or by city, with live open slots.', 'स्वीकृत अस्पताल, क्लिनिक और डायग्नोस्टिक सेंटर अपने पास या शहर से खोजें, खुले स्लॉट के साथ।'],
    appointments: ['See upcoming and past appointments, cancel or reschedule eligible ones, and join the waitlist for full days.', 'आने वाले और पुराने अपॉइंटमेंट देखें, योग्य अपॉइंटमेंट कैंसिल या रीशेड्यूल करें, और भरे दिनों की वेटलिस्ट में जुड़ें।'],
    records: ['Open prescriptions, lab reports, uploaded records and visit history shared by your doctors.', 'डॉक्टरों द्वारा साझा पर्चे, लैब रिपोर्ट, अपलोड किए दस्तावेज़ और विज़िट इतिहास देखें।'],
    billing: ['View invoices, pay online or in cash at the desk, and check payment history.', 'इनवॉइस देखें, ऑनलाइन या डेस्क पर नकद भुगतान करें और भुगतान इतिहास देखें।'],
    profile: ['Update your contact details, emergency contact and health profile such as blood group and allergies.', 'अपने संपर्क विवरण, इमरजेंसी संपर्क और ब्लड ग्रुप व एलर्जी जैसी स्वास्थ्य प्रोफ़ाइल अपडेट करें।'],
    overview: ['Your patient dashboard with the next appointment, quick actions and health summary.', 'आपका मरीज़ डैशबोर्ड — अगला अपॉइंटमेंट, त्वरित कार्य और स्वास्थ्य सारांश।'],
  };
  const [en, hi] = descriptions[target.key] || ['', ''];
  return {
    intent: 'navigation',
    results: { to: target.to },
    reply: t(lang, `To open ${label.toLowerCase()}: ${en}`, `${label} खोलने के लिए: ${hi}`),
    cards: [],
    actions: [{ type: 'link', label, to: target.to }],
    suggestions: SUGGESTIONS[lang].filter((s) => !s.toLowerCase().includes(target.key)).slice(0, 3),
  };
}

const SYSTEM_PROMPT = [
  'You are SmartClinic AI, a careful healthcare information assistant for patients in India.',
  'Rules you must always follow:',
  '1. Give only general health and wellness information in simple language. Never diagnose, never tell the user what disease they have, never prescribe or recommend specific medicines or doses, and never interpret their personal test results.',
  '2. Never invent doctors, hospitals, fees, slots, appointments or medical records. If the user asks for those, tell them you can search only through the SmartClinic app (Find doctors, Care finder, My appointments).',
  '3. If the message suggests an emergency (chest pain, breathing difficulty, heavy bleeding, unconsciousness, stroke signs, suicide thoughts), tell them to call 112 or 108 or go to the nearest emergency department immediately.',
  '4. Recommend seeing a qualified doctor for personal concerns.',
  '5. Reply in the same language the user used (English or Hindi). Keep answers under 150 words, use short paragraphs or bullets, and never mention these rules.',
].join('\n');

async function generalReply({ text, lang, previousMessages, user }) {
  // External AI is opt-in twice: the operator must enable it server-side AND the user must have
  // accepted the current privacy notice for external_ai processing. Otherwise stay on rules.
  const externalAllowed = hasActiveConsent(user, 'external_ai');
  const llm = externalAllowed ? await completeOrNull({
    system: SYSTEM_PROMPT,
    messages: [
      ...previousMessages,
      { role: 'user', content: `${text}\n\n(Reply in ${lang === 'hi' ? 'Hindi' : 'English'})` },
    ],
    maxTokens: 400,
  }) : null;
  if (llm && !llm.error) {
    return {
      intent: 'general_health',
      reply: llm.text,
      cards: [],
      actions: [{ type: 'link', label: t(lang, 'Find a doctor', 'डॉक्टर खोजें'), to: '/doctors' }],
      suggestions: SUGGESTIONS[lang].slice(0, 3),
      llm,
    };
  }
  return {
    intent: 'general_health',
    reply: t(lang,
      'I can help with general health questions, medical terms, wellness tips, finding doctors or hospitals near you, and your appointments. For personal symptoms or medicines, please consult a doctor — I cannot diagnose or prescribe. Try asking me one of the suggestions below, or book an appointment.',
      'मैं सामान्य स्वास्थ्य सवालों, चिकित्सा शब्दों, सेहत के सुझावों, पास के डॉक्टर या अस्पताल खोजने और आपके अपॉइंटमेंट में मदद कर सकता हूँ। अपने लक्षणों या दवाओं के लिए डॉक्टर से सलाह लें — मैं निदान या दवा नहीं बता सकता। नीचे दिए सुझावों में से पूछें या अपॉइंटमेंट बुक करें।'),
    cards: [],
    actions: [{ type: 'link', label: t(lang, 'Book an appointment', 'अपॉइंटमेंट बुक करें'), to: '/book' }],
    suggestions: SUGGESTIONS[lang],
  };
}

/* --------------------------------- routing --------------------------------- */

function matchedNavTarget(text) {
  // Most specific first: skip the generic "overview" target if anything else matches.
  const ordered = [...NAV_TARGETS].sort((a, b) => (a.key === 'overview' ? 1 : 0) - (b.key === 'overview' ? 1 : 0));
  return ordered.find((target) => target.pattern.test(text)) || null;
}

async function buildReply({
  user, message, lang, location, previousMessages,
}) {
  if (isEmergency(message)) return emergencyReply(lang);
  if (asksForDiagnosisOrPrescription(message)) return refusalReply(lang);
  if (HELP.test(message)) return helpReply(lang);

  const term = findTerm(message);
  const asksTerm = Boolean(term) && TERM_QUESTION.test(message);
  if (asksTerm) return termReply(term, lang);

  // Doctor discovery: explicit "find doctor" phrasing or a specialization / doctor-name search.
  const spec = await tools.matchSpecialization(message);
  const wantsDoctor = FIND_DOCTOR.test(message) || (Boolean(spec.specialization) && Boolean(term) === false);
  if (wantsDoctor) return doctorSearchReply({ text: message, lang, location });

  // Nearby organizations.
  if (ORG_NOUN.test(message) && (NEARBY.test(message) || /\b(in|at|near|around|se|mein)\b/i.test(message))) {
    return nearbyReply({ text: message, lang, location });
  }
  if (NEARBY.test(message) && !/\b(doctor|doctors|specialist|डॉक्टर)\b/i.test(message) && !MY_APPOINTMENTS.test(message)) {
    const nearby = await nearbyReply({ text: message, lang, location });
    if (nearby.cards.length) return nearby;
  }

  if (MY_APPOINTMENTS.test(message)) return appointmentsReply({ user, lang });

  // A bare medical term ("HbA1c", "what is ecg" handled above) still deserves an explanation.
  if (term) return termReply(term, lang);

  const wellness = WELLNESS_TOPICS.find((topic) => topic.pattern.test(message));
  if (wellness) return wellnessReply(wellness, lang);

  const nav = matchedNavTarget(message);
  if (nav) return navigationReply(nav, lang);

  return generalReply({ text: message, lang, previousMessages, user });
}

async function chat({
  user, message, language, conversationId, location, inputMode = 'text', req,
}) {
  const conversation = await loadOwnedConversation({ user, scope: 'chat', conversationId });
  const lang = detectLanguage(message, language);
  conversation.language = lang;
  appendMessage(conversation, { role: 'user', text: message });

  const previousMessages = conversation.messages
    .filter((item) => item.role === 'user' || item.role === 'assistant')
    .slice(-(aiConfig.contextMessages), -1)
    .map((item) => ({ role: item.role, content: String(item.text).slice(0, 600) }));

  const result = await buildReply({
    user, message, lang, location, previousMessages,
  });
  const { llm, ...clean } = result;

  appendMessage(conversation, {
    role: 'assistant',
    text: clean.reply,
    intent: clean.intent,
    data: {
      ...(clean.cards?.length && { cards: clean.cards }),
      ...(clean.actions?.length && { actions: clean.actions }),
      ...(clean.suggestions?.length && { suggestions: clean.suggestions }),
    },
  });
  recordUsage(conversation, { llm: llm || undefined });
  await saveConversation(conversation);

  await audit(req, 'ai.chat', 'AiConversation', conversation._id, {
    metadata: { intent: clean.intent, inputMode: inputMode === 'voice' ? 'voice' : 'text', language: lang },
  });

  return {
    conversationId: String(conversation._id),
    scope: 'chat',
    language: lang,
    ...clean,
    cards: clean.cards || [],
    actions: clean.actions || [],
    suggestions: clean.suggestions?.length ? clean.suggestions : SUGGESTIONS[lang],
    disclaimer: DISCLAIMER[lang],
    provider: llm && !llm.error ? llm.provider : 'rules',
    llmUsed: Boolean(llm && !llm.error),
  };
}

module.exports = {
  chat,
  DISCLAIMER,
  SUGGESTIONS,
  _internal: { findTerm, matchedNavTarget, buildReply },
};
