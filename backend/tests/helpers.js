process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-secret-that-is-long-enough-for-hs256-signing';
process.env.BCRYPT_ROUNDS = '4';
// Pin the reminder lead time so a developer's local .env cannot change test expectations.
process.env.REMINDER_LEAD_MINUTES = '60';
process.env.RAZORPAY_KEY_ID = '';
process.env.RAZORPAY_KEY_SECRET = '';
process.env.RAZORPAY_WEBHOOK_SECRET = '';
process.env.VAPID_PUBLIC_KEY = '';
process.env.VAPID_PRIVATE_KEY = '';
// AI always runs in deterministic rules mode during tests; no external provider is called.
process.env.AI_PROVIDER = 'rules';
process.env.AI_API_KEY = '';
process.env.AI_BASE_URL = '';
process.env.AI_MODEL = '';
process.env.AI_VOICE_PROVIDER = 'browser';

const { MongoMemoryServer } = require('mongodb-memory-server');
const mongoose = require('mongoose');
const bcrypt = require('bcrypt');
const request = require('supertest');
const app = require('../src/app');
const { connectDB, disconnectDB } = require('../src/config/db');
const User = require('../src/models/User');
const Clinic = require('../src/models/Clinic');
const Doctor = require('../src/models/Doctor');
const DoctorAvailability = require('../src/models/DoctorAvailability');
const time = require('../src/utils/time');

const PASSWORD = 'Passw0rd!';
let server;

async function startDb() {
  server = await MongoMemoryServer.create();
  await connectDB(server.getUri());
}

async function stopDb() {
  await disconnectDB();
  await server.stop();
}

const resetDb = async () => {
  const models = Object.values(mongoose.models);
  // Make sure unique / geo indexes exist before tests exercise them.
  await Promise.all(models.map((m) => m.init()));
  await Promise.all(models.map((m) => m.deleteMany({})));
};

const COOKIE_NAME = 'smartclinic_session';

function cookieFrom(res) {
  const header = res.headers['set-cookie'];
  const list = Array.isArray(header) ? header : header ? [header] : [];
  const found = list.find((line) => line.startsWith(`${COOKIE_NAME}=`));
  if (!found) return null;
  return decodeURIComponent(found.slice(COOKIE_NAME.length + 1).split(';')[0]);
}

async function login(email, password = PASSWORD) {
  const res = await request(app).post('/api/auth/login').send({ email, password });
  if (res.status !== 200) throw new Error(`Test login failed for ${email}: ${res.status}`);
  return cookieFrom(res) || res.body?.data?.token;
}

// Returns a tiny request client bound to one user's session cookie. A same-origin Origin
// header is sent on every request, mirroring browser behaviour for cookie CSRF checks.
const as = (token) => Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map(
  (method) => [
    method,
    (url) => request(app)[method](`/api${url}`)
      .set('Cookie', `${COOKIE_NAME}=${encodeURIComponent(token)}`)
      .set('Origin', 'http://localhost:5173'),
  ],
));

const dateIn = (days) => time.localDate(new Date(Date.now() + days * 86400000), 330);
const at = (date, hhmm) => time.zonedToUtc(date, time.toMinutes(hhmm), 330).toISOString();

async function fixtures() {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const clinic = await Clinic.create({ name: 'Test Clinic', address: 'Test Street', phone: '0000000000', timezone: 'Asia/Kolkata' });
  const make = (name, role, extra) => User.create({ name, email: `${name}@test.dev`, role, passwordHash, ...extra });
  const [admin, reception, asha, ravi, docUser, otherUser] = [
    await make('admin', 'admin'), await make('reception', 'receptionist', { clinic: clinic._id }),
    await make('asha', 'patient'), await make('ravi', 'patient'), await make('doc', 'doctor'), await make('other', 'doctor'),
  ];
  const doctor = await Doctor.create({ user: docUser._id, clinic: clinic._id, specialization: 'General', consultationFee: 500 });
  await Doctor.create({ user: otherUser._id, clinic: clinic._id, specialization: 'General', consultationFee: 700 });
  await DoctorAvailability.insertMany([0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => (
    { doctor: doctor._id, kind: 'weekly', dayOfWeek, startTime: '00:00', endTime: '23:45', slotMinutes: 15 }
  )));
  const tokens = {};
  for (const name of ['admin', 'reception', 'asha', 'ravi', 'doc', 'other']) tokens[name] = await login(`${name}@test.dev`);
  return { clinic, doctor, users: { admin, reception, asha, ravi }, tokens };
}

// Creates an approved (or pending/rejected) organization with an org admin, a receptionist and
// optionally doctors with weekly availability. Used by the multi-organization tests.
async function makeOrg({
  name, city = 'Mumbai', address = '1 Main Road', lat, lng, type = 'clinic',
  specializations = [], utcOffsetMinutes = 330, timezone, approvalStatus = 'approved', doctors = [],
} = {}) {
  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const prefix = name.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 12);
  const clinic = await Clinic.create({
    name,
    address,
    phone: '0000000000',
    city,
    type,
    specializations,
    utcOffsetMinutes,
    // Only set an explicit IANA zone when requested; otherwise the legacy offset is used,
    // mirroring clinics that predate the timezone field.
    ...(timezone ? { timezone } : {}),
    approvalStatus,
    ...(lat !== undefined && { location: { type: 'Point', coordinates: [lng, lat] } }),
  });
  const make = (suffix, role, extra = {}) => User.create({
    name: `${prefix}-${suffix}`, email: `${prefix}-${suffix}@test.dev`, role, passwordHash, ...extra,
  });
  const orgAdmin = await make('orgadmin', 'org_admin', { clinic: clinic._id });
  const reception = await make('reception', 'receptionist', { clinic: clinic._id });
  clinic.owner = orgAdmin._id;
  await clinic.save();
  const doctorList = [];
  for (const spec of doctors) {
    const profile = typeof spec === 'string' ? { specialization: spec } : spec;
    const docUser = await make(`doc${doctorList.length}`, 'doctor', { clinic: clinic._id });
    const doctor = await Doctor.create({ user: docUser._id, clinic: clinic._id, ...profile });
    await DoctorAvailability.insertMany([0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({
      doctor: doctor._id, kind: 'weekly', dayOfWeek, startTime: '09:00', endTime: '13:00', slotMinutes: 15,
    })));
    doctorList.push({ doctor, user: docUser, token: await login(docUser.email) });
  }
  return {
    clinic,
    orgAdmin,
    reception,
    doctors: doctorList,
    tokens: { orgAdmin: await login(orgAdmin.email), reception: await login(reception.email) },
  };
}

module.exports = {
  app, request, PASSWORD, COOKIE_NAME, startDb, stopDb, resetDb, fixtures, makeOrg, as, login, cookieFrom, dateIn, at,
};
