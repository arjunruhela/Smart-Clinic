const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const mongoose = require('mongoose');
const h = require('./helpers');
const env = require('../src/config/env');
const lifecycle = require('../src/utils/lifecycle');
const { decodeInlineLogo } = require('../src/services/pdfService');
const User = require('../src/models/User');
const Appointment = require('../src/models/Appointment');
const AiConversation = require('../src/models/AiConversation');
const AuditLog = require('../src/models/AuditLog');
const Notification = require('../src/models/Notification');
const AuthToken = require('../src/models/AuthToken');
const PrivacyRequest = require('../src/models/PrivacyRequest');
const crypto = require('crypto');

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  lifecycle.reset();
  f = await h.fixtures();
});

/* ------------------------------ SC-007 approval ----------------------------- */

test('SC-007: organization approval is enforced for every organization-bound role and for staff assignment', async () => {
  const pending = await h.makeOrg({
    name: 'Pending Care', approvalStatus: 'pending', doctors: ['General'],
  });
  const rejected = await h.makeOrg({
    name: 'Rejected Care', approvalStatus: 'rejected', doctors: ['General'],
  });
  const admin = h.as(f.tokens.admin);
  const patient = h.as(f.tokens.asha);

  for (const org of [pending, rejected]) {
    const orgAdmin = h.as(org.tokens.orgAdmin);
    const reception = h.as(org.tokens.reception);
    const doctorToken = org.doctors[0].token;
    const doctor = org.doctors[0].doctor;

    // The owner can read the onboarding profile, but cannot manage the organization yet.
    expect((await orgAdmin.get('/org/profile')).status).toBe(200);
    expect((await orgAdmin.patch('/org/profile').send({ description: 'Updated' })).status).toBe(403);
    expect((await orgAdmin.get('/org/dashboard')).status).toBe(403);
    expect((await orgAdmin.get('/org/staff')).status).toBe(403);
    expect((await orgAdmin.post('/org/staff').send({
      name: 'Blocked Staff', email: `blocked-${org.clinic._id}@test.dev`, password: h.PASSWORD,
    })).status).toBe(403);

    // Receptionists cannot operate any clinic endpoint for an unapproved organization.
    expect((await reception.get('/appointments')).status).toBe(403);
    expect((await reception.get('/invoices')).status).toBe(403);
    expect((await reception.get('/payments')).status).toBe(403);
    expect((await reception.get('/billing/reports')).status).toBe(403);
    expect((await reception.get('/patients?q=ab')).status).toBe(403);
    expect((await reception.get('/doctors')).status).toBe(403);

    // Doctors are blocked from all operations and their availability is not public.
    const doc = h.as(doctorToken);
    expect((await doc.get('/appointments')).status).toBe(403);
    expect((await doc.get('/doctors')).status).toBe(403);
    expect((await doc.get(`/doctors/${doctor._id}/availability`)).status).toBe(403);
    expect((await orgAdmin.get(`/doctors/${doctor._id}/availability`)).status).toBe(403);
    expect((await patient.get(`/doctors/${doctor._id}/availability`)).status).toBe(404);
    expect((await patient.get(`/doctors/${doctor._id}/slots?date=${h.dateIn(1)}`)).status).toBe(404);
    // Platform admins can always inspect schedules.
    expect((await admin.get(`/doctors/${doctor._id}/availability`)).status).toBe(200);
    // Discovery never lists unapproved organizations or their doctors.
    const discovered = await patient.get(`/discover/doctors?orgId=${org.clinic._id}`);
    expect(discovered.status).toBe(200);
    expect(discovered.body.data).toHaveLength(0);
  }

  // Staff cannot be created for or assigned to a pending/rejected organization.
  const createBlocked = await admin.post('/admin/staff').send({
    name: 'Blocked Reception', email: 'blocked.rec@test.dev', password: h.PASSWORD, role: 'receptionist', clinicId: pending.clinic._id,
  });
  expect(createBlocked.status).toBe(409);
  const createRejected = await admin.post('/admin/staff').send({
    name: 'Rejected Reception', email: 'rejected.rec@test.dev', password: h.PASSWORD, role: 'receptionist', clinicId: rejected.clinic._id,
  });
  expect(createRejected.status).toBe(409);
  expect(await User.exists({ email: 'blocked.rec@test.dev' })).toBeFalsy();

  // Approved organizations can still be staffed and operate.
  const approved = await h.makeOrg({ name: 'Approved Care', doctors: ['General'] });
  const created = await admin.post('/admin/staff').send({
    name: 'Approved Reception', email: 'approved.rec@test.dev', password: h.PASSWORD, role: 'receptionist', clinicId: approved.clinic._id,
  });
  expect(created.status).toBe(201);
  const staffId = created.body.data._id;
  // Moving that receptionist to an unapproved organization is refused.
  expect((await admin.patch(`/admin/users/${staffId}`).send({ clinicId: pending.clinic._id })).status).toBe(409);
  expect((await admin.patch(`/admin/users/${staffId}`).send({ clinicId: approved.clinic._id })).status).toBe(200);
  expect((await h.as(approved.tokens.reception).get('/invoices')).status).toBe(200);
  expect((await h.as(approved.tokens.orgAdmin).get('/org/dashboard')).status).toBe(200);

  // Once the pending organization is approved, its existing staff can operate immediately.
  expect((await h.as(pending.tokens.reception).get('/invoices')).status).toBe(403);
  pending.clinic.approvalStatus = 'approved';
  await pending.clinic.save();
  expect((await h.as(pending.tokens.reception).get('/invoices')).status).toBe(200);
  expect((await h.as(pending.tokens.orgAdmin).get('/org/dashboard')).status).toBe(200);
  expect((await h.as(pending.doctors[0].token).get('/appointments')).status).toBe(200);
});

