// Fictional demo data only. Wipes the database, so it refuses to run in production.
const bcrypt = require('bcrypt');
const env = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const time = require('../utils/time');
const User = require('../models/User');
const Clinic = require('../models/Clinic');
const Doctor = require('../models/Doctor');
const DoctorAvailability = require('../models/DoctorAvailability');
const Appointment = require('../models/Appointment');
const Consultation = require('../models/Consultation');
const Prescription = require('../models/Prescription');
const Notification = require('../models/Notification');
const Waitlist = require('../models/Waitlist');
const AuditLog = require('../models/AuditLog');
const Invoice = require('../models/Invoice');
const Payment = require('../models/Payment');
const AppointmentReminder = require('../models/AppointmentReminder');
const PushSubscription = require('../models/PushSubscription');
const Counter = require('../models/Counter');
const billing = require('../services/billingService');
const { scheduleReminder } = require('../services/reminderJob');

const MIN = time.MINUTE;
const OFFSET = 330;
const EMAIL_DOMAIN = 'smartclinic.test';
const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

/* ------------------------------- static data ------------------------------- */

const PATIENT_DEFS = [
  ['Asha Sample', 'asha', { gender: 'female', bloodGroup: 'B+', dateOfBirth: new Date('1992-04-18'), allergies: ['Penicillin'], emergencyContact: { name: 'Rohan Sample', phone: '+91 90000 00002' } }],
  ['Rahul Sample', 'rahul', { gender: 'male', bloodGroup: 'O+', dateOfBirth: new Date('1988-11-02') }],
  ['Meera Sample', 'meera', { gender: 'female', bloodGroup: 'A+', dateOfBirth: new Date('1996-07-25') }],
  ['Vikram Sample', 'vikram', { gender: 'male', bloodGroup: 'AB+', dateOfBirth: new Date('1979-02-11'), allergies: ['Sulfa drugs'] }],
  ['Priya Sample', 'priya', { gender: 'female', bloodGroup: 'O-', dateOfBirth: new Date('1990-09-30') }],
  ['Karan Sample', 'karan', { gender: 'male', bloodGroup: 'B-', dateOfBirth: new Date('1985-06-14') }],
  ['Sneha Sample', 'sneha', { gender: 'female', bloodGroup: 'A-', dateOfBirth: new Date('1999-01-22') }],
  ['Imran Sample', 'imran', { gender: 'male', bloodGroup: 'O+', dateOfBirth: new Date('1974-12-05'), emergencyContact: { name: 'Sara Sample', phone: '+91 90000 00008' } }],
];

const REASONS = [
  'Fever and sore throat', 'Routine check-up', 'Follow-up visit', 'Skin rash and itching',
  'Blood pressure review', 'Child vaccination review', 'Persistent headache', 'Stomach upset',
  'Allergy consultation', 'Annual health screening', 'Knee pain', 'Back pain', 'Seasonal cough and cold',
];

const DIAGNOSES = [
  { diagnosis: 'Viral upper respiratory infection', symptoms: 'Sore throat, mild fever, runny nose for 2 days', notes: 'Hydration, rest and symptomatic relief advised. Return if fever persists beyond three days.' },
  { diagnosis: 'Seasonal allergic rhinitis', symptoms: 'Sneezing, itchy eyes and nasal congestion', notes: 'Avoid dust exposure. Antihistamine started; review in one week if symptoms continue.' },
  { diagnosis: 'Essential hypertension — controlled', symptoms: 'Routine blood pressure review, no complaints', notes: 'Home blood pressure log reviewed. Continue current medication and reduce added salt.' },
  { diagnosis: 'Acute gastritis', symptoms: 'Upper abdominal discomfort and acidity after meals', notes: 'Small frequent meals, avoid spicy food and late dinners. Reassess in five days.' },
  { diagnosis: 'Contact dermatitis', symptoms: 'Localised itchy rash after using a new soap', notes: 'Stop the suspected irritant, use a gentle moisturiser. Topical cream advised for one week.' },
  { diagnosis: 'Migraine without aura', symptoms: 'One-sided throbbing headache with light sensitivity', notes: 'Maintain a regular sleep schedule and hydration. Track triggers in a headache diary.' },
  { diagnosis: 'Vitamin D deficiency', symptoms: 'Fatigue and mild muscle aches', notes: 'Supplement started. Morning sunlight exposure and repeat test after eight weeks.' },
  { diagnosis: 'Routine child wellness visit', symptoms: 'No acute complaints; growth review', notes: 'Growth chart on track. Age-appropriate diet and playtime discussed with parents.' },
  { diagnosis: 'Osteoarthritis of the knee', symptoms: 'Knee stiffness and pain while climbing stairs', notes: 'Quadriceps strengthening exercises, weight management and short-term pain relief advised.' },
  { diagnosis: 'Tension-type headache', symptoms: 'Band-like headache across the forehead after long screen hours', notes: 'Screen breaks, posture correction and adequate sleep recommended.' },
];

const MEDICINES = [
  { name: 'Paracetamol 500 mg', dosage: '1 tablet', frequency: 'Thrice daily', durationDays: 3, instructions: 'After food' },
  { name: 'Cetirizine 10 mg', dosage: '1 tablet', frequency: 'Once at night', durationDays: 5, instructions: 'May cause drowsiness' },
  { name: 'Pantoprazole 40 mg', dosage: '1 tablet', frequency: 'Once daily', durationDays: 7, instructions: 'Before breakfast' },
  { name: 'Amoxicillin 500 mg', dosage: '1 capsule', frequency: 'Thrice daily', durationDays: 5, instructions: 'Complete the full course' },
  { name: 'Amlodipine 5 mg', dosage: '1 tablet', frequency: 'Once daily', durationDays: 30, instructions: 'Morning, with or without food' },
  { name: 'Cholecalciferol 60,000 IU', dosage: '1 sachet', frequency: 'Once weekly', durationDays: 56, instructions: 'With milk after breakfast' },
  { name: 'Hydrocortisone 1% cream', dosage: 'Thin layer', frequency: 'Twice daily', durationDays: 7, instructions: 'Apply on affected area only' },
  { name: 'ORS sachet', dosage: '1 sachet in 1 L water', frequency: 'As needed', durationDays: 3, instructions: 'Sip through the day' },
  { name: 'Ibuprofen 400 mg', dosage: '1 tablet', frequency: 'Twice daily', durationDays: 5, instructions: 'After meals only' },
  { name: 'Multivitamin capsule', dosage: '1 capsule', frequency: 'Once daily', durationDays: 30, instructions: 'After breakfast' },
];

