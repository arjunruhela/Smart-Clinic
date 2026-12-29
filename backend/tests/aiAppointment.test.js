const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const { buildWorld, addAppointment } = require('./aiHelpers');
const Appointment = require('../src/models/Appointment');
const AiConversation = require('../src/models/AiConversation');
const AuditLog = require('../src/models/AuditLog');

let w;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); w = await buildWorld(); });

const say = (who, body) => h.as(w.tokens[who]).post('/ai/appointment-assistant').send(body);
const day = (offset) => h.dateIn(offset);

async function startBookingFlow(who = 'asha', message = 'Book a dermatologist tomorrow afternoon') {
  const first = await say(who, { message });
  expect(first.status).toBe(200);
  expect(first.body.data.intent).toBe('doctor_choices');
  const doctorAction = first.body.data.actions.find((a) => a.type === 'select_doctor' && a.doctorId === String(w.meera.doctor._id));
  expect(doctorAction).toBeTruthy();
  const second = await say(who, {
    conversationId: first.body.data.conversationId,
    selection: { kind: 'doctor', doctorId: doctorAction.doctorId },
  });
  expect(second.status).toBe(200);
  expect(second.body.data.intent).toBe('book_slots');
  return { conversationId: first.body.data.conversationId, slots: second.body.data.results.slots, second };
}