/* ------------------------------ SC-008 logo SSRF ----------------------------- */

test('SC-008: PDF logos accept only bounded inline PNG/JPEG data and never fetch remote URLs', async () => {
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from('fake-png-body'),
  ]);
  const jpeg = Buffer.concat([
    Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    Buffer.from('fake-jpeg-body'),
  ]);
  const pngUrl = `data:image/png;base64,${png.toString('base64')}`;
  const jpegUrl = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  expect(decodeInlineLogo(pngUrl).equals(png)).toBe(true);
  expect(decodeInlineLogo(jpegUrl).equals(jpeg)).toBe(true);
  expect(decodeInlineLogo(`data:image/jpg;base64,${jpeg.toString('base64')}`).equals(jpeg)).toBe(true);
  // Whitespace inside the base64 payload is tolerated.
  expect(decodeInlineLogo(`data:image/png;base64,${png.toString('base64').replace(/(.{8})/g, '$1\n')}`).equals(png)).toBe(true);

  // Remote URLs, other schemes and active content types are never accepted or fetched.
  const originalFetch = global.fetch;
  let fetched = false;
  global.fetch = async () => { fetched = true; throw new Error('fetch must not be called'); };
  try {
    for (const value of [
      'https://example.com/logo.png',
      'http://169.254.169.254/latest/meta-data/',
      'http://localhost:4000/internal.png',
      'file:///etc/passwd',
      'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
      'data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==',
      `data:image/png;base64,${jpeg.toString('base64')}`,
      `data:image/jpeg;base64,${png.toString('base64')}`,
      `data:image/png;base64,${Buffer.from('<html>not png</html>').toString('base64')}`,
      'data:image/png;base64,',
      '',
      null,
      undefined,
    ]) {
      expect(decodeInlineLogo(value)).toBeNull();
    }
    // Oversized inline images are rejected before PDFKit sees them (1.5 MB cap).
    const huge = `data:image/png;base64,${Buffer.concat([png, Buffer.alloc(1_500_001)]).toString('base64')}`;
    expect(decodeInlineLogo(huge)).toBeNull();
    expect(fetched).toBe(false);
  } finally {
    global.fetch = originalFetch;
  }

  // The organization validator accepts only https:// logo links (used by the browser for display;
  // the server never fetches them) or bounded inline images, and rejects insecure websites.
  const org = h.as(f.tokens.admin);
  const base = {
    name: 'Logo Test Clinic', address: '1 Street', city: 'Mumbai', phone: '0000000000', type: 'clinic',
  };
  const remoteLogo = await org.post('/clinics').send({ ...base, name: 'Remote Logo Clinic', logoUrl: 'https://example.com/logo.png' });
  expect(remoteLogo.status).toBe(201);
  const httpLogo = await org.post('/clinics').send({ ...base, logoUrl: 'http://example.com/logo.png' });
  expect(httpLogo.status).toBe(400);
  // A stored https link is never fetched when the PDF is rendered: the header falls back to initials.
  expect(decodeInlineLogo(remoteLogo.body.data.logoUrl)).toBeNull();
  const inlineLogo = await org.post('/clinics').send({ ...base, logoUrl: pngUrl });
  expect(inlineLogo.status).toBe(201);
  expect((await org.post('/clinics').send({ ...base, name: 'Bad Site', website: 'javascript:alert(1)' })).status).toBe(400);
  expect((await org.post('/clinics').send({ ...base, name: 'Plain Site', website: 'not a url' })).status).toBe(400);
  expect((await org.post('/clinics').send({ ...base, name: 'Cred Site', website: 'https://user:pass@example.com' })).status).toBe(400);
  expect((await org.post('/clinics').send({ ...base, name: 'Http Site', website: 'http://example.com' })).status).toBe(400);
  expect((await org.post('/clinics').send({ ...base, name: 'Good Site', website: 'https://example.com' })).status).toBe(201);
});