const ADVICE = [
  'Drink plenty of fluids and rest well. Return if symptoms worsen.',
  'Keep a symptom diary and follow up in one week if there is no improvement.',
  'Avoid known triggers and complete the prescribed course.',
  'Continue regular meals, light exercise and adequate sleep.',
];

const EXTRA_CHARGES = [
  { kind: 'diagnostic', description: 'Complete blood count (CBC)', unitPrice: 350 },
  { kind: 'diagnostic', description: 'Chest X-ray', unitPrice: 600 },
  { kind: 'diagnostic', description: 'ECG', unitPrice: 300 },
  { kind: 'diagnostic', description: 'Lipid profile', unitPrice: 800 },
  { kind: 'diagnostic', description: 'Blood sugar (fasting)', unitPrice: 150 },
  { kind: 'service', description: 'Dressing and wound care', unitPrice: 250 },
  { kind: 'service', description: 'Nebulisation', unitPrice: 200 },
  { kind: 'medicine', description: 'Paracetamol 500 mg (strip of 10)', unitPrice: 120 },
  { kind: 'medicine', description: 'Cetirizine 10 mg (strip of 10)', unitPrice: 90 },
  { kind: 'medicine', description: 'Pantoprazole 40 mg (strip of 10)', unitPrice: 160 },
];