test('conversational booking lists real doctors and slots, then books only after explicit confirmation', async () => {
  const first = await say('asha', { message: 'Book a dermatologist tomorrow afternoon' });
  expect(first.status).toBe(200);
  expect(first.body.data.scope).toBe('appointment');
  expect(first.body.data.language).toBe('en');
  expect(first.body.data.intent).toBe('doctor_choices');
  expect(first.body.data.cards.map((c) => c.name).sort()).toEqual(['Dr. Meera Sharma', 'Dr. Nisha Patel']);
  expect(first.body.data.cards.every((c) => c.type === 'doctor')).toBe(true);
  expect(first.body.data.results.total).toBe(2);
  expect(first.body.data.actions.filter((a) => a.type === 'select_doctor')).toHaveLength(2);
  // No appointment before the patient has chosen a doctor, a slot and confirmed.
  expect(await Appointment.countDocuments()).toBe(0);
  expect(first.body.data.pending).toBe(null);
  // The pending-organization doctor and unlisted names are never offered.
  expect(JSON.stringify(first.body.data)).not.toContain('Pending');

  const conversationId = first.body.data.conversationId;
  const noDoctor = await say('asha', { conversationId, selection: { kind: 'doctor', doctorId: String(w.vikram.doctor._id) } });
  // Vikram Desai is a real listed Orthopaedics doctor; selecting him offers his real slots.
  expect(noDoctor.body.data.intent).toBe('book_slots');
  expect(noDoctor.body.data.results.doctorName).toBe('Dr. Vikram Desai');

  const docs = await say('asha', { conversationId, selection: { kind: 'doctor', doctorId: String(w.meera.doctor._id) } });
  expect(docs.body.data.intent).toBe('book_slots');
  expect(docs.body.data.results.doctorName).toBe('Dr. Meera Sharma');
  expect(docs.body.data.results.fee).toBe(700);
  expect(docs.body.data.cards[0]).toMatchObject({ type: 'doctor', name: 'Dr. Meera Sharma', consultationFee: 700 });
  expect(docs.body.data.cards[0].org.name).toBe('Sunrise Hospital');
  const slots = docs.body.data.results.slots;
  expect(slots.length).toBeGreaterThan(0);
  for (const slot of slots) {
    expect(slot.doctorId).toBe(String(w.meera.doctor._id));
    const localDate = new Date(new Date(slot.startAt).getTime() + 330 * 60000).toISOString().slice(0, 10);
    const hour = Number(new Date(new Date(slot.startAt).getTime() + 330 * 60000).toISOString().slice(11, 13));
    expect(localDate).toBe(day(1));
    expect(hour).toBeGreaterThanOrEqual(12);
    expect(hour).toBeLessThan(17);
  }
  expect(docs.body.data.actions[0]).toMatchObject({ type: 'select_slot', doctorId: String(w.meera.doctor._id), startAt: slots[0].startAt });
  expect(docs.body.data.pending).toBe(null);
  expect(await Appointment.countDocuments()).toBe(0);

  // Choosing a slot asks for confirmation and does NOT book yet.
  const chosen = slots[0];
  const ask = await say('asha', {
    conversationId,
    selection: { kind: 'slot', doctorId: chosen.doctorId, startAt: chosen.startAt },
  });
  expect(ask.status).toBe(200);
  expect(ask.body.data.intent).toBe('book_confirm');
  expect(ask.body.data.pending.type).toBe('book');
  expect(ask.body.data.results.requiresConfirmation).toBe(true);
  expect(ask.body.data.reply).toContain('Dr. Meera Sharma');
  expect(ask.body.data.reply).toContain('₹700');
  expect(ask.body.data.actions.map((a) => a.type)).toEqual(['confirm', 'decline']);
  expect(await Appointment.countDocuments()).toBe(0);

  // Saying "yes" confirms and creates the appointment through the existing booking service.
  const done = await say('asha', { conversationId, message: 'yes' });
  expect(done.status).toBe(200);
  expect(done.body.data.intent).toBe('book_confirmed');
  expect(done.body.data.pending).toBe(null);
  expect(done.body.data.cards[0]).toMatchObject({
    type: 'appointment',
    status: 'booked',
    doctor: { name: 'Dr. Meera Sharma', id: String(w.meera.doctor._id) },
  });
  expect(done.body.data.results.appointment.status).toBe('booked');
  const rows = await Appointment.find({});
  expect(rows).toHaveLength(1);
  expect(String(rows[0]._id)).toBe(done.body.data.cards[0].id);
  expect(rows[0]).toMatchObject({
    patient: w.asha.user._id,
    doctor: w.meera.doctor._id,
    clinic: w.clinicA._id,
    status: 'booked',
    date: chosen.date,
  });
  expect(rows[0].startAt.toISOString()).toBe(chosen.startAt);

  // The conversation history stores both turns and the created card.
  const history = await h.as(w.tokens.asha).get(`/ai/conversations/${conversationId}`);
  expect(history.status).toBe(200);
  const last = history.body.data.messages[history.body.data.messages.length - 1];
  expect(last.intent).toBe('book_confirmed');
  expect(last.data.cards[0].id).toBe(String(rows[0]._id));
  expect(history.body.data.messages[0].text).toBe('Book a dermatologist tomorrow afternoon');
  expect(history.body.data.language).toBe('en');

  const audits = await AuditLog.find({ action: { $in: ['appointment.booked', 'ai.appointment_assistant'] } }).lean();
  expect(audits.some((a) => a.action === 'appointment.booked' && a.metadata?.source === 'ai_assistant')).toBe(true);
  expect(audits.some((a) => a.action === 'ai.appointment_assistant' && a.metadata?.stage === 'confirmed' && a.metadata?.operation === 'book')).toBe(true);
  // Raw chat content is not written into audit metadata.
  expect(JSON.stringify(audits)).not.toContain('tomorrow afternoon');

  // A confirm with nothing pending changes nothing.
  const again = await say('asha', { conversationId, selection: { kind: 'confirm' } });
  expect(again.body.data.intent).toBe('no_pending');
  expect(await Appointment.countDocuments()).toBe(1);
});