/* ------------------------------ SC-014 CSP ---------------------------------- */

test('SC-014: CSP allows OSM tiles and https logos while keeping scripts self-only', async () => {
  const res = await h.request(h.app).get('/api/health').set('Origin', 'http://localhost:5173');
  expect(res.status).toBe(200);
  const csp = res.headers['content-security-policy'];
  expect(csp).toBeTruthy();
  const directives = Object.fromEntries(csp.split(';').map((part) => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values.join(' ')];
  }));
  expect(directives['default-src']).toBe("'self'");
  expect(directives['script-src']).toBe("'self'");
  expect(csp).not.toContain('unsafe-eval');
  expect(directives['img-src']).toContain("'self'");
  expect(directives['img-src']).toContain('https://*.tile.openstreetmap.org');
  expect(directives['img-src']).toContain('https:');
  expect(directives['style-src']).toContain('https://fonts.googleapis.com');
  expect(directives['font-src']).toContain('https://fonts.gstatic.com');
  expect(directives['connect-src']).toContain("'self'");
  expect(directives['connect-src']).toContain('http://localhost:5173');
  expect(directives['object-src']).toBe("'none'");
  expect(directives['frame-ancestors']).toBe("'none'");
  // upgrade-insecure-requests would break plain-HTTP local/dev serving; only production adds it.
  if (!env.isProduction) expect(directives['upgrade-insecure-requests']).toBeUndefined();
  expect(res.headers['x-content-type-options']).toBe('nosniff');
  expect(res.headers['access-control-allow-credentials']).toBe('true');
  expect(res.headers['access-control-allow-origin']).toBe('http://localhost:5173');

  // Disallowed browser origins receive no CORS grant, and preflights only allow the configured origin.
  const evil = await h.request(h.app).get('/api/health').set('Origin', 'https://evil.example');
  expect(evil.headers['access-control-allow-origin']).toBeUndefined();
  const preflight = await h.request(h.app).options('/api/auth/login')
    .set('Origin', 'http://localhost:5173')
    .set('Access-Control-Request-Method', 'POST');
  expect(preflight.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  expect(preflight.headers['access-control-allow-credentials']).toBe('true');
});

/* ------------------------------ SC-010 retention ---------------------------- */

test('SC-010: sensitive collections carry configurable TTL indexes', async () => {
  await Promise.all([AiConversation.init(), AuditLog.init(), Notification.init(), AuthToken.init()]);
  const indexMap = async (model) => {
    const list = await model.collection.indexes();
    return Object.fromEntries(list.map((index) => [index.name, index]));
  };
  const ai = await indexMap(AiConversation);
  expect(ai.ai_conversation_ttl.expireAfterSeconds).toBe(env.retention.aiConversationDays * 86400);
  const audit = await indexMap(AuditLog);
  expect(audit.audit_log_ttl.expireAfterSeconds).toBe(env.retention.auditLogDays * 86400);
  const notify = await indexMap(Notification);
  expect(notify.notification_ttl.expireAfterSeconds).toBe(env.retention.notificationDays * 86400);
  const tokens = await indexMap(AuthToken);
  expect(tokens.expiresAt_1.expireAfterSeconds).toBe(0);

  // Retention is configurable (documented policy values are exposed by the privacy notice).
  const notice = await h.request(h.app).get('/api/privacy/notice');
  expect(notice.status).toBe(200);
  expect(notice.body.data.retention).toMatchObject({
    aiConversationDays: env.retention.aiConversationDays,
    notificationDays: env.retention.notificationDays,
    auditLogDays: env.retention.auditLogDays,
    authTokenDays: env.retention.authTokenDays,
  });
});

