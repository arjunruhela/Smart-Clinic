const {
  test, before: beforeAll, after: afterAll, beforeEach, afterEach,
} = require('node:test');
const { expect } = require('expect');
const crypto = require('crypto');
const h = require('./helpers');
const User = require('../src/models/User');
const AuthToken = require('../src/models/AuthToken');
const emailService = require('../src/services/emailService');

let sent = [];
const originalSendEmail = emailService.sendEmail;

beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => {
  await h.resetDb();
  sent = [];
  emailService.sendEmail = async (to, subject, text) => {
    sent.push({ to, subject, text });
    return 'sent';
  };
});
afterEach(() => { emailService.sendEmail = originalSendEmail; });

const account = {
  name: 'New Patient', email: 'new@test.dev', password: h.PASSWORD, privacyAccepted: true,
};
const post = (url, body) => h.request(h.app).post(`/api/auth/${url}`).send(body);
const tokenFromEmail = (mail) => {
  const match = /token=([a-f0-9]{64})/i.exec(mail?.text || '');
  return match ? match[1] : null;
};
const sessionCookieHeader = (res) => (res.headers['set-cookie'] || [])
  .find((line) => line.startsWith(`${h.COOKIE_NAME}=`)) || '';

test('registration stores versioned consent, sends a hashed verification token and sets an HttpOnly cookie', async () => {
  const res = await post('register', account);
  expect(res.status).toBe(201);
  expect(res.body.data.user.role).toBe('patient');
  expect(res.body.data.user.passwordHash).toBeUndefined();
  expect(res.body.data.token).toBeUndefined();
  expect(res.body.data.verificationRequired).toBe(true);
  expect(res.body.data.user.emailVerifiedAt).toBeNull();
  // Versioned privacy consent is recorded on the account.
  expect(res.body.data.user.privacyNoticeVersion).toBeTruthy();
  expect(res.body.data.user.consents).toHaveLength(1);
  expect(res.body.data.user.consents[0].purpose).toBe('account_and_care');

  const cookie = sessionCookieHeader(res);
  expect(cookie).toMatch(/HttpOnly/i);
  expect(cookie).toMatch(/SameSite=Lax/i);
  expect(cookie).not.toMatch(/Max-Age=0/);

  // The raw token only exists in the email; the DB stores a SHA-256 hash with a TTL.
  expect(sent).toHaveLength(1);
  expect(sent[0].to).toBe(account.email);
  const raw = tokenFromEmail(sent[0]);
  expect(raw).toBeTruthy();
  const stored = await AuthToken.findOne({ type: 'email_verification' }).lean();
  expect(stored.tokenHash).toBe(crypto.createHash('sha256').update(raw).digest('hex'));
  expect(stored.tokenHash).not.toBe(raw);
  expect(new Date(stored.expiresAt).getTime()).toBeGreaterThan(Date.now() + 50 * 60 * 1000);

  // Verification is single-use.
  const verified = await post('verify-email', { token: raw });
  expect(verified.status).toBe(200);
  expect((await post('verify-email', { token: raw })).status).toBe(400);
  const user = await User.findOne({ email: account.email }).lean();
  expect(user.emailVerifiedAt).toBeTruthy();
  expect(user.emailVerificationRequired).toBe(false);

  // An expired token is rejected and a new resend issues a fresh one.
  const relogin = await post('login', { email: account.email, password: account.password });
  expect(relogin.status).toBe(200);
  const other = { name: 'Second Patient', email: 'second@test.dev', password: h.PASSWORD, privacyAccepted: true };
  const reg2 = await post('register', other);
  expect(reg2.status).toBe(201);
  const raw2 = tokenFromEmail(sent[1]);
  await AuthToken.updateMany({ user: (await User.findOne({ email: other.email }))._id }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
  expect((await post('verify-email', { token: raw2 })).status).toBe(400);
  const resent = await post('resend-verification', { email: other.email });
  expect(resent.status).toBe(200);
  expect(sent).toHaveLength(3);
  const raw3 = tokenFromEmail(sent[2]);
  expect(raw3).not.toBe(raw2);
  expect((await post('verify-email', { token: raw2 })).status).toBe(400);
  expect((await post('verify-email', { token: raw3 })).status).toBe(200);
  // Resend/forgot responses stay generic for unknown emails.
  expect((await post('resend-verification', { email: 'nobody@test.dev' })).status).toBe(200);
  expect((await post('forgot-password', { email: 'nobody@test.dev' })).status).toBe(200);
});

test('rejects missing privacy consent, a self-assigned role, weak password and operator injection', async () => {
  const { privacyAccepted: _drop, ...withoutConsent } = account;
  expect((await post('register', withoutConsent)).status).toBe(400);
  expect((await post('register', { ...account, role: 'admin' })).status).toBe(400);
  expect((await post('register', { ...account, password: 'short' })).status).toBe(400);
  expect((await post('login', { email: { $ne: null }, password: 'x' })).status).toBe(400);
  expect((await h.request(h.app).post('/api/organizations/register').send({})).status).toBe(400);
});

test('rejects duplicate email and wrong password', async () => {
  await post('register', account);
  expect((await post('register', account)).status).toBe(409);
  expect((await post('login', { email: account.email, password: 'Wrong123!' })).status).toBe(401);
});

test('forgot/reset password uses a single-use hashed token, revokes sessions and allows a new login', async () => {
  const reg = await post('register', account);
  const oldCookie = h.cookieFrom(reg);
  expect((await h.as(oldCookie).get('/auth/me')).status).toBe(200);

  const forgot = await post('forgot-password', { email: account.email });
  expect(forgot.status).toBe(200);
  const raw = tokenFromEmail(sent[sent.length - 1]);
  expect(raw).toBeTruthy();
  const stored = await AuthToken.findOne({ type: 'password_reset' }).lean();
  expect(stored.tokenHash).toBe(crypto.createHash('sha256').update(raw).digest('hex'));
  expect(stored.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 31 * 60 * 1000);

  const reset = await post('reset-password', { token: raw, newPassword: 'NewPassw0rd!' });
  expect(reset.status).toBe(200);
  // Token is single-use and old sessions are revoked.
  expect((await post('reset-password', { token: raw, newPassword: 'Another0ne!' })).status).toBe(400);
  expect((await h.as(oldCookie).get('/auth/me')).status).toBe(401);
  expect((await post('login', { email: account.email, password: account.password })).status).toBe(401);
  expect((await post('login', { email: account.email, password: 'NewPassw0rd!' })).status).toBe(200);
});

test('logout invalidates the session cookie and changing password rotates the session', async () => {
  const reg = await post('register', account);
  const { token: _none, ...registerData } = reg.body.data;
  void registerData;
  const cookie = h.cookieFrom(reg);
  expect((await h.as(cookie).get('/auth/me')).status).toBe(200);
  const logout = await h.as(cookie).post('/auth/logout');
  expect(logout.status).toBe(200);
  expect(sessionCookieHeader(logout)).toMatch(/smartclinic_session=;/);
  expect((await h.as(cookie).get('/auth/me')).status).toBe(401);

  const login = await post('login', { email: account.email, password: account.password });
  const firstCookie = h.cookieFrom(login);
  const changed = await h.as(firstCookie).patch('/auth/password').send({
    currentPassword: account.password, newPassword: 'Changed0ne!',
  });
  expect(changed.status).toBe(200);
  expect(changed.body.data.token).toBeUndefined();
  const rotated = h.cookieFrom(changed);
  expect(rotated).toBeTruthy();
  expect((await h.as(firstCookie).get('/auth/me')).status).toBe(401);
  expect((await h.as(rotated).get('/auth/me')).status).toBe(200);
});

test('email change requires the password and confirmation from the new address', async () => {
  const reg = await post('register', account);
  const cookie = h.cookieFrom(reg);
  const existing = await User.create({
    name: 'Existing', email: 'taken@test.dev', role: 'patient',
    passwordHash: await require('bcrypt').hash(h.PASSWORD, 4),
  });
  expect(existing.email).toBe('taken@test.dev');

  expect((await h.as(cookie).patch('/auth/email').send({
    newEmail: 'changed@test.dev', password: 'Wrong123!',
  })).status).toBe(400);
  expect((await h.as(cookie).patch('/auth/email').send({
    newEmail: 'taken@test.dev', password: account.password,
  })).status).toBe(409);

  const requested = await h.as(cookie).patch('/auth/email').send({
    newEmail: 'changed@test.dev', password: account.password,
  });
  expect(requested.status).toBe(200);
  expect(requested.body.data.pendingEmail).toBe('changed@test.dev');
  const mail = sent.find((m) => m.to === 'changed@test.dev');
  expect(mail).toBeTruthy();
  const raw = tokenFromEmail(mail);
  const stored = await AuthToken.findOne({ type: 'email_change' }).lean();
  expect(stored.tokenHash).toBe(crypto.createHash('sha256').update(raw).digest('hex'));
  expect(stored.email).toBe('changed@test.dev');

  const confirmed = await post('verify-email-change', { token: raw });
  expect(confirmed.status).toBe(200);
  expect((await post('verify-email-change', { token: raw })).status).toBe(400);
  // Changing the sign-in identity revokes existing sessions.
  expect((await h.as(cookie).get('/auth/me')).status).toBe(401);
  expect((await post('login', { email: account.email, password: account.password })).status).toBe(401);
  expect((await post('login', { email: 'changed@test.dev', password: account.password })).status).toBe(200);
});

test('cookie-authenticated mutations enforce same-origin and Bearer clients can opt in explicitly', async () => {
  const reg = await post('register', account);
  const cookie = h.cookieFrom(reg);

  // No Origin/Referer on a cookie-authenticated POST is rejected.
  const noOrigin = await h.request(h.app).post('/api/auth/logout')
    .set('Cookie', `${h.COOKIE_NAME}=${encodeURIComponent(cookie)}`);
  expect(noOrigin.status).toBe(403);
  expect(noOrigin.body.error.code).toBe('CSRF_ORIGIN_MISSING');
  // A cross-site Origin is rejected.
  const evil = await h.request(h.app).post('/api/auth/logout')
    .set('Cookie', `${h.COOKIE_NAME}=${encodeURIComponent(cookie)}`)
    .set('Origin', 'https://evil.example');
  expect(evil.status).toBe(403);
  expect(evil.body.error.code).toBe('CSRF_ORIGIN_MISMATCH');
  // Same-origin succeeds.
  const okSameOrigin = await h.as(cookie).post('/auth/logout');
  expect(okSameOrigin.status).toBe(200);

  // Non-browser clients may explicitly request a Bearer token.
  const bearerLogin = await h.request(h.app).post('/api/auth/login')
    .set('X-Auth-Mode', 'bearer')
    .send({ email: account.email, password: account.password });
  expect(bearerLogin.status).toBe(200);
  expect(bearerLogin.body.data.token).toBeTruthy();
  expect(sessionCookieHeader(bearerLogin)).toBe('');
  const token = bearerLogin.body.data.token;
  expect((await h.request(h.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  // Bearer-authenticated mutations do not rely on cookies, so no Origin is required.
  expect((await h.request(h.app).post('/api/auth/logout').set('Authorization', `Bearer ${token}`)).status).toBe(200);
  expect((await h.request(h.app).get('/api/auth/me').set('Authorization', `Bearer ${token}`)).status).toBe(401);
});
