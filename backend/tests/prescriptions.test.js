const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const Clinic = require('../src/models/Clinic');
const Doctor = require('../src/models/Doctor');

const MEDICINE = {
  name: 'Azithromycin 500', dosage: '1 tablet', frequency: 'Once daily', durationDays: 3, instructions: 'After dinner',
};
const MEDICINE_2 = {
  name: 'Paracetamol 650', dosage: '1 tablet', frequency: 'Twice daily', durationDays: 3, instructions: 'If fever',
};
const PNG_DATA_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  f = await h.fixtures();
  await Promise.all([
    Doctor.updateOne({ _id: f.doctor._id }, { $set: { qualifications: 'MBBS, MD (General Medicine)', registrationNo: 'MCI-4321' } }),
    Clinic.updateOne({ _id: f.clinic._id }, {
      $set: {
        type: 'hospital', city: 'Mumbai', state: 'Maharashtra', pincode: '400001',
        email: 'frontdesk@test.dev', logoUrl: PNG_DATA_URL, registrationNumber: 'HOSP-777',
      },
    }),
  ]);
});

const doc = () => h.as(f.tokens.doc);
const asha = () => h.as(f.tokens.asha);

async function startVisit(patientId = f.users.asha.id) {
  const desk = h.as(f.tokens.reception);
  const walk = await desk.post('/appointments/walk-in').send({ doctorId: f.doctor.id, patientId });
  expect(walk.status).toBe(201);
  const id = walk.body.data._id;
  expect((await doc().post(`/appointments/${id}/start`)).status).toBe(200);
  const consult = await doc().put(`/appointments/${id}/consultation`).send({
    notes: 'Assessment notes', diagnosis: 'Acute pharyngitis', symptoms: 'Sore throat, fever', followUpDate: h.dateIn(5),
  });
  expect(consult.status).toBe(201);
  return id;
}

async function issue(appointmentId, body = { medicines: [MEDICINE] }) {
  const res = await doc().post(`/appointments/${appointmentId}/prescriptions`).send(body);
  return res;
}