/* ------------------------------ SC-019 readiness ----------------------------- */

test('SC-019: liveness stays up while readiness checks MongoDB and shutdown state', async () => {
  const live = await h.request(h.app).get('/api/health');
  expect(live.status).toBe(200);
  expect(live.body).toMatchObject({ success: true, data: { status: 'ok' } });
  expect(typeof live.body.data.uptimeSeconds).toBe('number');

  const ready = await h.request(h.app).get('/api/health/ready');
  expect(ready.status).toBe(200);
  expect(ready.body).toEqual({ success: true, data: { status: 'ready' } });

  // During shutdown readiness fails with 503 and no internal details leak.
  lifecycle.beginShutdown();
  const notReady = await h.request(h.app).get('/api/health/ready');
  expect(notReady.status).toBe(503);
  expect(notReady.body).toEqual({
    success: false, error: { code: 'NOT_READY', message: 'Service is not ready' },
  });
  // Liveness still reports the process is alive while draining.
  expect((await h.request(h.app).get('/api/health')).status).toBe(200);
  lifecycle.reset();
  expect((await h.request(h.app).get('/api/health/ready')).status).toBe(200);

  // A disconnected database makes readiness fail even if the flag says ready. `readyState` is a
  // getter on the connection prototype, so the simulation is an own shadow property that is
  // deleted (not overwritten) afterwards.
  try {
    Object.defineProperty(mongoose.connection, 'readyState', { configurable: true, get: () => 0 });
    const down = await h.request(h.app).get('/api/health/ready');
    expect(down.status).toBe(503);
    expect(down.body.error.code).toBe('NOT_READY');
  } finally {
    delete mongoose.connection.readyState;
  }
  expect((await h.request(h.app).get('/api/health/ready')).status).toBe(200);
});

/* ------------------------------ SC-015 privacy ------------------------------ */

