const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const { buildWorld, addAppointment } = require('./aiHelpers');
const AuditLog = require('../src/models/AuditLog');
const AiConversation = require('../src/models/AiConversation');

let w;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); w = await buildWorld(); });

const chat = (who, body) => h.as(w.tokens[who]).post('/ai/chat').send(body);

test('config exposes safe AI settings and never the API key', async () => {
  const res = await h.as(w.tokens.asha).get('/ai/config');
  expect(res.status).toBe(200);
  expect(res.body.data.provider).toBe('rules');
  expect(res.body.data.llmEnabled).toBe(false);
  expect(res.body.data.voice.provider).toBe('browser');
  expect(res.body.data.voice.languages.map((l) => l.code)).toEqual(['en', 'hi']);
  expect(res.body.data.features).toEqual({
    chat: true, appointmentAssistant: true, voice: true, analytics: true,
  });
  expect(JSON.stringify(res.body)).not.toMatch(/apiKey|baseUrl|sk-/);
  // Every AI endpoint requires authentication.
  expect((await h.request(h.app).get('/api/ai/config')).status).toBe(401);
  expect((await h.request(h.app).post('/api/ai/chat').send({ message: 'hi' })).status).toBe(401);
});

test('chat explains medical terms in English and Hindi with a disclaimer', async () => {
  const en = await chat('asha', { message: 'Explain HbA1c' });
  expect(en.status).toBe(200);
  expect(en.body.data.intent).toBe('medical_term');
  expect(en.body.data.language).toBe('en');
  expect(en.body.data.cards[0]).toMatchObject({ type: 'term', key: 'hba1c' });
  expect(en.body.data.reply).toContain('HbA1c');
  expect(en.body.data.disclaimer).toContain('not a medical diagnosis');
  expect(en.body.data.provider).toBe('rules');
  expect(en.body.data.llmUsed).toBe(false);
  expect(en.body.data.conversationId).toMatch(/^[a-f0-9]{24}$/);

  const hi = await chat('asha', { message: 'HbA1c क्या है?' });
  expect(hi.status).toBe(200);
  expect(hi.body.data.language).toBe('hi');
  expect(hi.body.data.intent).toBe('medical_term');
  expect(hi.body.data.cards[0].key).toBe('hba1c');
  expect(hi.body.data.reply).toMatch(/[\u0900-\u097F]/);
  expect(hi.body.data.disclaimer).toMatch(/[\u0900-\u097F]/);
});

test('emergency symptoms are redirected to emergency services in English and Hindi', async () => {
  const en = await chat('asha', { message: 'I have severe chest pain and cannot breathe' });
  expect(en.status).toBe(200);
  expect(en.body.data.intent).toBe('emergency');
  expect(en.body.data.reply).toContain('112');
  expect(en.body.data.reply).toContain('108');
  expect(en.body.data.cards).toEqual([]);
  expect(en.body.data.actions.some((a) => a.to === '/nearby')).toBe(true);

  const hi = await chat('asha', { message: 'सीने में तेज़ दर्द है और सांस लेने में तकलीफ' });
  expect(hi.status).toBe(200);
  expect(hi.body.data.language).toBe('hi');
  expect(hi.body.data.intent).toBe('emergency');
  expect(hi.body.data.reply).toContain('112');
  expect(hi.body.data.reply).toMatch(/[\u0900-\u097F]/);
});

test('diagnosis and prescription requests are refused', async () => {
  const diagnosis = await chat('asha', { message: 'What disease do I have? Diagnose me' });
  expect(diagnosis.status).toBe(200);
  expect(diagnosis.body.data.intent).toBe('diagnosis_or_prescription_refusal');
  expect(diagnosis.body.data.reply.toLowerCase()).toContain('cannot diagnose');
  expect(diagnosis.body.data.cards).toEqual([]);

  const prescription = await chat('asha', { message: 'Prescribe medicine for fever' });
  expect(prescription.status).toBe(200);
  expect(prescription.body.data.intent).toBe('diagnosis_or_prescription_refusal');
  expect(prescription.body.data.reply.toLowerCase()).toContain('prescribe');
});