test('issuing a prescription snapshots the organization and doctor and fills clinical details', async () => {
  // The patient has a date of birth and gender on file.
  const profile = await asha().patch('/auth/me').send({ patientProfile: { dateOfBirth: '1990-06-15', gender: 'female' } });
  expect(profile.status).toBe(200);

  const appointmentId = await startVisit();
  const res = await issue(appointmentId, { medicines: [MEDICINE, MEDICINE_2], advice: 'Warm fluids and rest' });
  expect(res.status).toBe(201);
  const rx = res.body.data;

  // Fallbacks from the consultation and patient profile.
  expect(rx.diagnosis).toBe('Acute pharyngitis');
  expect(rx.symptoms).toBe('Sore throat, fever');
  expect(rx.followUpDate).toBe(h.dateIn(5));
  expect(rx.gender).toBe('female');
  const now = new Date();
  let expectedAge = now.getUTCFullYear() - 1990;
  if (now.getUTCMonth() < 5 || (now.getUTCMonth() === 5 && now.getUTCDate() < 15)) expectedAge -= 1;
  expect(rx.ageYears).toBe(expectedAge);
  expect(rx.medicines).toHaveLength(2);
  expect(rx.medicines[0]).toMatchObject(MEDICINE);
  expect(rx.advice).toBe('Warm fluids and rest');
  expect(rx.version).toBe(1);
  expect(rx.status).toBe('issued');
  expect(rx.editHistory).toEqual([]);
  expect(rx.issuedAt).toBeTruthy();
  expect(String(rx.clinic)).toBe(String(f.clinic._id));

  // Snapshots capture the issuer as it was at issue time.
  expect(rx.doctorSnapshot).toMatchObject({
    name: 'doc', qualifications: 'MBBS, MD (General Medicine)', registrationNo: 'MCI-4321', specialization: 'General',
  });
  expect(rx.clinicSnapshot).toMatchObject({
    name: 'Test Clinic', type: 'hospital', address: 'Test Street', city: 'Mumbai', state: 'Maharashtra',
    pincode: '400001', phone: '0000000000', email: 'frontdesk@test.dev', logoUrl: PNG_DATA_URL,
  });

  const notes = await asha().get('/notifications?type=prescription');
  expect(notes.status).toBe(200);
  expect(notes.body.data.some((n) => n.title === 'New prescription')).toBe(true);
  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=prescription.issued');
  expect(logs.body.data).toHaveLength(1);
  expect(String(logs.body.data[0].clinic)).toBe(String(f.clinic._id));

  // Only one active prescription is allowed per consultation; issuing a second one is a conflict.
  const duplicate = await issue(appointmentId, { medicines: [MEDICINE] });
  expect(duplicate.status).toBe(409);

  // Explicit fields override the fallbacks (on a new visit).
  expect((await doc().post(`/appointments/${appointmentId}/complete`)).status).toBe(200);
  const appointment2 = await startVisit();
  const explicit = await issue(appointment2, {
    medicines: [MEDICINE], ageYears: 42, gender: 'male', diagnosis: 'Viral fever', symptoms: 'Body ache', followUpDate: h.dateIn(2),
  });
  expect(explicit.status).toBe(201);
  expect(explicit.body.data.diagnosis).toBe('Viral fever');
  expect(explicit.body.data.symptoms).toBe('Body ache');
  expect(explicit.body.data.ageYears).toBe(42);
  expect(explicit.body.data.gender).toBe('male');
  expect(explicit.body.data.followUpDate).toBe(h.dateIn(2));

  // Snapshots keep the issuer details from issue time even after the organization is renamed.
  await Clinic.updateOne({ _id: f.clinic._id }, { $set: { name: 'Renamed Clinic' } });
  const earlier = await doc().get(`/prescriptions/${rx._id}`);
  expect(earlier.body.data.clinicSnapshot.name).toBe('Test Clinic');
  expect((await asha().get(`/prescriptions/${rx._id}`)).body.data.clinicSnapshot.name).toBe('Test Clinic');
  expect(explicit.body.data.clinicSnapshot.name).toBe('Test Clinic');
  expect((await doc().post(`/appointments/${appointment2}/complete`)).status).toBe(200);
  const appointment3 = await startVisit();
  const fresh = await issue(appointment3, { medicines: [MEDICINE] });
  expect(fresh.status).toBe(201);
  expect(fresh.body.data.clinicSnapshot.name).toBe('Renamed Clinic');
});

test('issuing requires a consultation, valid payload and the treating doctor', async () => {
  const desk = h.as(f.tokens.reception);
  const booked = await desk.post('/appointments').send({
    doctorId: f.doctor.id, patientId: f.users.asha.id, startAt: h.at(h.dateIn(1), '10:00'),
  });
  expect(booked.status).toBe(201);
  // No consultation yet.
  expect((await issue(booked.body.data._id)).status).toBe(409);

  const appointmentId = await startVisit();
  // Invalid payloads.
  expect((await issue(appointmentId, { medicines: [] })).status).toBe(400);
  expect((await issue(appointmentId, { medicines: [{ name: 'X' }] })).status).toBe(400);
  expect((await issue(appointmentId, { medicines: [MEDICINE], ageYears: 200 })).status).toBe(400);
  expect((await issue(appointmentId, { medicines: [MEDICINE], extra: true })).status).toBe(400);
  expect((await issue(appointmentId, { medicines: [MEDICINE], followUpDate: '2026-13-99' })).status).toBe(400);
  // Only the treating doctor can issue; the other doctor of the clinic gets 404.
  expect((await h.as(f.tokens.other).post(`/appointments/${appointmentId}/prescriptions`).send({ medicines: [MEDICINE] })).status).toBe(404);
  expect((await asha().post(`/appointments/${appointmentId}/prescriptions`).send({ medicines: [MEDICINE] })).status).toBe(403);
});