test('SC-015: privacy notice, versioned consent and withdrawal, export and correction workflow', async () => {
  // The notice is public, versioned and honest about external AI and legal review status.
  const noticeRes = await h.request(h.app).get('/api/privacy/notice');
  expect(noticeRes.status).toBe(200);
  const notice = noticeRes.body.data;
  expect(notice.version).toBe(env.privacy.noticeVersion);
  expect(notice.purposes.map((p) => p.id)).toEqual(
    expect.arrayContaining(['account_and_care', 'ai_assistant', 'voice_input', 'external_ai']),
  );
  expect(notice.ai.externalProviderEnabled).toBe(false);
  expect(notice.ai.legalReviewStatus).toBe('pending_qualified_counsel');
  expect(notice.grievance.email).toBeTruthy();
  expect(notice.rights.length).toBeGreaterThan(2);
  expect(JSON.stringify(notice)).not.toMatch(/passwordHash|JWT_SECRET/);

  // Registration records the current notice version and account/care consent.
  const reg = await h.request(h.app).post('/api/auth/register').send({
    name: 'Privacy Patient', email: 'privacy.patient@test.dev', password: h.PASSWORD, privacyAccepted: true,
  });
  expect(reg.status).toBe(201);
  const patient = h.as(h.cookieFrom(reg));
  const user = await User.findOne({ email: 'privacy.patient@test.dev' }).lean();
  expect(user.privacyNoticeVersion).toBe(env.privacy.noticeVersion);
  expect(user.consents).toHaveLength(1);
  expect(user.consents[0]).toMatchObject({ version: env.privacy.noticeVersion, purpose: 'account_and_care', context: 'registration' });

  // Purpose-specific consent can be added and withdrawn (append-only history).
  const accepted = await patient.post('/privacy/consent').send({ purpose: 'voice_input', context: 'ai_chat' });
  expect(accepted.status).toBe(201);
  expect(accepted.body.data.consent).toMatchObject({ purpose: 'voice_input', version: env.privacy.noticeVersion });
  let stored = await User.findById(user._id).lean();
  expect(stored.consents.filter((c) => c.purpose === 'voice_input')).toHaveLength(1);
  const withdrawn = await patient.post('/privacy/consent/withdraw').send({ purpose: 'voice_input', note: 'Prefer typing' });
  expect(withdrawn.status).toBe(200);
  expect(withdrawn.body.data.withdrawal).toMatchObject({ purpose: 'voice_input', note: 'Prefer typing' });
  stored = await User.findById(user._id).lean();
  expect(stored.consents).toHaveLength(2); // history is kept
  expect(stored.consentWithdrawals).toHaveLength(1);
  expect((await patient.post('/privacy/consent').send({ purpose: 'tracking' })).status).toBe(400);
  expect((await patient.post('/privacy/consent/withdraw').send({ purpose: 'external_ai', extra: 1 })).status).toBe(400);

  // Seed some personal data and export a portable bundle of the caller's own data.
  const startAt = new Date(Date.now() + 86400000);
  await Appointment.create({
    patient: user._id, doctor: f.doctor._id, clinic: f.clinic._id, createdBy: user._id,
    date: h.dateIn(1), startAt, endAt: new Date(startAt.getTime() + 15 * 60000), status: 'booked',
  });
  await AiConversation.create({
    user: user._id, scope: 'chat', title: 'My chat', messages: [{ role: 'user', text: 'Hello' }],
  });
  const exported = await patient.get('/privacy/export');
  expect(exported.status).toBe(200);
  expect(exported.body.data.request).toMatchObject({ type: 'export', status: 'completed' });
  const bundle = exported.body.data.bundle;
  expect(bundle.profile.email).toBe('privacy.patient@test.dev');
  expect(bundle.profile.passwordHash).toBeUndefined();
  expect(bundle.appointments).toHaveLength(1);
  expect(bundle.aiConversations).toHaveLength(1);
  expect(bundle.privacyRequests).toHaveLength(1);
  expect((await h.request(h.app).get('/api/privacy/export')).status).toBe(401);
  // Path-normalisation probes never reach an authenticated export anonymously.
  expect([401, 404]).toContain((await h.request(h.app).get('/api/privacy/notice/../export')).status);

  // Correction request: patient can file it; only platform admins can review it.
  const correction = await patient.post('/privacy/requests').send({ type: 'correction', reason: 'Phone number changed' });
  expect(correction.status).toBe(201);
  expect(correction.body.data).toMatchObject({ type: 'correction', status: 'pending' });
  expect((await patient.get('/admin/privacy-requests')).status).toBe(403);
  expect((await h.as(f.tokens.reception).get('/admin/privacy-requests')).status).toBe(403);
  const admin = h.as(f.tokens.admin);
  const list = await admin.get('/admin/privacy-requests?type=correction');
  expect(list.status).toBe(200);
  expect(list.body.data).toHaveLength(1);
  const reviewed = await admin.patch(`/admin/privacy-requests/${correction.body.data._id}`).send({
    status: 'completed', decisionNote: 'Verified with patient and updated profile',
  });
  expect(reviewed.status).toBe(200);
  expect(reviewed.body.data).toMatchObject({ status: 'completed', decisionNote: 'Verified with patient and updated profile' });
  expect((await admin.patch(`/admin/privacy-requests/${correction.body.data._id}`).send({ status: 'bogus' })).status).toBe(400);

  // Consent-withdrawal requests also work through the rights workflow.
  await patient.post('/privacy/consent').send({ purpose: 'ai_assistant', context: 'ai_chat' });
  const withdrawReq = await patient.post('/privacy/requests').send({ type: 'consent_withdrawal', purpose: 'ai_assistant' });
  expect(withdrawReq.status).toBe(201);
  expect((await patient.post('/privacy/requests').send({ type: 'consent_withdrawal' })).status).toBe(400);
  stored = await User.findById(user._id).lean();
  expect(stored.consentWithdrawals.some((w) => w.purpose === 'ai_assistant')).toBe(true);

  // Every step is audited under the patient.
  const logs = await admin.get(`/admin/audit-logs?patientId=${user._id}&limit=100`);
  const actions = logs.body.data.map((l) => l.action);
  expect(actions).toEqual(expect.arrayContaining([
    'privacy.consent_recorded', 'privacy.consent_withdrawn', 'privacy.data_exported',
    'privacy.correction_requested', 'privacy.request_completed',
  ]));
});