// Registered organizations. The first one is the original single-clinic demo, upgraded to a hospital.
const ORG_DEFS = [
  {
    key: 'sunrise',
    name: 'Sunrise Multispeciality Clinic',
    type: 'hospital',
    description: 'Multi-speciality hospital with experienced consultants, 24x7 emergency care, in-house pharmacy and laboratory.',
    address: '12 Example Road, Fort', city: 'Mumbai', state: 'Maharashtra', pincode: '400001',
    phone: '+91 22 4000 1000', email: 'care@sunrise.example', website: 'https://sunrise.example',
    registrationNumber: 'MH-HOSP-2026-001', emergencyPhone: '+91 98200 10000',
    services: ['Emergency', 'Pharmacy', 'Laboratory', 'Radiology', 'In-patient care'],
    timings: 'Mon–Sat 8:00 AM – 8:00 PM · Emergency 24x7',
    specializations: ['General Medicine', 'Dermatology', 'Cardiology', 'Pediatrics'],
    lat: 18.9388, lng: 72.8354, approvalStatus: 'approved', utcOffsetMinutes: 330,
    orgAdmin: { name: 'Ayesha Khan', email: 'ayesha' },
    reception: { name: 'Riya Reception', email: 'reception' },
    pastDays: 13, aheadDays: 12, pastVisitsPerDay: [1, 3], upcomingVisitsPerDay: [1, 3],
    doctors: [
      {
        name: 'Dr. Kabir Rao', email: 'kabir', specialization: 'General Medicine',
        qualifications: 'MBBS, MD — Internal Medicine', room: '101',
        bio: 'Friendly primary-care physician focused on preventive care, fever, diabetes and everyday health concerns.',
        fee: 600, experience: 12, regNo: 'MCI-2026-1001', languages: ['English', 'Hindi', 'Marathi'],
        windows: [['09:00', '13:00', 15], ['14:00', '17:30', 15]], leaves: [[9, 9, 'Medical conference']],
      },
      {
        name: 'Dr. Nisha Verma', email: 'nisha', specialization: 'Dermatology',
        qualifications: 'MBBS, MD — Dermatology', room: '205',
        bio: 'Skin, hair and nail specialist with a gentle approach to acne, allergies and long-term skin health.',
        fee: 800, experience: 9, regNo: 'MCI-2026-1002', languages: ['English', 'Hindi'],
        windows: [['10:00', '13:30', 20], ['15:00', '17:30', 20]], leaves: [[5, 6, 'Family leave']],
      },
      {
        name: 'Dr. Arjun Mehta', email: 'arjun', specialization: 'Cardiology',
        qualifications: 'MBBS, MD, DM — Cardiology', room: '302',
        bio: 'Heart specialist helping patients manage blood pressure, cholesterol and recovery after cardiac events.',
        fee: 1000, experience: 15, regNo: 'MCI-2026-1003', languages: ['English', 'Hindi', 'Gujarati'],
        windows: [['09:30', '12:30', 30], ['14:00', '16:30', 30]], leaves: [[-5, -4, 'Cardiology summit']],
      },
      {
        name: 'Dr. Sana Khan', email: 'sana', specialization: 'Pediatrics',
        qualifications: 'MBBS, DCH', room: '108',
        bio: 'Child health specialist for newborn checks, vaccinations, growth reviews and childhood illnesses.',
        fee: 700, experience: 10, regNo: 'MCI-2026-1004', languages: ['English', 'Hindi', 'Urdu'],
        windows: [['09:00', '12:30', 15], ['14:30', '17:00', 15]], leaves: [],
      },
    ],
  },
  {
    key: 'lakeside',
    name: 'Lakeside Multispeciality Hospital',
    type: 'hospital',
    description: 'Cardiac, neuro and orthopaedic centre of excellence with a 24x7 emergency department and rehabilitation services.',
    address: '7 Riverside Road, Koregaon Park', city: 'Pune', state: 'Maharashtra', pincode: '411001',
    phone: '+91 20 4000 2000', email: 'hello@lakeside.example', website: 'https://lakeside.example',
    registrationNumber: 'MH-HOSP-2026-002', emergencyPhone: '+91 98220 20000',
    services: ['Emergency', 'Cardiology', 'Neuro-rehabilitation', 'Pharmacy', 'Laboratory'],
    timings: 'Mon–Sun 24x7',
    specializations: ['Cardiology', 'Neurology', 'Orthopaedics'],
    lat: 18.5362, lng: 73.8939, approvalStatus: 'approved', utcOffsetMinutes: 330,
    orgAdmin: { name: 'Rohit Deshmukh', email: 'rohit' },
    reception: { name: 'Pooja Patil', email: 'pooja' },
    pastDays: 8, aheadDays: 8, pastVisitsPerDay: [1, 2], upcomingVisitsPerDay: [1, 2],
    doctors: [
      {
        name: 'Dr. Ananya Iyer', email: 'ananya', specialization: 'Cardiology',
        qualifications: 'MBBS, MD, DM — Cardiology', room: '410',
        bio: 'Interventional cardiologist with a special interest in preventive heart care and hypertension management.',
        fee: 1100, experience: 14, regNo: 'MCI-2026-2001', languages: ['English', 'Hindi', 'Marathi', 'Tamil'],
        windows: [['09:00', '13:00', 20], ['15:00', '18:00', 20]], leaves: [[3, 3, 'Cardiology CME programme']],
      },
      {
        name: 'Dr. Dev Malhotra', email: 'dev', specialization: 'Neurology',
        qualifications: 'MBBS, MD, DM — Neurology', room: '415',
        bio: 'Neurologist treating migraine, epilepsy, stroke recovery and nerve-related conditions.',
        fee: 1200, experience: 11, regNo: 'MCI-2026-2002', languages: ['English', 'Hindi', 'Punjabi'],
        windows: [['10:00', '13:00', 20], ['14:30', '17:30', 20]], leaves: [],
      },
      {
        name: 'Dr. Farhan Qureshi', email: 'farhan', specialization: 'Orthopaedics',
        qualifications: 'MBBS, MS — Orthopaedics', room: '210',
        bio: 'Orthopaedic surgeon focused on sports injuries, joint pain and minimally invasive procedures.',
        fee: 800, experience: 9, regNo: 'MCI-2026-2003', languages: ['English', 'Hindi', 'Urdu'],
        windows: [['09:00', '12:00', 15], ['15:00', '18:00', 15]], leaves: [[6, 8, 'Sports medicine workshop']],
      },
    ],
  },
  {
    key: 'citycare',
    name: 'City Care Clinic',
    type: 'clinic',
    description: 'Neighbourhood family clinic offering general medicine, skin care, vaccinations and basic diagnostics.',
    address: '22 Station Road, Naupada', city: 'Thane', state: 'Maharashtra', pincode: '400601',
    phone: '+91 22 4000 3000', email: 'frontdesk@citycare.example', website: 'https://citycare.example',
    registrationNumber: 'MH-CLIN-2026-003',
    services: ['Outpatient consultation', 'Vaccination', 'Dressings', 'Basic diagnostics'],
    timings: 'Mon–Sat 9:00 AM – 6:30 PM',
    specializations: ['General Medicine', 'Dermatology'],
    lat: 19.2015, lng: 72.9747, approvalStatus: 'approved', utcOffsetMinutes: 330,
    orgAdmin: { name: 'Neha Kulkarni', email: 'neha' },
    reception: { name: 'Manish Gupta', email: 'manish' },
    pastDays: 8, aheadDays: 8, pastVisitsPerDay: [1, 2], upcomingVisitsPerDay: [1, 2],
    doctors: [
      {
        name: 'Dr. Ritu Shah', email: 'ritu', specialization: 'General Medicine',
        qualifications: 'MBBS, MD — General Medicine', room: '1',
        bio: 'Family physician for fever, infections, diabetes and routine health checks for all ages.',
        fee: 450, experience: 8, regNo: 'MCI-2026-3001', languages: ['English', 'Hindi', 'Gujarati'],
        windows: [['09:30', '13:00', 15], ['16:00', '18:30', 15]], leaves: [],
      },
      {
        name: 'Dr. Sameer Joshi', email: 'sameer', specialization: 'Dermatology',
        qualifications: 'MBBS, DDVL', room: '2',
        bio: 'Dermatologist for acne, hair fall, pigmentation and allergy-related skin concerns.',
        fee: 650, experience: 6, regNo: 'MCI-2026-3002', languages: ['English', 'Hindi', 'Marathi'],
        windows: [['10:00', '13:00', 15], ['16:00', '19:00', 15]], leaves: [[2, 2, 'Dermatology conference']],
      },
    ],
  },
  {
    key: 'newlife',
    name: 'NewLife Wellness Centre',
    type: 'specialty_center',
    description: 'Preventive health checks, physiotherapy and nutrition counselling. Awaiting platform approval.',
    address: 'Plot 5, Palm Beach Road, Vashi', city: 'Navi Mumbai', state: 'Maharashtra', pincode: '400703',
    phone: '+91 22 4000 4000', email: 'hello@newlife.example', website: 'https://newlife.example',
    registrationNumber: 'MH-SPEC-2026-004',
    services: ['Preventive health checks', 'Nutrition counselling', 'Physiotherapy'],
    timings: 'Mon–Sat 8:00 AM – 8:00 PM',
    specializations: ['Physiotherapy', 'Nutrition'],
    lat: 19.0771, lng: 72.9986, approvalStatus: 'pending', utcOffsetMinutes: 330,
    orgAdmin: { name: 'Kunal Mehta', email: 'kunal' },
    pastDays: 0, aheadDays: 0, doctors: [],
  },
  {
    key: 'quickcure',
    name: 'QuickCure Diagnostics',
    type: 'diagnostic_center',
    description: 'Pathology and imaging centre. Registration was rejected because the documents were incomplete.',
    address: 'Near Sitabuldi Square', city: 'Nagpur', state: 'Maharashtra', pincode: '440001',
    phone: '+91 712 400 5000', email: 'desk@quickcure.example',
    registrationNumber: 'MH-DIAG-2026-005',
    services: ['Pathology', 'Radiology', 'Home sample collection'],
    timings: 'Mon–Sun 7:00 AM – 9:00 PM',
    specializations: ['Pathology', 'Radiology'],
    lat: 21.1458, lng: 79.0882, approvalStatus: 'rejected', utcOffsetMinutes: 330,
    rejectionReason: 'The registration certificate number could not be verified. Please re-apply with a clear copy of the certificate.',
    orgAdmin: { name: 'Suresh Nair', email: 'suresh' },
    pastDays: 0, aheadDays: 0, doctors: [],
  },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

async function seed() {
  if (env.nodeEnv === 'production') throw new Error('Refusing to seed a production database');
  const password = process.env.SEED_PASSWORD;
  if (!password || password.length < 8) throw new Error('Set SEED_PASSWORD (8+ characters) in .env');
  await connectDB(env.mongoUri);
  await Promise.all([
    User, Clinic, Doctor, DoctorAvailability, Appointment, Consultation, Prescription, Notification,
    Waitlist, AuditLog, Invoice, Payment, AppointmentReminder, PushSubscription, Counter,
  ].map((m) => m.deleteMany({})));

  const rng = mulberry32(0x5eed2026);
  const pick = (list) => list[Math.floor(rng() * list.length)];
  const passwordHash = await bcrypt.hash(password, env.bcryptRounds);
  const now = new Date();
  const today = time.localDate(now, OFFSET);
  const shift = (n) => addDays(today, n);
  const makeUser = (name, local, role, extra = {}) => User.create({
    name, email: `${local}@${EMAIL_DOMAIN}`, role, passwordHash, ...extra,
  });

  /* -------------------------- platform users + patients -------------------------- */

  const admin = await makeUser('Aarav Admin', 'admin', 'admin');

  const patients = [];
  for (const [index, [name, local, patientProfile]] of PATIENT_DEFS.entries()) {
    patients.push(await makeUser(name, local, 'patient', {
      phone: `+91 90000 0000${index + 1}`, patientProfile,
    }));
  }

  /* ------------------------------ organizations ------------------------------ */

  const orgs = [];
  for (const def of ORG_DEFS) {
    const isOpenForBusiness = def.approvalStatus === 'approved';
    const clinic = await Clinic.create({
      name: def.name, type: def.type, description: def.description, address: def.address,
      city: def.city, state: def.state, pincode: def.pincode, phone: def.phone, email: def.email,
      website: def.website, registrationNumber: def.registrationNumber, emergencyPhone: def.emergencyPhone,
      services: def.services, timings: def.timings, specializations: def.specializations,
      location: { type: 'Point', coordinates: [def.lng, def.lat] },
      utcOffsetMinutes: def.utcOffsetMinutes ?? OFFSET,
      approvalStatus: def.approvalStatus, isActive: true,
      ...(def.approvalStatus === 'rejected' && {
        rejectionReason: def.rejectionReason, reviewedBy: admin._id, reviewedAt: new Date(now.getTime() - 2 * 86400000),
      }),
      ...(isOpenForBusiness && { reviewedBy: admin._id, reviewedAt: new Date(now.getTime() - 20 * 86400000) }),
    });
    const orgAdmin = await makeUser(def.orgAdmin.name, def.orgAdmin.email, 'org_admin', { clinic: clinic._id });
    clinic.owner = orgAdmin._id;
    await clinic.save();

    let reception = null;
    if (def.reception) {
      reception = await makeUser(def.reception.name, def.reception.email, 'receptionist', { clinic: clinic._id });
    }

    const doctorEntries = [];
    if (isOpenForBusiness) {
      for (const dd of def.doctors) {
        const user = await makeUser(dd.name, dd.email, 'doctor', { clinic: clinic._id });
        const doctor = await Doctor.create({
          user: user._id, clinic: clinic._id, specialization: dd.specialization,
          qualifications: dd.qualifications, room: dd.room, bio: dd.bio,
          consultationFee: dd.fee, experienceYears: dd.experience, registrationNo: dd.regNo, languages: dd.languages,
        });
        const windows = [];
        for (const dayOfWeek of [1, 2, 3, 4, 5, 6]) {
          for (const [startTime, endTime, slotMinutes] of dd.windows) {
            windows.push({ doctor: doctor._id, kind: 'weekly', dayOfWeek, startTime, endTime, slotMinutes });
          }
        }
        await DoctorAvailability.insertMany(windows);
        for (const [from, to, reason] of dd.leaves) {
          await DoctorAvailability.create({
            doctor: doctor._id, kind: 'leave', startDate: shift(from), endDate: shift(to), reason,
          });
        }
        doctorEntries.push({ user, doctor, def: dd });
      }
    }

    orgs.push({ def, clinic, orgAdmin, reception, doctors: doctorEntries });
  }

  /* ------------------------------ activity helpers ------------------------------ */

  const slotsForDoctor = (entry, date) => {
    if (time.dayOfWeek(date) === 0) return [];
    const slots = [];
    for (const [start, end, step] of entry.def.windows) {
      for (let m = time.toMinutes(start); m + step <= time.toMinutes(end); m += step) {
        const startAt = time.zonedToUtc(date, m, OFFSET);
        slots.push({ startAt, endAt: new Date(startAt.getTime() + step * MIN) });
      }
    }
    return slots;
  };
  const isOnLeave = (entry, date) =>
    entry.def.leaves.some(([from, to]) => date >= shift(from) && date <= shift(to));

  const methodFor = () => {
    const r = rng();
    if (r < 0.4) return 'cash';
    if (r < 0.65) return 'upi';
    if (r < 0.82) return 'card';
    if (r < 0.92) return 'netbanking';
    return 'wallet';
  };

  let invoiceCount = 0;
  let paymentCount = 0;
  let reminderCount = 0;

  async function seedInvoiceForVisit(org, appointment, entry, issuedAt) {
    const items = [{
      kind: 'consultation', description: `Consultation - ${entry.def.specialization}`,
      quantity: 1, unitPrice: entry.def.fee,
    }];
    if (rng() < 0.45) {
      const extra = pick(EXTRA_CHARGES);
      items.push({ ...extra, quantity: 1 });
    }
    if (rng() < 0.25) {
      const extra = pick(EXTRA_CHARGES.filter((charge) => charge.kind === 'medicine'));
      items.push({ ...extra, quantity: 1 });
    }
    const discountRoll = rng();
    const discountType = discountRoll < 0.2 ? 'percent' : 'amount';
    const discountValue = discountRoll < 0.2 ? 10 : (discountRoll < 0.35 ? pick([50, 100]) : 0);
    const taxRate = rng() < 0.25 ? 5 : 0;

    const invoice = await billing.createInvoiceRecord({
      appointment, doctor: entry.doctor, actorId: org.reception?._id ?? org.orgAdmin._id,
      items, discountType, discountValue, taxRate,
    });
    const finalizedAt = issuedAt;
    const total = invoice.total;
    const outcomeRoll = rng();
    const outcome = outcomeRoll < 0.55 ? 'paid' : outcomeRoll < 0.75 ? 'partially_paid' : outcomeRoll < 0.9 ? 'pending' : outcomeRoll < 0.95 ? 'failed' : 'refunded';
    const method = methodFor();
    const online = method !== 'cash';
    const at = (offsetMin) => new Date(Math.min(issuedAt.getTime() + offsetMin * MIN, now.getTime()));
    const makePayment = (amount, status, extra = {}) => Payment.create({
      invoice: invoice._id, clinic: org.clinic._id, patient: appointment.patient,
      amount, method, status, provider: online ? 'razorpay' : 'cash',
      ...(online && { razorpayPaymentId: `pay_seed_${invoice._id.toString().slice(-10)}${Math.floor(rng() * 1e6).toString(36)}` }),
      ...(method === 'cash' && { collectedBy: org.reception?._id ?? org.orgAdmin._id }),
      ...(status === 'success' && { paidAt: at(8 + Math.floor(rng() * 25)) }),
      ...extra,
    });

    await Invoice.updateOne({ _id: invoice._id }, { $set: { issuedAt, finalized: true, finalizedAt } });

    let lastPayment = null;
    if (outcome === 'paid' || outcome === 'refunded') {
      lastPayment = await makePayment(total, 'success');
      await billing.recalcInvoice(invoice._id);
      if (outcome === 'refunded') {
        const refundedAt = at(120);
        await Payment.updateOne({ _id: lastPayment._id }, {
          $set: { status: 'refunded', refundedAt, refundReason: 'Consultation cancelled — full refund' },
        });
        await Invoice.updateOne({ _id: invoice._id }, {
          $set: {
            status: 'refunded', refundedAt, refundReason: 'Consultation cancelled — full refund',
            amountPaid: total, balanceDue: 0, method,
          },
        });
      }
    } else if (outcome === 'partially_paid') {
      const part = Math.round(total * (0.4 + rng() * 0.2));
      lastPayment = await makePayment(part, 'success');
      await billing.recalcInvoice(invoice._id);
    } else if (outcome === 'failed') {
      lastPayment = await makePayment(total, 'failed', { failureReason: 'Payment declined by the bank' });
      await Invoice.updateOne({ _id: invoice._id }, { $set: { status: 'failed', method } });
    } else {
      await Invoice.updateOne({ _id: invoice._id }, { $set: { method: undefined } });
    }

    const fresh = await Invoice.findById(invoice._id).lean();
    invoiceCount += 1;
    await Notification.create({
      user: appointment.patient, type: 'billing', title: 'Invoice ready',
      message: `Invoice ${fresh.invoiceNo} for ${billing.formatINR(fresh.total)} is ready. You can pay online or at the facility.`,
      appointment: appointment._id, dedupeKey: `seed:invoice-ready:${fresh._id}`,
    });
    if (lastPayment && lastPayment.status !== 'pending') {
      paymentCount += 1;
      await Notification.create({
        user: appointment.patient, type: 'billing', title: 'Payment received',
        message: `We received ${billing.formatINR(lastPayment.amount)} towards invoice ${fresh.invoiceNo}. Balance due: ${billing.formatINR(fresh.balanceDue)}.`,
        appointment: appointment._id, dedupeKey: `seed:payment:${lastPayment._id}`,
      });
    }
  }

  async function createCompletedVisit(org, { entry, patient, date, slot, reason, walkIn = false }) {
    const offsetMin = (n) => new Date(slot.startAt.getTime() + n * MIN);
    const checkedInAt = offsetMin(-(3 + Math.floor(rng() * 6)));
    const queueOrderAt = new Date(Math.max(checkedInAt.getTime(), slot.startAt.getTime()));
    const startedAt = new Date(queueOrderAt.getTime() + (2 + Math.floor(rng() * 9)) * MIN);
    const completedAt = new Date(startedAt.getTime() + (8 + Math.floor(rng() * 15)) * MIN);
    const appointment = await Appointment.create({
      patient: patient._id, doctor: entry.doctor._id, clinic: org.clinic._id,
      createdBy: org.reception?._id ?? org.orgAdmin._id,
      type: walkIn ? 'walk_in' : 'scheduled', status: 'completed', date, startAt: slot.startAt, endAt: slot.endAt,
      reason, checkedInAt, queueOrderAt, startedAt, completedAt,
      ...(walkIn && { walkInKey: `${patient._id}:${entry.doctor._id}:${today}` }),
    });
    const template = pick(DIAGNOSES);
    const followUpDate = rng() < 0.4 ? addDays(date, 7) : undefined;
    const consultation = await Consultation.create({
      appointment: appointment._id, patient: patient._id, doctor: entry.doctor._id,
      symptoms: template.symptoms, diagnosis: template.diagnosis, notes: template.notes,
      ...(followUpDate && { followUpDate }),
    });
    if (rng() < 0.82) {
      const medicines = [];
      const wanted = 1 + Math.floor(rng() * 2);
      while (medicines.length < wanted) {
        const medicine = pick(MEDICINES);
        if (!medicines.some((m) => m.name === medicine.name)) {
          medicines.push({ ...medicine, durationDays: 3 + Math.floor(rng() * 5) });
        }
      }
      const revoked = rng() < 0.06;
      const patientProfile = patient.patientProfile || {};
      const ageYears = patientProfile.dateOfBirth
        ? Math.max(0, Math.floor((now.getTime() - new Date(patientProfile.dateOfBirth).getTime()) / (365.25 * 86400000)))
        : undefined;
      await Prescription.create({
        consultation: consultation._id, appointment: appointment._id, clinic: org.clinic._id,
        patient: patient._id, doctor: entry.doctor._id, medicines, advice: pick(ADVICE),
        symptoms: template.symptoms, diagnosis: template.diagnosis,
        ...(followUpDate && { followUpDate }),
        ...(ageYears !== undefined && { ageYears }),
        ...(patientProfile.gender && { gender: patientProfile.gender }),
        doctorSnapshot: {
          name: entry.user.name, qualifications: entry.def.qualifications,
          registrationNo: entry.def.regNo, specialization: entry.def.specialization,
        },
        clinicSnapshot: {
          name: org.clinic.name, type: org.clinic.type, address: org.clinic.address, city: org.clinic.city,
          state: org.clinic.state, pincode: org.clinic.pincode, phone: org.clinic.phone, email: org.clinic.email,
        },
        issuedAt: completedAt,
        ...(revoked && {
          status: 'revoked', revokedReason: 'Entered in error — corrected prescription issued',
          revokedAt: new Date(completedAt.getTime() + 30 * MIN),
        }),
      });
    }
    const issuedAt = new Date(Math.min(completedAt.getTime() + 5 * MIN, now.getTime()));
    await seedInvoiceForVisit(org, appointment, entry, issuedAt);
    return appointment;
  }

  /* -------------------- per-organization schedules and visits -------------------- */

  // Locks only apply to live (booked/checked-in/in-progress) appointments. They are shared
  // across organizations because a patient cannot be in two live appointments at once.
  const busyByDoctor = new Map();
  const busyByPatient = new Map(patients.map((p) => [String(p._id), new Set()]));
  const tryLock = (entry, patient, slot) => {
    const doctorId = String(entry.doctor._id);
    if (!busyByDoctor.has(doctorId)) busyByDoctor.set(doctorId, new Set());
    const slotKeys = time.bucketKeys(doctorId, slot.startAt, slot.endAt);
    const patientKeys = time.bucketKeys(patient._id, slot.startAt, slot.endAt);
    if (slotKeys.some((k) => busyByDoctor.get(doctorId).has(k))) return null;
    if (patientKeys.some((k) => busyByPatient.get(String(patient._id)).has(k))) return null;
    slotKeys.forEach((k) => busyByDoctor.get(doctorId).add(k));
    patientKeys.forEach((k) => busyByPatient.get(String(patient._id)).add(k));
    return { slotKeys, patientKeys };
  };

  for (const org of orgs) {
    if (org.def.approvalStatus !== 'approved') continue;
    const offset = org.clinic.utcOffsetMinutes ?? OFFSET;

    // 1) Past visits for charts, history, prescriptions and invoices.
    const pastSeen = new Set();
    for (let back = org.def.pastDays; back >= 1; back -= 1) {
      const date = shift(-back);
      if (time.dayOfWeek(date) === 0) continue;
      for (const entry of org.doctors) {
        if (isOnLeave(entry, date)) continue;
        const slots = slotsForDoctor(entry, date);
        if (!slots.length) continue;
        const [minVisits, maxVisits] = org.def.pastVisitsPerDay;
        const wanted = minVisits + Math.floor(rng() * (maxVisits - minVisits + 1));
        const usedTimes = new Set();
        let made = 0;
        for (let attempt = 0; attempt < 50 && made < wanted; attempt += 1) {
          const slot = pick(slots);
          if (usedTimes.has(slot.startAt.getTime())) continue;
          const patient = pick(patients);
          const seenKey = `${patient._id}:${slot.startAt.getTime()}`;
          if (pastSeen.has(seenKey)) continue;
          usedTimes.add(slot.startAt.getTime());
          pastSeen.add(seenKey);
          made += 1;
          const roll = rng();
          if (roll < 0.74) {
            await createCompletedVisit(org, { entry, patient, date, slot, reason: pick(REASONS) });
          } else if (roll < 0.88) {
            await Appointment.create({
              patient: patient._id, doctor: entry.doctor._id, clinic: org.clinic._id,
              createdBy: org.orgAdmin._id, type: 'scheduled', status: 'cancelled', date,
              startAt: slot.startAt, endAt: slot.endAt, reason: pick(REASONS),
              cancelReason: pick(['Feeling better', 'Schedule conflict', 'Rescheduled for another day']),
            });
          } else {
            await Appointment.create({
              patient: patient._id, doctor: entry.doctor._id, clinic: org.clinic._id,
              createdBy: org.orgAdmin._id, type: 'scheduled', status: 'no_show', date,
              startAt: slot.startAt, endAt: slot.endAt, reason: pick(REASONS),
            });
          }
        }
      }
    }

    // 2) Upcoming booked appointments with persistent reminder tasks.
    for (let ahead = 1; ahead <= org.def.aheadDays; ahead += 1) {
      const date = shift(ahead);
      if (time.dayOfWeek(date) === 0) continue;
      for (const entry of org.doctors) {
        if (isOnLeave(entry, date)) continue;
        const slots = slotsForDoctor(entry, date);
        if (!slots.length) continue;
        const [minVisits, maxVisits] = org.def.upcomingVisitsPerDay;
        const wanted = minVisits + Math.floor(rng() * (maxVisits - minVisits + 1));
        const usedTimes = new Set();
        let made = 0;
        for (let attempt = 0; attempt < 60 && made < wanted; attempt += 1) {
          const slot = pick(slots);
          if (usedTimes.has(slot.startAt.getTime())) continue;
          const patient = pick(patients);
          const lock = tryLock(entry, patient, slot);
          if (!lock) continue;
          usedTimes.add(slot.startAt.getTime());
          made += 1;
          const appointment = await Appointment.create({
            patient: patient._id, doctor: entry.doctor._id, clinic: org.clinic._id,
            createdBy: org.orgAdmin._id, type: 'scheduled', status: 'booked', date,
            startAt: slot.startAt, endAt: slot.endAt, reason: pick(REASONS), ...lock,
          });
          await scheduleReminder(appointment);
          reminderCount += 1;
        }
      }
    }

    // 3) Today: live activity.
    const todaySlot = (minutesAgo, duration = 15) => ({
      startAt: new Date(now.getTime() - minutesAgo * MIN),
      endAt: new Date(now.getTime() - minutesAgo * MIN + duration * MIN),
    });
    const queueTimes = (orderInMinutes, length = 15) => ({
      startAt: new Date(now.getTime() + orderInMinutes * MIN),
      endAt: new Date(now.getTime() + (orderInMinutes + length) * MIN),
    });

    if (org.def.key === 'sunrise') {
      // Completed visits earlier today.
      for (const [entryIndex, patientIndex, minutesAgo, duration, reason] of [
        [2, 5, 150, 30, 'Routine check-up'],
        [3, 6, 95, 15, 'Routine child wellness visit'],
        [0, 7, 70, 15, 'Fever and sore throat'],
      ]) {
        await createCompletedVisit(org, {
          entry: org.doctors[entryIndex], patient: patients[patientIndex], date: today,
          slot: todaySlot(minutesAgo, duration), reason,
        });
      }

      // Dr. Kabir is consulting Asha; Rahul and Meera are waiting in the queue.
      const kabir = org.doctors[0];
      await Appointment.create({
        patient: patients[0]._id, doctor: kabir.doctor._id, clinic: org.clinic._id, createdBy: org.reception._id,
        type: 'walk_in', status: 'in_progress', date: today, reason: 'Fever and sore throat',
        startAt: new Date(now.getTime() - 9 * MIN), endAt: new Date(now.getTime() + 6 * MIN),
        checkedInAt: new Date(now.getTime() - 18 * MIN), queueOrderAt: new Date(now.getTime() - 17 * MIN),
        startedAt: new Date(now.getTime() - 6 * MIN), walkInKey: `${patients[0]._id}:${kabir.doctor._id}:${today}`,
      });
      for (const [patient, orderIn] of [[patients[1], 4], [patients[2], 13]]) {
        await Appointment.create({
          patient: patient._id, doctor: kabir.doctor._id, clinic: org.clinic._id, createdBy: org.reception._id,
          type: 'walk_in', status: 'checked_in', date: today, reason: pick(REASONS),
          ...queueTimes(orderIn), checkedInAt: new Date(now.getTime() - 2 * MIN),
          queueOrderAt: new Date(now.getTime() + orderIn * MIN), walkInKey: `${patient._id}:${kabir.doctor._id}:${today}`,
        });
      }
      // Dr. Nisha has one walk-in waiting so the queue can be started from her account.
      const nisha = org.doctors[1];
      await Appointment.create({
        patient: patients[3]._id, doctor: nisha.doctor._id, clinic: org.clinic._id, createdBy: org.reception._id,
        type: 'walk_in', status: 'checked_in', date: today, reason: 'Skin rash and itching',
        ...queueTimes(-1), checkedInAt: new Date(now.getTime() - 5 * MIN),
        queueOrderAt: new Date(now.getTime() - 4 * MIN), walkInKey: `${patients[3]._id}:${nisha.doctor._id}:${today}`,
      });

      // A couple of appointments later today (if the hospital day still has open slots).
      for (const [entryIndex, patient] of [[3, patients[4]], [2, patients[5]], [1, patients[6]]]) {
        const entry = org.doctors[entryIndex];
        const slots = slotsForDoctor(entry, today).filter((s) => s.startAt > new Date(now.getTime() + 25 * MIN));
        for (const slot of slots.slice(0, 2)) {
          const lock = tryLock(entry, patient, slot);
          if (!lock) continue;
          const appointment = await Appointment.create({
            patient: patient._id, doctor: entry.doctor._id, clinic: org.clinic._id, createdBy: org.orgAdmin._id,
            type: 'scheduled', status: 'booked', date: today, startAt: slot.startAt, endAt: slot.endAt,
            reason: pick(REASONS), ...lock,
          });
          await scheduleReminder(appointment);
          reminderCount += 1;
          break;
        }
      }
    } else {
      // Other organizations: one completed visit earlier today and one appointment later today.
      const morning = org.doctors[0];
      const later = org.doctors[org.doctors.length - 1];
      await createCompletedVisit(org, {
        entry: morning, patient: pick(patients), date: today,
        slot: todaySlot(80 + Math.floor(rng() * 40), 20), reason: pick(REASONS),
      });
      const futureSlots = slotsForDoctor(later, today).filter((s) => s.startAt > new Date(now.getTime() + 30 * MIN));
      for (const slot of futureSlots.slice(0, 2)) {
        const patient = pick(patients);
        const lock = tryLock(later, patient, slot);
        if (!lock) continue;
        const appointment = await Appointment.create({
          patient: patient._id, doctor: later.doctor._id, clinic: org.clinic._id, createdBy: org.orgAdmin._id,
          type: 'scheduled', status: 'booked', date: today, startAt: slot.startAt, endAt: slot.endAt,
          reason: pick(REASONS), ...lock,
        });
        await scheduleReminder(appointment);
        reminderCount += 1;
        break;
      }
    }

    // 4) Waitlist entry for the original demo clinic: a day Dr. Kabir is on leave.
    if (org.def.key === 'sunrise') {
      const waitlistDate = shift(9);
      await Waitlist.create({
        patient: patients[4]._id, doctor: org.doctors[0].doctor._id, date: waitlistDate, status: 'waiting',
        activeKey: `${patients[4]._id}:${org.doctors[0].doctor._id}:${waitlistDate}`,
      });
    }

    // 5) Booking notifications for the nearest upcoming appointment of each patient at this org.
    const nearest = new Map();
    const upcoming = await Appointment.find({
      clinic: org.clinic._id, status: 'booked', startAt: { $gt: now },
    }).sort({ startAt: 1 }).lean();
    for (const appointment of upcoming) {
      const key = String(appointment.patient);
      if (!nearest.has(key)) nearest.set(key, appointment);
    }
    for (const appointment of nearest.values()) {
      const entry = org.doctors.find((d) => String(d.doctor._id) === String(appointment.doctor));
      const local = new Date(appointment.startAt.getTime() + offset * MIN).toISOString();
      await Notification.create({
        user: appointment.patient, type: 'booked', title: 'Appointment confirmed',
        message: `Your appointment with ${entry?.user.name || 'your doctor'} is on ${local.slice(0, 10)} at ${local.slice(11, 16)} (${org.clinic.name}).`,
        appointment: appointment._id,
        dedupeKey: `seed:booked:${appointment._id}`,
      });
    }
    if (org.def.key === 'sunrise') {
      const waitlistDate = shift(9);
      await Notification.create({
        user: patients[4]._id, type: 'waitlist', title: 'Added to the waitlist',
        message: `You are on the waitlist for ${org.doctors[0].user.name} on ${waitlistDate}. We will notify you when a slot opens.`,
        dedupeKey: 'seed:waitlist:meera',
      });
    }
  }

  // A read reminder notification, so the demo also shows the read state.
  await Notification.create({
    user: patients[1]._id, type: 'reminder', title: 'Appointment reminder',
    message: 'You have an upcoming appointment. Open your appointments to see the time.',
    readAt: new Date(now.getTime() - 30 * MIN), dedupeKey: 'seed:reminder:read',
  });

  /* --------------------------------- audit trail --------------------------------- */

  const sunrise = orgs.find((org) => org.def.key === 'sunrise');
  await AuditLog.insertMany([
    { actor: admin._id, actorRole: 'admin', action: 'clinic.created', entityType: 'Clinic', entityId: sunrise.clinic._id, clinic: sunrise.clinic._id, ip: '127.0.0.1' },
    ...orgs.filter((org) => org.def.approvalStatus === 'approved').flatMap((org) => [
      ...org.doctors.map((entry) => ({
        actor: admin._id, actorRole: 'admin', action: 'permission.doctor_created', entityType: 'Doctor', entityId: entry.doctor._id, clinic: org.clinic._id, ip: '127.0.0.1',
      })),
      { actor: admin._id, actorRole: 'admin', action: 'permission.staff_created', entityType: 'User', entityId: org.orgAdmin._id, clinic: org.clinic._id, metadata: { role: 'org_admin' }, ip: '127.0.0.1' },
      ...(org.reception ? [{ actor: admin._id, actorRole: 'admin', action: 'permission.staff_created', entityType: 'User', entityId: org.reception._id, clinic: org.clinic._id, metadata: { role: 'receptionist' }, ip: '127.0.0.1' }] : []),
      ...org.doctors.map((entry) => ({
        actor: admin._id, actorRole: 'admin', action: 'availability.updated', entityType: 'Doctor', entityId: entry.doctor._id, clinic: org.clinic._id, ip: '127.0.0.1',
      })),
    ]),
    ...orgs.filter((org) => org.def.approvalStatus !== 'approved').map((org) => ({
      actor: admin._id, actorRole: 'admin', action: org.def.approvalStatus === 'pending' ? 'organization.registered' : 'organization.rejected',
      entityType: 'Clinic', entityId: org.clinic._id, clinic: org.clinic._id, ip: '127.0.0.1',
      metadata: { name: org.def.name, ...(org.def.rejectionReason && { reason: org.def.rejectionReason }) },
    })),
    ...patients.slice(0, 3).map((patient) => ({
      actor: sunrise.reception._id, actorRole: 'receptionist', action: 'patient.registered', entityType: 'User',
      entityId: patient._id, patient: patient._id, clinic: sunrise.clinic._id, ip: '127.0.0.1',
    })),
  ]);

  /* ---------------------------------- summary ---------------------------------- */

  const [appointmentTotal, invoiceTotal, paymentTotal] = await Promise.all([
    Appointment.countDocuments({}), Invoice.countDocuments({}), Payment.countDocuments({}),
  ]);
  const credential = (local, label) => `${local}@${EMAIL_DOMAIN}${label ? ` (${label})` : ''}`;
  console.log(`Seeded ${orgs.length} organizations, ${appointmentTotal} appointments, ${invoiceTotal} invoices, ${paymentTotal} payment records.`);
  console.log(`Sign in with SEED_PASSWORD at http://localhost:5173 as:`);
  console.log(`  Platform admin : ${credential('admin', 'approves organizations')}`);
  console.log(`  Org admins     : ${credential('ayesha', 'Sunrise, approved')}`);
  console.log(`                   ${credential('rohit', 'Lakeside, approved')}`);
  console.log(`                   ${credential('neha', 'City Care, approved')}`);
  console.log(`                   ${credential('kunal', 'NewLife, pending approval')}`);
  console.log(`                   ${credential('suresh', 'QuickCure, rejected')}`);
  console.log(`  Receptionists  : ${credential('reception', 'Sunrise')}, ${credential('pooja', 'Lakeside')}, ${credential('manish', 'City Care')}`);
  console.log(`  Doctors        : ${['kabir', 'nisha', 'arjun', 'sana', 'ananya', 'dev', 'farhan', 'ritu', 'sameer'].map((e) => credential(e)).join(', ')}`);
  console.log(`  Patients       : ${PATIENT_DEFS.map(([, e]) => credential(e)).join(', ')}`);
  console.log(`Reminder tasks scheduled for upcoming appointments: ${await AppointmentReminder.countDocuments({ status: 'scheduled' })}.`);
}

seed()
  .catch((err) => { console.error(`Seed failed: ${err.message}`); process.exitCode = 1; })
  .finally(disconnectDB);