test('decline and cancel-by-text change nothing; confirm selection and confirm flag both work', async () => {
  // Mumbai matches only Dr. Nisha Patel, so the assistant goes straight to real slots.
  const start = await say('asha', { message: 'Book a dermatologist in Mumbai tomorrow morning' });
  expect(start.status).toBe(200);
  expect(start.body.data.intent).toBe('book_slots');
  expect(start.body.data.results.doctorName).toBe('Dr. Nisha Patel');
  expect(start.body.data.results.orgName).toBe('Lifeline Clinic');
  const conversationId = start.body.data.conversationId;
  const slot = start.body.data.results.slots[0];
  expect(slot).toBeTruthy();

  const ask = await say('asha', { conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(ask.body.data.intent).toBe('book_confirm');
  const declined = await say('asha', { conversationId, selection: { kind: 'decline' } });
  expect(declined.body.data.intent).toBe('declined');
  expect(declined.body.data.pending).toBe(null);
  expect(await Appointment.countDocuments()).toBe(0);

  // "no" also declines a fresh confirmation request.
  const ask2 = await say('asha', { conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(ask2.body.data.intent).toBe('book_confirm');
  const no = await say('asha', { conversationId, message: 'no' });
  expect(no.body.data.intent).toBe('declined');
  expect(await Appointment.countDocuments()).toBe(0);

  // Confirm through the explicit confirm selection.
  await say('asha', { conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  const done = await say('asha', { conversationId, selection: { kind: 'confirm' } });
  expect(done.body.data.intent).toBe('book_confirmed');
  expect(await Appointment.countDocuments()).toBe(1);
  expect(done.body.data.cards[0].doctor.name).toBe('Dr. Nisha Patel');

  // Confirm through the boolean flag on a different slot/doctor.
  const other = await say('ravi', { message: 'Book a cardiologist in Pune tomorrow' });
  expect(other.body.data.intent).toBe('book_slots');
  expect(other.body.data.results.doctorName).toBe('Dr. Arjun Rao');
  const otherSlot = other.body.data.results.slots[0];
  expect(otherSlot).toBeTruthy();
  const raviAsk = await say('ravi', {
    conversationId: other.body.data.conversationId,
    selection: { kind: 'slot', doctorId: otherSlot.doctorId, startAt: otherSlot.startAt },
  });
  expect(raviAsk.body.data.intent).toBe('book_confirm');
  const raviDone = await say('ravi', { conversationId: other.body.data.conversationId, confirm: true });
  expect(raviDone.body.data.intent).toBe('book_confirmed');
  const raviAppt = await Appointment.findOne({ patient: w.ravi.user._id });
  expect(raviAppt.doctor).toEqual(w.arjun.doctor._id);
  expect(raviAppt.startAt.toISOString()).toBe(otherSlot.startAt);

  // A different message supersedes a pending confirmation without booking.
  const third = await say('asha', { message: 'Book a physician in Pune tomorrow' });
  const thirdSlot = third.body.data.results.slots[0];
  expect(thirdSlot).toBeTruthy();
  await say('asha', {
    conversationId: third.body.data.conversationId,
    selection: { kind: 'slot', doctorId: thirdSlot.doctorId, startAt: thirdSlot.startAt },
  });
  const superseded = await say('asha', { conversationId: third.body.data.conversationId, message: 'Show my upcoming appointments' });
  expect(superseded.body.data.intent).toBe('upcoming_appointments');
  expect(superseded.body.data.cards).toHaveLength(1);
  expect(superseded.body.data.cards[0].doctor.name).toBe('Dr. Nisha Patel');
  expect(superseded.body.data.cards[0].type).toBe('appointment');
  expect(await Appointment.countDocuments()).toBe(2);
});

test('expired confirmations do nothing and a slot taken in the meantime is re-verified', async () => {
  const flow = await startBookingFlow('asha');
  const slot = flow.slots[0];

  const ask = await say('asha', { conversationId: flow.conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(ask.body.data.intent).toBe('book_confirm');
  // Simulate the 10 minute confirmation window passing.
  await AiConversation.updateOne({ _id: flow.conversationId }, { $set: { 'pendingAction.expiresAt': new Date(Date.now() - 1000) } });
  const late = await say('asha', { conversationId: flow.conversationId, message: 'yes' });
  expect(late.body.data.intent).toBe('no_pending');
  expect(late.body.data.pending).toBe(null);
  expect(await Appointment.countDocuments()).toBe(0);

  // Two patients request the same real slot before either confirms.
  const ashaAsk = await say('asha', { conversationId: flow.conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(ashaAsk.body.data.intent).toBe('book_confirm');
  const raviFlow = await startBookingFlow('ravi');
  expect(raviFlow.slots.some((s) => s.startAt === slot.startAt)).toBe(true);
  const raviAsk = await say('ravi', { conversationId: raviFlow.conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(raviAsk.body.data.intent).toBe('book_confirm');

  const ashaDone = await say('asha', { conversationId: flow.conversationId, message: 'confirm' });
  expect(ashaDone.body.data.intent).toBe('book_confirmed');
  expect(await Appointment.countDocuments()).toBe(1);

  const raviDone = await say('ravi', { conversationId: raviFlow.conversationId, message: 'yes' });
  expect(raviDone.body.data.intent).toBe('book_failed');
  expect(raviDone.body.data.pending).toBe(null);
  expect(raviDone.body.data.reply).toContain('No changes were made');
  expect(raviDone.body.data.reply).toContain('Dr. Meera Sharma');
  expect(await Appointment.countDocuments()).toBe(1);
  // The failure response offers the remaining genuinely open slots instead of the taken one.
  expect(raviDone.body.data.results.slots.length).toBeGreaterThan(0);
  expect(raviDone.body.data.results.slots.some((s) => s.startAt === slot.startAt)).toBe(false);

  // A forged time that is not a real open slot never creates a pending booking.
  const forged = new Date(new Date(slot.startAt).getTime() + 7 * 60000).toISOString();
  const bad = await say('ravi', {
    conversationId: raviFlow.conversationId,
    selection: { kind: 'slot', doctorId: slot.doctorId, startAt: forged },
  });
  expect(bad.body.data.pending).toBe(null);
  expect(bad.body.data.reply).toContain('no longer open');
  expect(await Appointment.countDocuments()).toBe(1);
});

test('upcoming, cancel and reschedule commands use the patient\'s own real appointments with confirmation', async () => {
  const a1 = await addAppointment({
    patient: w.asha.user, doctor: w.meera.doctor, clinic: w.clinicA, date: day(2), time: '10:00', status: 'booked',
  });
  const a2 = await addAppointment({
    patient: w.asha.user, doctor: w.meera.doctor, clinic: w.clinicA, date: day(3), time: '11:00', status: 'booked',
  });
  const snehaAppt = await addAppointment({
    patient: w.sneha.user, doctor: w.nisha.doctor, clinic: w.clinicB, date: day(2), time: '10:00', status: 'booked',
  });

  // Upcoming lists only this patient's appointments.
  const up = await say('asha', { message: 'Show my upcoming appointments' });
  expect(up.status).toBe(200);
  expect(up.body.data.intent).toBe('upcoming_appointments');
  expect(up.body.data.cards.map((c) => c.id).sort()).toEqual([String(a1._id), String(a2._id)].sort());
  expect(up.body.data.cards.every((c) => c.type === 'appointment')).toBe(true);
  expect(JSON.stringify(up.body.data)).not.toContain('Sneha');

  const raviUp = await say('ravi', { message: 'Show my upcoming appointments' });
  expect(raviUp.body.data.results.upcoming).toEqual([]);
  expect(raviUp.body.data.cards).toEqual([]);

  // Two upcoming appointments -> disambiguation, then confirmation, then cancel.
  const conv = up.body.data.conversationId;
  const choices = await say('asha', { conversationId: conv, message: 'Cancel my appointment' });
  expect(choices.body.data.intent).toBe('cancel_choices');
  expect(choices.body.data.cards).toHaveLength(2);
  expect(choices.body.data.actions.filter((a) => a.type === 'select_appointment' && a.action === 'cancel')).toHaveLength(2);

  // Trying to cancel someone else's appointment is refused and changes nothing.
  const foreign = await say('asha', {
    conversationId: conv,
    selection: { kind: 'appointment', appointmentId: String(snehaAppt._id), action: 'cancel' },
  });
  expect(foreign.body.data.intent).toBe('cancel_unavailable');
  expect((await Appointment.findById(snehaAppt._id)).status).toBe('booked');

  const pick = await say('asha', {
    conversationId: conv,
    selection: { kind: 'appointment', appointmentId: String(a1._id), action: 'cancel' },
  });
  expect(pick.body.data.intent).toBe('cancel_confirm');
  expect(pick.body.data.pending.type).toBe('cancel');
  expect(pick.body.data.reply).toContain('Dr. Meera Sharma');
  expect((await Appointment.findById(a1._id)).status).toBe('booked');

  const cancelled = await say('asha', { conversationId: conv, message: 'yes' });
  expect(cancelled.body.data.intent).toBe('cancel_confirmed');
  expect(cancelled.body.data.cards[0]).toMatchObject({ type: 'appointment', status: 'cancelled' });
  const a1After = await Appointment.findById(a1._id);
  expect(a1After.status).toBe('cancelled');
  expect(a1After.cancelReason).toContain('AI assistant');
  expect((await Appointment.findById(a2._id)).status).toBe('booked');
  expect((await Appointment.findById(snehaAppt._id)).status).toBe('booked');

  // Reschedule: asks for a new time, shows only the same doctor's real slots, confirms, then moves.
  const conv2 = (await say('asha', { message: 'Reschedule my appointment' }));
  expect(conv2.body.data.intent).toBe('reschedule_need_time');
  expect(conv2.body.data.cards[0].id).toBe(String(a2._id));
  const conv2Id = conv2.body.data.conversationId;
  const slots = await say('asha', { conversationId: conv2Id, message: 'tomorrow afternoon' });
  expect(slots.body.data.intent).toBe('reschedule_slots');
  expect(slots.body.data.results.doctorId).toBe(String(w.meera.doctor._id));
  const options = slots.body.data.results.slots;
  expect(options.length).toBeGreaterThan(0);
  expect(options.every((s) => s.startAt !== new Date(a1.startAt).toISOString())).toBe(true);

  // A slot of a different doctor cannot be used to reschedule this appointment.
  const nishaSlot = (await say('asha', { message: 'Book a dermatologist in Mumbai day after tomorrow morning' })).body.data.results.slots[0];
  expect(nishaSlot).toBeTruthy();
  const wrongDoctor = await say('asha', {
    conversationId: conv2Id,
    selection: { kind: 'slot', doctorId: nishaSlot.doctorId, startAt: nishaSlot.startAt },
  });
  expect(wrongDoctor.body.data.intent).toBe('slot_invalid');
  expect(wrongDoctor.body.data.pending).toBe(null);
  expect((await Appointment.findById(a2._id)).startAt.toISOString()).toBe(new Date(a2.startAt).toISOString());

  const target = options[0];
  const ask = await say('asha', { conversationId: conv2Id, selection: { kind: 'slot', doctorId: target.doctorId, startAt: target.startAt } });
  expect(ask.body.data.intent).toBe('reschedule_confirm');
  expect(ask.body.data.pending.type).toBe('reschedule');
  expect(ask.body.data.reply).toContain('Dr. Meera Sharma');
  expect((await Appointment.findById(a2._id)).startAt.toISOString()).toBe(new Date(a2.startAt).toISOString());

  const moved = await say('asha', { conversationId: conv2Id, selection: { kind: 'confirm' } });
  expect(moved.body.data.intent).toBe('reschedule_confirmed');
  expect(moved.body.data.pending).toBe(null);
  expect(moved.body.data.cards[0]).toMatchObject({ type: 'appointment', status: 'booked', date: target.date });
  const a2After = await Appointment.findById(a2._id);
  expect(a2After.startAt.toISOString()).toBe(target.startAt);
  expect(a2After.date).toBe(target.date);
  expect(a2After.status).toBe('booked');

  const audits = await AuditLog.find({ action: { $in: ['appointment.cancelled', 'appointment.rescheduled'] } }).lean();
  expect(audits.map((a) => a.action).sort()).toEqual(['appointment.cancelled', 'appointment.rescheduled']);

  // After the move only one upcoming appointment remains; cancelling it needs just a yes.
  const single = await say('asha', { message: 'Cancel my appointment' });
  expect(single.body.data.intent).toBe('cancel_confirm');
  expect(single.body.data.pending.type).toBe('cancel');
  const cancelDone = await say('asha', { conversationId: single.body.data.conversationId, message: 'yes' });
  expect(cancelDone.body.data.intent).toBe('cancel_confirmed');
  expect((await Appointment.findById(a2._id)).status).toBe('cancelled');

  const noneLeft = await say('asha', { message: 'Cancel my appointment' });
  expect(noneLeft.body.data.intent).toBe('cancel_unavailable');
});

test('earliest doctor, find another doctor and clinics near a location use real data only', async () => {
  const earliest = await say('asha', { message: 'Find the earliest available doctor tomorrow morning' });
  expect(earliest.status).toBe(200);
  expect(earliest.body.data.intent).toBe('earliest_slots');
  const openings = earliest.body.data.results.earliest;
  expect(openings.length).toBeGreaterThan(0);
  expect(earliest.body.data.cards.every((c) => c.type === 'doctor' && c.nextAvailable)).toBe(true);
  for (const item of openings) {
    expect(item.startAt).toBeTruthy();
    expect(['Dr. Meera Sharma', 'Dr. Arjun Rao', 'Dr. Kabir Singh', 'Dr. Nisha Patel', 'Dr. Vikram Desai']).toContain(item.name);
  }
  expect(JSON.stringify(earliest.body.data)).not.toContain('Pending Doc');
  // Sorted by soonest real opening.
  const times = openings.map((o) => new Date(o.startAt).getTime());
  expect([...times].sort((a, b) => a - b)).toEqual(times);
  // The announced earliest opening is really open for that doctor.
  const top = openings[0];
  const topCard = earliest.body.data.cards.find((c) => c.id === top.doctorId);
  expect(topCard.nextAvailable.first.startAt).toBe(top.startAt);
  const chosen = await say('asha', {
    conversationId: earliest.body.data.conversationId,
    selection: { kind: 'slot', doctorId: top.doctorId, startAt: top.startAt },
  });
  expect(chosen.body.data.intent).toBe('book_confirm');

  // "Find another doctor" after a doctor is chosen moves to a different real specialist.
  const flow = await startBookingFlow('asha');
  expect(flow.second.body.data.results.doctorName).toBe('Dr. Meera Sharma');
  const other = await say('asha', { conversationId: flow.conversationId, message: 'Find another doctor' });
  expect(other.body.data.intent).toBe('book_slots');
  expect(other.body.data.results.doctorName).not.toBe('Dr. Meera Sharma');
  expect(['Dr. Nisha Patel', 'Dr. Vikram Desai']).toContain(other.body.data.results.doctorName);

  // Unknown specialization / city returns zero real matches rather than inventing one.
  const none = await say('asha', { message: 'Book a dermatologist in Chennai tomorrow' });
  expect(none.body.data.intent).toBe('book_no_doctors');
  expect(none.body.data.cards).toEqual([]);
  expect(none.body.data.results.total).toBe(0);
  const unknown = await say('asha', { message: 'Book a cardiologist in Atlantis tomorrow' });
  expect(unknown.body.data.intent).toBe('book_no_doctors');
  expect(unknown.body.data.cards).toEqual([]);

  // Clinics near me uses the supplied coordinates and only approved organizations.
  const nearby = await say('asha', {
    message: 'Clinics near me',
    location: { lat: 18.5204, lng: 73.8567 },
  });
  expect(nearby.status).toBe(200);
  expect(nearby.body.data.intent).toBe('nearby_orgs');
  expect(nearby.body.data.cards[0]).toMatchObject({ type: 'organization', name: 'Sunrise Hospital' });
  expect(nearby.body.data.cards.map((c) => c.name)).not.toContain('Lifeline Clinic');
  expect(nearby.body.data.cards.map((c) => c.name)).not.toContain('Pending Care Centre');
  expect(nearby.body.data.results.total).toBe(1);

  const pune = await say('asha', { message: 'Show hospitals in Pune' });
  expect(pune.body.data.intent).toBe('nearby_orgs');
  expect(pune.body.data.cards.map((c) => c.name)).toEqual(['Sunrise Hospital']);
  expect(pune.body.data.cards[0].orgType).toBe('hospital');

  const chennai = await say('asha', { message: 'Show clinics in Chennai' });
  expect(chennai.body.data.intent).toBe('nearby_orgs');
  expect(chennai.body.data.cards).toEqual([]);
});

test('Hindi booking conversation works end to end and responses stay in Hindi', async () => {
  const first = await say('asha', { message: 'कल दोपहर डर्मेटोलॉजिस्ट बुक करें' });
  expect(first.status).toBe(200);
  expect(first.body.data.language).toBe('hi');
  expect(first.body.data.intent).toBe('doctor_choices');
  expect(first.body.data.reply).toMatch(/[\u0900-\u097F]/);
  expect(first.body.data.cards.map((c) => c.name).sort()).toEqual(['Dr. Meera Sharma', 'Dr. Nisha Patel']);
  const conversationId = first.body.data.conversationId;

  const slots = await say('asha', {
    conversationId,
    selection: { kind: 'doctor', doctorId: String(w.meera.doctor._id) },
  });
  expect(slots.body.data.language).toBe('hi');
  expect(slots.body.data.intent).toBe('book_slots');
  expect(slots.body.data.results.slots.length).toBeGreaterThan(0);
  expect(slots.body.data.reply).toMatch(/[\u0900-\u097F]/);
  const slot = slots.body.data.results.slots[0];
  expect(slot.date).toBe(day(1));

  const ask = await say('asha', { conversationId, selection: { kind: 'slot', doctorId: slot.doctorId, startAt: slot.startAt } });
  expect(ask.body.data.intent).toBe('book_confirm');
  expect(ask.body.data.reply).toContain('Dr. Meera Sharma');
  expect(ask.body.data.reply).toMatch(/[\u0900-\u097F]/);
  expect(ask.body.data.actions.map((a) => a.type)).toEqual(['confirm', 'decline']);

  const done = await say('asha', { conversationId, selection: { kind: 'confirm' } });
  expect(done.body.data.language).toBe('hi');
  expect(done.body.data.intent).toBe('book_confirmed');
  expect(done.body.data.reply).toMatch(/[\u0900-\u097F]/);
  expect(await Appointment.countDocuments({ patient: w.asha.user._id })).toBe(1);
});

test('voice input mode uses the same booking service and adds voice metadata; roles and ownership are enforced', async () => {
  const res = await say('asha', {
    message: 'Book a dermatologist in Mumbai tomorrow morning',
    inputMode: 'voice',
    transcriptConfirmed: true,
  });
  expect(res.status).toBe(200);
  expect(res.body.data.intent).toBe('book_slots');
  expect(res.body.data.voice).toMatchObject({
    enabled: true, locale: 'en-IN', recognition: 'browser', synthesis: 'browser', textFallback: true, language: 'en',
  });
  expect(res.body.data.transcript).toEqual({ confirmed: true });
  const id = res.body.data.conversationId;
  const typed = await say('asha', { message: 'Show my upcoming appointments', conversationId: id });
  expect(typed.body.data.voice).toBeUndefined();
  expect(typed.body.data.transcript).toBeUndefined();

  // Only patients may use the booking assistant.
  for (const who of ['admin', 'orgAdminA', 'receptionA', 'doctorA']) {
    expect((await say(who, { message: 'Book a dermatologist tomorrow' })).status).toBe(403);
  }
  // Validation rejects malformed selections and empty requests.
  expect((await say('asha', {})).status).toBe(400);
  expect((await say('asha', { message: 'hi', selection: { kind: 'slot', doctorId: 'nope', startAt: 'soon' } })).status).toBe(400);
  expect((await say('asha', { message: 'hi', selection: { kind: 'doctor', doctorId: 'nope' } })).status).toBe(400);
  expect((await say('asha', { message: 'hi', unknownField: 1 })).status).toBe(400);

  // Another patient cannot continue or read the conversation.
  expect((await say('ravi', { conversationId: id, message: 'Show my upcoming appointments' })).status).toBe(404);
  expect((await h.as(w.tokens.ravi).get(`/ai/conversations/${id}`)).status).toBe(404);
  expect((await h.as(w.tokens.ravi).delete(`/ai/conversations/${id}`)).status).toBe(404);
  const mine = await h.as(w.tokens.asha).get('/ai/conversations?scope=appointment');
  expect(mine.status).toBe(200);
  expect(mine.body.data.items).toHaveLength(1);
  expect(mine.body.data.items[0]).toMatchObject({ id, scope: 'appointment' });
});