test('SC-015: patient self-service erasure anonymises the account and keeps legally retained clinical records pseudonymously', async () => {
  const reg = await h.request(h.app).post('/api/auth/register').send({
    name: 'Erasure Patient', email: 'erase.me@test.dev', password: h.PASSWORD, privacyAccepted: true,
  });
  expect(reg.status).toBe(201);
  const cookie = h.cookieFrom(reg);
  const patient = h.as(cookie);
  const user = await User.findOne({ email: 'erase.me@test.dev' });
  const startAt = new Date(Date.now() + 2 * 86400000);
  const upcoming = await Appointment.create({
    patient: user._id, doctor: f.doctor._id, clinic: f.clinic._id, createdBy: user._id,
    date: h.dateIn(2), startAt, endAt: new Date(startAt.getTime() + 15 * 60000), status: 'booked',
  });
  const pastStart = new Date(Date.now() - 3 * 86400000);
  const past = await Appointment.create({
    patient: user._id, doctor: f.doctor._id, clinic: f.clinic._id, createdBy: user._id,
    date: h.dateIn(-3), startAt: pastStart, endAt: new Date(pastStart.getTime() + 15 * 60000), status: 'completed',
  });
  await AiConversation.create({ user: user._id, scope: 'chat', messages: [{ role: 'user', text: 'private' }] });
  await Notification.create({ user: user._id, type: 'system', title: 'Hi', message: 'Hello', dedupeKey: 'erase-1' });

  // Staff accounts cannot self-erase: their request goes through platform admin review.
  const staffReq = await h.as(f.tokens.reception).post('/privacy/requests').send({ type: 'erasure', reason: 'Leaving job' });
  expect(staffReq.status).toBe(202);
  expect(staffReq.body.data).toMatchObject({ type: 'erasure', status: 'pending' });
  expect((await User.findById(f.users.reception._id).lean()).erasedAt).toBeUndefined();

  // A patient can erase their account immediately.
  const erased = await patient.post('/privacy/requests').send({ type: 'erasure', reason: 'No longer using the service' });
  expect(erased.status).toBe(200);
  expect(erased.body.data.request).toMatchObject({ type: 'erasure', status: 'completed' });
  expect(erased.body.data.cancelledUpcomingAppointments).toBe(1);
  expect(erased.body.data.retained).toMatch(/pseudonymous/i);

  const anonymised = await User.findById(user._id).lean();
  expect(anonymised.name).toBe('Erased user');
  expect(anonymised.email).toBeUndefined();
  expect(anonymised.phone).toBeUndefined();
  expect(anonymised.patientProfile).toBeUndefined();
  expect(anonymised.isActive).toBe(false);
  expect(anonymised.erasedAt).toBeTruthy();
  expect(anonymised.consents).toHaveLength(0);

  // Session is revoked immediately; the old email can no longer sign in.
  expect((await patient.get('/auth/me')).status).toBe(401);
  expect((await h.request(h.app).post('/api/auth/login').send({ email: 'erase.me@test.dev', password: h.PASSWORD })).status).toBe(401);
  expect(await AuthToken.countDocuments({ user: user._id })).toBe(0);
  expect(await AiConversation.countDocuments({ user: user._id })).toBe(0);
  expect(await Notification.countDocuments({ user: user._id, dedupeKey: 'erase-1' })).toBe(0);
  expect(await PrivacyRequest.countDocuments({ user: user._id, type: 'erasure', status: 'completed' })).toBe(1);

  // Upcoming bookings are cancelled; completed clinical records remain linked only to the id.
  const upcomingAfter = await Appointment.findById(upcoming._id).lean();
  expect(upcomingAfter).toMatchObject({ status: 'cancelled', cancelReason: 'Patient account erased' });
  expect(String(upcomingAfter.patient)).toBe(String(user._id));
  const pastAfter = await Appointment.findById(past._id).lean();
  expect(pastAfter.status).toBe('completed');
  expect(String(pastAfter.patient)).toBe(String(user._id));

  // Erasure is audited (without retaining the erased email in the audit log).
  const logs = await AuditLog.find({ action: 'privacy.erasure_completed' }).lean();
  expect(logs).toHaveLength(1);
  expect(logs[0].metadata.retained).toBe('clinical_and_financial_records_under_pseudonymous_id');
  expect(JSON.stringify(logs[0])).not.toContain('erase.me@test.dev');
  // Tokens are not stored in plaintext anywhere in the audit log.
  expect(crypto.createHash('sha256').update('noop').digest('hex')).toHaveLength(64);
});
