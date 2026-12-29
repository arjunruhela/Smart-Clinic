const { test, before: beforeAll, after: afterAll, beforeEach } = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const mongoose = require('mongoose');

let f;
let appointmentId;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  const res = await h.as(f.tokens.asha).post('/appointments').send({ doctorId: f.doctor.id, startAt: h.at(h.dateIn(2), '10:00') });
  appointmentId = res.body.data._id;
});

test('requires authentication', async () => {
  expect((await h.request(h.app).get('/api/appointments')).status).toBe(401);
});

test('other patients and doctors cannot see or cancel an appointment', async () => {
  for (const who of ['ravi', 'other']) {
    expect((await h.as(f.tokens[who]).get(`/appointments/${appointmentId}`)).status).toBe(404);
    expect((await h.as(f.tokens[who]).post(`/appointments/${appointmentId}/cancel`).send({})).status).toBe(404);
    expect((await h.as(f.tokens[who]).get('/appointments')).body.data).toHaveLength(0);
  }
});

test('patient history needs a treating relationship, not just a future booking', async () => {
  const url = `/patients/${f.users.asha.id}/history`;
  // A future booked appointment is not an episode of care yet.
  expect((await h.as(f.tokens.doc).get(url)).status).toBe(403);
  // Receptionists have no clinical history access.
  expect((await h.as(f.tokens.reception).get(url)).status).toBe(403);
  expect((await h.as(f.tokens.other).get(url)).status).toBe(403);
  expect((await h.as(f.tokens.ravi).get(url)).status).toBe(403);

  // After the visit is completed the treating doctor can read this patient's history.
  await mongoose.model('Appointment').updateOne({ _id: appointmentId }, { $set: { status: 'completed' } });
  expect((await h.as(f.tokens.doc).get(url)).status).toBe(200);
  // Another doctor in the same organization is still not part of the care relationship.
  expect((await h.as(f.tokens.other).get(url)).status).toBe(403);
  // The patient can always read their own history.
  expect((await h.as(f.tokens.asha).get(url)).status).toBe(200);
});

test('cross-organization doctors cannot read another organization patient records or prescriptions', async () => {
  const otherOrg = await h.makeOrg({ name: 'Other Org', doctors: [{ specialization: 'General', consultationFee: 400 }] });
  const url = `/patients/${f.users.asha.id}/history`;
  expect((await h.as(otherOrg.doctors[0].token).get(url)).status).toBe(403);
  // Even the treating doctor cannot read prescriptions issued by a different organization.
  const Appointment = mongoose.model('Appointment');
  const Consultation = mongoose.model('Consultation');
  const Prescription = mongoose.model('Prescription');
  await Appointment.updateOne({ _id: appointmentId }, { $set: { status: 'completed' } });
  const consultation = await Consultation.create({
    appointment: appointmentId, patient: f.users.asha.id, doctor: f.doctor._id, notes: 'Notes', diagnosis: 'Flu',
  });
  const rx = await Prescription.create({
    appointment: appointmentId, consultation: consultation._id, patient: f.users.asha.id, doctor: f.doctor._id, clinic: f.clinic._id,
    medicines: [{ name: 'Paracetamol 500', dosage: '1 tablet', frequency: 'Once daily', durationDays: 2 }],
  });
  expect((await h.as(f.tokens.doc).get(`/prescriptions/${rx._id}`)).status).toBe(200);
  expect((await h.as(f.tokens.other).get(`/prescriptions/${rx._id}`)).status).toBe(404);
  expect((await h.as(otherOrg.doctors[0].token).get(`/prescriptions/${rx._id}`)).status).toBe(404);
  // Another doctor at the same organization who is not treating the patient cannot read history either.
  expect((await h.as(f.tokens.other).get(url)).status).toBe(403);
  // Denied probes are audited.
  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=access.prescription_denied');
  expect(logs.body.data.length).toBeGreaterThanOrEqual(1);
});

test('role restrictions apply to admin and clinical endpoints', async () => {
  expect((await h.as(f.tokens.reception).get('/admin/analytics')).status).toBe(403);
  expect((await h.as(f.tokens.admin).get(`/appointments/${appointmentId}/consultation`)).status).toBe(403);
});

test('deactivating a user ends their session', async () => {
  const res = await h.as(f.tokens.admin).patch(`/admin/users/${f.users.asha.id}`).send({ isActive: false });
  expect(res.status).toBe(200);
  expect((await h.as(f.tokens.asha).get('/auth/me')).status).toBe(401);
});