test('completed consultations are amended with a reason and keep versioned history', async () => {
  const appointmentId = await startVisit();
  expect((await doc().post(`/appointments/${appointmentId}/complete`)).status).toBe(200);

  // A completed encounter cannot be silently overwritten: a reason is mandatory.
  const noReason = await doc().put(`/appointments/${appointmentId}/consultation`).send({
    notes: 'Updated assessment notes', diagnosis: 'Viral pharyngitis',
  });
  expect(noReason.status).toBe(400);

  const amended = await doc().put(`/appointments/${appointmentId}/consultation`).send({
    notes: 'Updated assessment notes', diagnosis: 'Viral pharyngitis', amendmentReason: 'Lab report reviewed',
  });
  expect(amended.status).toBe(200);
  expect(amended.body.data.version).toBe(2);
  expect(amended.body.data.amendments).toHaveLength(1);
  expect(amended.body.data.amendments[0]).toMatchObject({
    version: 2, changedFields: ['diagnosis', 'notes'],
    previous: { notes: 'Assessment notes', diagnosis: 'Acute pharyngitis' }, reason: 'Lab report reviewed',
  });
  expect(amended.body.data.amendments[0].amendedBy).toBeTruthy();
  expect(amended.body.data.amendments[0].amendedAt).toBeTruthy();

  // The patient sees the current values together with the amendment trail.
  const seen = await asha().get(`/appointments/${appointmentId}/consultation`);
  expect(seen.status).toBe(200);
  expect(seen.body.data.diagnosis).toBe('Viral pharyngitis');
  expect(seen.body.data.amendments).toHaveLength(1);

  // Saving identical values does not bump the version or add history.
  const same = await doc().put(`/appointments/${appointmentId}/consultation`).send({
    notes: 'Updated assessment notes', diagnosis: 'Viral pharyngitis', amendmentReason: 'No actual change',
  });
  expect(same.status).toBe(200);
  expect(same.body.data.version).toBe(2);
  expect(same.body.data.amendments).toHaveLength(1);

  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=consultation.amended');
  expect(logs.body.data).toHaveLength(1);
  expect(logs.body.data[0].metadata).toMatchObject({ changedFields: ['diagnosis', 'notes'], version: 2, reason: 'Lab report reviewed' });
});