test('doctor search returns only real listed doctors from approved organizations', async () => {
  const res = await chat('asha', { message: 'Find a dermatologist in Pune' });
  expect(res.status).toBe(200);
  expect(res.body.data.intent).toBe('doctor_search');
  expect(res.body.data.cards).toHaveLength(1);
  expect(res.body.data.cards[0]).toMatchObject({
    type: 'doctor',
    name: 'Dr. Meera Sharma',
    specialization: 'Dermatology',
    consultationFee: 700,
  });
  expect(res.body.data.cards[0].org.name).toBe('Sunrise Hospital');
  expect(res.body.data.cards[0].url).toContain('/doctors/');
  // Mumbai doctor and pending-organization doctor are not included for Pune.
  expect(JSON.stringify(res.body.data.cards)).not.toContain('Nisha Patel');
  expect(JSON.stringify(res.body.data.cards)).not.toContain('Pending');

  const all = await chat('asha', { message: 'Find a dermatologist' });
  expect(all.body.data.cards.map((c) => c.name).sort()).toEqual(['Dr. Meera Sharma', 'Dr. Nisha Patel']);

  const none = await chat('asha', { message: 'Find a dermatologist in Chennai' });
  expect(none.status).toBe(200);
  expect(none.body.data.intent).toBe('doctor_search');
  expect(none.body.data.cards).toEqual([]);
  expect(none.body.data.reply).toContain('could not find');
});

test('nearby hospital search lists approved organizations near the given location only', async () => {
  const pune = await chat('asha', {
    message: 'Show hospitals near me',
    location: { lat: 18.5204, lng: 73.8567 },
  });
  expect(pune.status).toBe(200);
  expect(pune.body.data.intent).toBe('nearby_search');
  const names = pune.body.data.cards.map((c) => c.name);
  expect(names).toContain('Sunrise Hospital');
  expect(names).not.toContain('Lifeline Clinic');
  expect(names).not.toContain('Pending Care Centre');
  expect(pune.body.data.cards[0].type).toBe('organization');
  expect(pune.body.data.cards[0].address).toBeTruthy();

  const mumbai = await chat('asha', { message: 'Show clinics in Mumbai' });
  expect(mumbai.status).toBe(200);
  expect(mumbai.body.data.cards.map((c) => c.name)).toEqual(['Lifeline Clinic']);
});

test('my upcoming appointments card lists only the requesting patient\'s appointments', async () => {
  const mine = await addAppointment({
    patient: w.asha.user,
    doctor: w.meera.doctor,
    clinic: w.clinicA,
    date: h.dateIn(2),
    time: '10:00',
    status: 'booked',
  });
  await addAppointment({
    patient: w.sneha.user,
    doctor: w.nisha.doctor,
    clinic: w.clinicB,
    date: h.dateIn(2),
    time: '10:00',
    status: 'booked',
  });

  const res = await chat('asha', { message: 'Show my upcoming appointments' });
  expect(res.status).toBe(200);
  expect(res.body.data.intent).toBe('my_appointments');
  expect(res.body.data.cards).toHaveLength(1);
  expect(res.body.data.cards[0]).toMatchObject({
    type: 'appointment',
    id: String(mine._id),
    status: 'booked',
  });
  expect(res.body.data.cards[0].doctor.name).toBe('Dr. Meera Sharma');
  expect(JSON.stringify(res.body.data)).not.toContain('Nisha Patel');

  const ravi = await chat('ravi', { message: 'Show my upcoming appointments' });
  expect(ravi.body.data.results.upcoming).toEqual([]);
  expect(ravi.body.data.cards).toEqual([]);
});

test('wellness, help and navigation prompts give deterministic guidance', async () => {
  const wellness = await chat('asha', { message: 'Tips for better sleep' });
  expect(wellness.body.data.intent).toBe('wellness');
  expect(wellness.body.data.results.topic).toBe('sleep');

  const nav = await chat('asha', { message: 'How do I book an appointment?' });
  expect(nav.body.data.intent).toBe('navigation');
  expect(nav.body.data.results.to).toBe('/book');
  expect(nav.body.data.actions[0].to).toBe('/book');

  const help = await chat('asha', { message: 'What can you do?' });
  expect(help.body.data.intent).toBe('help');
  expect(help.body.data.reply).toContain('SmartClinic AI');
});

test('open-ended questions use the safe deterministic fallback when no LLM key is configured', async () => {
  const res = await chat('asha', { message: 'Is it okay to travel by plane with a mild cold?' });
  expect(res.status).toBe(200);
  expect(res.body.data.intent).toBe('general_health');
  expect(res.body.data.provider).toBe('rules');
  expect(res.body.data.llmUsed).toBe(false);
  expect(res.body.data.reply.toLowerCase()).toContain('doctor');
  expect(res.body.data.disclaimer).toBeTruthy();
});