test('doctors can edit their prescriptions with version history, audit and patient notification', async () => {
  const appointmentId = await startVisit();
  const rx = (await issue(appointmentId)).body.data;
  const changed = [{ ...MEDICINE, durationDays: 5, instructions: 'After breakfast' }];

  const updated = await doc().put(`/prescriptions/${rx._id}`).send({ medicines: changed, advice: 'Complete the course', note: 'Extended duration' });
  expect(updated.status).toBe(200);
  expect(updated.body.data.version).toBe(2);
  expect(updated.body.data.medicines[0].durationDays).toBe(5);
  expect(updated.body.data.advice).toBe('Complete the course');
  expect(updated.body.data.editHistory).toHaveLength(1);
  expect(updated.body.data.editHistory[0].changedFields.sort()).toEqual(['advice', 'medicines']);
  expect(updated.body.data.editHistory[0].note).toBe('Extended duration');
  expect(updated.body.data.editHistory[0].editedBy).toBeTruthy();
  expect(updated.body.data.editHistory[0].editedAt).toBeTruthy();
  const doctorUser = await Doctor.findById(f.doctor._id).lean();
  expect(String(updated.body.data.editHistory[0].editedBy)).toBe(String(doctorUser.user));

  // A second edit bumps the version again and appends history.
  const again = await doc().put(`/prescriptions/${rx._id}`).send({ advice: 'Rest for two days' });
  expect(again.body.data.version).toBe(3);
  expect(again.body.data.editHistory).toHaveLength(2);
  expect(again.body.data.editHistory[1].changedFields).toEqual(['advice']);

  // Saving identical values is rejected instead of creating an empty revision.
  const noChange = await doc().put(`/prescriptions/${rx._id}`).send({ advice: 'Rest for two days' });
  expect(noChange.status).toBe(400);

  // Audit trail records the edits (with field names only) and the patient is notified.
  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=prescription.edited');
  expect(logs.body.data).toHaveLength(2);
  expect(logs.body.data[0].metadata.changedFields).toEqual(['advice']);
  expect(logs.body.data[0].metadata.version).toBe(3);
  const notes = await asha().get('/notifications?type=prescription');
  expect(notes.body.data.filter((n) => n.title === 'Prescription updated')).toHaveLength(2);

  // Ownership and role checks.
  expect((await h.as(f.tokens.other).put(`/prescriptions/${rx._id}`).send({ advice: 'Not mine' })).status).toBe(404);
  expect((await asha().put(`/prescriptions/${rx._id}`).send({ advice: 'Patient edit' })).status).toBe(403);
  expect((await h.as(f.tokens.reception).put(`/prescriptions/${rx._id}`).send({ advice: 'Front desk edit' })).status).toBe(403);
  expect((await h.as(f.tokens.admin).put(`/prescriptions/${rx._id}`).send({ advice: 'Admin edit' })).status).toBe(403);
  expect((await doc().put(`/prescriptions/${rx._id}`).send({})).status).toBe(400);
  expect((await doc().put(`/prescriptions/${rx._id}`).send({ medicines: [] })).status).toBe(400);
  expect((await doc().put('/prescriptions/ffffffffffffffffffffffff').send({ advice: 'Missing' })).status).toBe(404);
  expect((await h.request(h.app).put(`/api/prescriptions/${rx._id}`).send({ advice: 'Anon' })).status).toBe(401);
});

test('revoked prescriptions stay readable but can no longer be edited or revoked again', async () => {
  const appointmentId = await startVisit();
  const rx = (await issue(appointmentId)).body.data;

  const revoked = await doc().post(`/prescriptions/${rx._id}/revoke`).send({ reason: 'Issued to the wrong patient' });
  expect(revoked.status).toBe(200);
  expect(revoked.body.data.status).toBe('revoked');
  expect(revoked.body.data.revokedReason).toBe('Issued to the wrong patient');
  expect(revoked.body.data.revokedAt).toBeTruthy();

  // Preserved for the patient, the treating doctor's records, and the audit log.
  const patientView = await asha().get(`/prescriptions/${rx._id}`);
  expect(patientView.status).toBe(200);
  expect(patientView.body.data.status).toBe('revoked');
  expect(patientView.body.data.medicines).toHaveLength(1);
  expect((await doc().get(`/prescriptions/${rx._id}`)).body.data.status).toBe('revoked');
  const myList = await asha().get('/patients/me/prescriptions');
  expect(myList.body.data.map((p) => p._id)).toContain(rx._id);
  const history = await asha().get('/patients/me/history');
  expect(history.body.data.prescriptions.map((p) => p.status)).toContain('revoked');
  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=prescription.revoked');
  expect(logs.body.data).toHaveLength(1);

  // Locked afterwards.
  expect((await doc().put(`/prescriptions/${rx._id}`).send({ advice: 'Too late' })).status).toBe(409);
  expect((await doc().post(`/prescriptions/${rx._id}/revoke`).send({ reason: 'Again' })).status).toBe(404);
  expect((await h.as(f.tokens.other).post(`/prescriptions/${rx._id}/revoke`).send({ reason: 'Not mine' })).status).toBe(404);
  expect((await doc().post(`/prescriptions/${rx._id}/revoke`).send({})).status).toBe(400);
  expect((await asha().post(`/prescriptions/${rx._id}/revoke`).send({ reason: 'x' })).status).toBe(403);
});