test('voice mode flows through the same chat service and adds voice metadata', async () => {
  const res = await chat('asha', {
    message: 'Explain HbA1c',
    inputMode: 'voice',
    language: 'hi',
    transcriptConfirmed: true,
  });
  expect(res.status).toBe(200);
  expect(res.body.data.intent).toBe('medical_term');
  expect(res.body.data.language).toBe('hi');
  expect(res.body.data.voice).toMatchObject({
    enabled: true,
    locale: 'hi-IN',
    recognition: 'browser',
    synthesis: 'browser',
    textFallback: true,
  });
  expect(res.body.data.transcript).toEqual({ confirmed: true });
  // Typed chat responses do not attach the voice block.
  const typed = await chat('asha', { message: 'Explain HbA1c' });
  expect(typed.body.data.voice).toBeUndefined();

  // Invalid input is rejected by validation.
  expect((await chat('asha', { message: '   ' })).status).toBe(400);
  expect((await chat('asha', { message: 'hi', unexpected: true })).status).toBe(400);
  expect((await chat('asha', { message: 'hi', inputMode: 'telepathy' })).status).toBe(400);
});

test('only patients can use the chat assistant', async () => {
  for (const who of ['admin', 'orgAdminA', 'receptionA', 'doctorA']) {
    const res = await chat(who, { message: 'Explain HbA1c' });
    expect(res.status).toBe(403);
  }
});

test('conversation history is bounded, owner-only and deletable', async () => {
  const first = await chat('asha', { message: 'Explain HbA1c' });
  const id = first.body.data.conversationId;
  const second = await chat('asha', { message: 'Tips for better sleep', conversationId: id });
  expect(second.body.data.conversationId).toBe(id);

  const list = await h.as(w.tokens.asha).get('/ai/conversations?scope=chat');
  expect(list.status).toBe(200);
  expect(list.body.data.items).toHaveLength(1);
  expect(list.body.data.items[0]).toMatchObject({ id, scope: 'chat', messageCount: 4 });
  expect(list.body.meta.total).toBe(1);

  const detail = await h.as(w.tokens.asha).get(`/ai/conversations/${id}`);
  expect(detail.status).toBe(200);
  expect(detail.body.data.messages).toHaveLength(4);
  expect(detail.body.data.messages[0]).toMatchObject({ role: 'user', text: 'Explain HbA1c' });
  expect(detail.body.data.messages[1].data.cards[0].type).toBe('term');

  // Another patient cannot see, continue or delete it.
  expect((await h.as(w.tokens.ravi).get(`/ai/conversations/${id}`)).status).toBe(404);
  expect((await h.as(w.tokens.ravi).delete(`/ai/conversations/${id}`)).status).toBe(404);
  expect((await h.as(w.tokens.ravi).post('/ai/chat').send({ message: 'Hello', conversationId: id })).status).toBe(404);
  expect((await h.as(w.tokens.ravi).get('/ai/conversations')).body.data.items).toEqual([]);
  expect((await h.as(w.tokens.ravi).get('/ai/conversations?scope=appointment')).body.data.items).toEqual([]);

  // Bad ids are validated, unknown ids are 404.
  expect((await h.as(w.tokens.asha).get('/ai/conversations/not-an-id')).status).toBe(400);
  expect((await h.as(w.tokens.asha).get('/ai/conversations/aaaaaaaaaaaaaaaaaaaaaaaa')).status).toBe(404);

  const removed = await h.as(w.tokens.asha).delete(`/ai/conversations/${id}`);
  expect(removed.status).toBe(200);
  expect(removed.body.data).toEqual({ id, deleted: true });
  expect((await h.as(w.tokens.asha).get(`/ai/conversations/${id}`)).status).toBe(404);

  // AI actions are audited without raw message content.
  const auditRows = await AuditLog.find({ action: { $in: ['ai.chat', 'ai.conversation_deleted'] } }).lean();
  expect(auditRows.some((row) => row.action === 'ai.chat')).toBe(true);
  expect(auditRows.some((row) => row.action === 'ai.conversation_deleted')).toBe(true);
  expect(JSON.stringify(auditRows)).not.toContain('HbA1c');
  expect(await AiConversation.countDocuments({ user: w.asha.user._id })).toBe(0);
});

test('conversation history is capped to the configured window', async () => {
  const { aiConfig } = require('../src/ai/config/aiConfig');
  const service = require('../src/ai/services/conversationService');
  let conversation = new AiConversation({ user: w.asha.user._id, scope: 'chat' });
  for (let i = 0; i < aiConfig.historyMessages + 15; i += 1) {
    service.appendMessage(conversation, { role: 'user', text: `message ${i}` });
  }
  expect(conversation.messages).toHaveLength(aiConfig.historyMessages);
  expect(conversation.messages[conversation.messages.length - 1].text).toBe(`message ${aiConfig.historyMessages + 14}`);
});