test('prescription PDFs download for the patient and treating doctor only, with audit', async () => {
  const appointmentId = await startVisit();
  const rx = (await issue(appointmentId, { medicines: [MEDICINE, MEDICINE_2], advice: 'Stay hydrated' })).body.data;

  const pdfGet = (token, url) => new Promise((resolve, reject) => {
    let req = h.request(h.app).get(`/api${url}`);
    if (token) req = req.set('Authorization', `Bearer ${token}`);
    req.buffer(true).parse((res, cb) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).end((err, res) => (err ? reject(err) : resolve(res)));
  });

  const byDoctor = await pdfGet(f.tokens.doc, `/prescriptions/${rx._id}/pdf`);
  expect(byDoctor.status).toBe(200);
  expect(byDoctor.headers['content-type']).toMatch(/application\/pdf/);
  expect(byDoctor.headers['content-disposition']).toMatch(/attachment; filename="prescription-.*\.pdf"/);
  expect(Buffer.isBuffer(byDoctor.body)).toBe(true);
  expect(byDoctor.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(byDoctor.body.length).toBeGreaterThan(1500);
  // PDFKit writes text as hex strings inside TJ operators; decode them to check the content.
  const text = pdfText(byDoctor.body);
  expect(text).toContain('Test Clinic');
  expect(text).toContain('PRESCRIPTION');
  expect(text).toContain('MBBS, MD (General Medicine)');
  expect(text).toContain('MCI-4321');
  expect(text).toContain('Azithromycin 500');
  expect(text).toContain('Acute pharyngitis');
  expect(text).toContain('Stay hydrated');

  const byPatient = await pdfGet(f.tokens.asha, `/prescriptions/${rx._id}/pdf`);
  expect(byPatient.status).toBe(200);
  expect(byPatient.body.subarray(0, 5).toString()).toBe('%PDF-');
  expect(byPatient.body.length).toBeGreaterThan(1500);

  // Unrelated patient, unrelated doctor, front desk, platform admin and anonymous callers are refused.
  expect((await pdfGet(f.tokens.ravi, `/prescriptions/${rx._id}/pdf`)).status).toBe(404);
  expect((await pdfGet(f.tokens.other, `/prescriptions/${rx._id}/pdf`)).status).toBe(404);
  expect((await pdfGet(f.tokens.reception, `/prescriptions/${rx._id}/pdf`)).status).toBe(403);
  expect((await pdfGet(f.tokens.admin, `/prescriptions/${rx._id}/pdf`)).status).toBe(403);
  expect((await pdfGet(null, `/prescriptions/${rx._id}/pdf`)).status).toBe(401);
  expect((await pdfGet(f.tokens.doc, '/prescriptions/ffffffffffffffffffffffff/pdf')).status).toBe(404);
  expect((await pdfGet(f.tokens.doc, '/prescriptions/not-an-id/pdf')).status).toBe(400);

  const logs = await h.as(f.tokens.admin).get('/admin/audit-logs?action=prescription.pdf_downloaded');
  expect(logs.body.data).toHaveLength(2);
  expect(logs.body.data.map((l) => l.actorRole).sort()).toEqual(['doctor', 'patient']);

  // A revoked prescription can still be downloaded (marked REVOKED in the document).
  await doc().post(`/prescriptions/${rx._id}/revoke`).send({ reason: 'Correction needed' });
  const revokedPdf = await pdfGet(f.tokens.asha, `/prescriptions/${rx._id}/pdf`);
  expect(revokedPdf.status).toBe(200);
  expect(pdfText(revokedPdf.body)).toContain('REVOKED');
  expect(pdfText(revokedPdf.body)).toContain('Correction needed');
});

// Collects the text painted by PDFKit's hexadecimal TJ strings (the document is uncompressed).
function pdfText(buffer) {
  const raw = buffer.toString('latin1');
  const re = /<([0-9a-fA-F]+)>/g;
  let out = '';
  let match;
  while ((match = re.exec(raw)) !== null) {
    const hex = match[1];
    if (hex.length % 2 !== 0) continue;
    for (let i = 0; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16));
  }
  return out;
}
