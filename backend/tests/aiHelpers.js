const bcrypt = require('bcrypt');
const h = require('./helpers');
const User = require('../src/models/User');
const Appointment = require('../src/models/Appointment');
const Invoice = require('../src/models/Invoice');
const Payment = require('../src/models/Payment');
const { rangeBounds } = require('../src/ai/services/dateRangeService');

const PASSWORD = h.PASSWORD;

/**
 * Builds two approved organizations with specialist doctors, one pending organization and
 * several patients. Returns real tokens for every role used by the AI endpoints.
 */
async function buildWorld() {
  const orgA = await h.makeOrg({
    name: 'Sunrise Hospital',
    city: 'Pune',
    type: 'hospital',
    lat: 18.5204,
    lng: 73.8567,
    specializations: ['Dermatology', 'Cardiology', 'General Medicine'],
    doctors: [
      { specialization: 'Dermatology', consultationFee: 700, experienceYears: 12 },
      { specialization: 'Cardiology', consultationFee: 900, experienceYears: 15 },
      { specialization: 'General Medicine', consultationFee: 400, experienceYears: 6 },
    ],
  });
  const orgB = await h.makeOrg({
    name: 'Lifeline Clinic',
    city: 'Mumbai',
    type: 'clinic',
    lat: 19.076,
    lng: 72.8777,
    specializations: ['Dermatology', 'Orthopaedics'],
    doctors: [
      { specialization: 'Dermatology', consultationFee: 600, experienceYears: 8 },
      { specialization: 'Orthopaedics', consultationFee: 800, experienceYears: 10 },
    ],
  });
  const orgPending = await h.makeOrg({
    name: 'Pending Care Centre',
    city: 'Pune',
    type: 'clinic',
    approvalStatus: 'pending',
    doctors: [{ specialization: 'Dermatology', consultationFee: 300 }],
  });

  const nameUser = (user, name) => User.updateOne({ _id: user._id }, { name });
  await nameUser(orgA.doctors[0].user, 'Dr. Meera Sharma');
  await nameUser(orgA.doctors[1].user, 'Dr. Arjun Rao');
  await nameUser(orgA.doctors[2].user, 'Dr. Kabir Singh');
  await nameUser(orgB.doctors[0].user, 'Dr. Nisha Patel');
  await nameUser(orgB.doctors[1].user, 'Dr. Vikram Desai');
  await nameUser(orgPending.doctors[0].user, 'Dr. Pending Doc');

  const passwordHash = await bcrypt.hash(PASSWORD, 4);
  const makeUser = async (name, role, extra = {}) => {
    const user = await User.create({
      name, email: `${name}@ai.test`, role, passwordHash, ...extra,
    });
    return { user, token: await h.login(user.email) };
  };

  const admin = await makeUser('ai-admin', 'admin');
  const asha = await makeUser('ai-asha', 'patient', { clinic: orgA.clinic._id });
  const ravi = await makeUser('ai-ravi', 'patient', { clinic: orgA.clinic._id });
  const kiran = await makeUser('ai-kiran', 'patient', { clinic: orgA.clinic._id });
  const sneha = await makeUser('ai-sneha', 'patient', { clinic: orgB.clinic._id });

  return {
    orgA,
    orgB,
    orgPending,
    clinicA: orgA.clinic,
    clinicB: orgB.clinic,
    meera: orgA.doctors[0],
    arjun: orgA.doctors[1],
    kabir: orgA.doctors[2],
    nisha: orgB.doctors[0],
    vikram: orgB.doctors[1],
    pendingDoc: orgPending.doctors[0],
    admin,
    asha,
    ravi,
    kiran,
    sneha,
    tokens: {
      admin: admin.token,
      orgAdminA: orgA.tokens.orgAdmin,
      orgAdminB: orgB.tokens.orgAdmin,
      receptionA: orgA.tokens.reception,
      doctorA: orgA.doctors[0].token,
      pendingOrgAdmin: orgPending.tokens.orgAdmin,
      asha: asha.token,
      ravi: ravi.token,
      kiran: kiran.token,
      sneha: sneha.token,
    },
  };
}

let seq = 0;

async function addAppointment({
  patient, doctor, clinic, date, time = '10:00', status = 'completed', type = 'scheduled', createdBy,
}) {
  const startAt = new Date(h.at(date, time));
  const endAt = new Date(startAt.getTime() + 15 * 60000);
  seq += 1;
  return Appointment.create({
    patient: patient._id || patient,
    doctor: doctor._id || doctor,
    clinic: clinic._id || clinic,
    createdBy: (createdBy || patient)._id || createdBy || patient._id || patient,
    date,
    startAt,
    endAt,
    status,
    type,
    reason: `AI test booking ${seq}`,
  });
}

async function addInvoice({
  clinic, patient, doctor, total = 500, status = 'pending', balanceDue, amountPaid = 0,
}) {
  seq += 1;
  const clinicId = clinic._id || clinic;
  const patientId = patient._id || patient;
  const doctorId = doctor._id || doctor;
  return Invoice.create({
    invoiceNo: `AI-${Date.now()}-${seq}`,
    clinic: clinicId,
    patient: patientId,
    doctor: doctorId,
    items: [{
      kind: 'consultation', description: 'Consultation', quantity: 1, unitPrice: total, amount: total,
    }],
    consultationFee: total,
    subtotal: total,
    total,
    status,
    amountPaid,
    balanceDue: balanceDue === undefined ? Math.max(0, total - amountPaid) : balanceDue,
  });
}

function instantAt(date) {
  const { start } = rangeBounds({ from: date, to: date }, 330);
  return new Date(start.getTime() + 10 * 3600 * 1000);
}

async function addPayment({
  invoice, amount, method = 'upi', status = 'success', paidAt, refundedAt, provider = 'manual',
}) {
  return Payment.create({
    invoice: invoice._id || invoice,
    clinic: invoice.clinic,
    patient: invoice.patient,
    amount,
    method,
    status,
    provider,
    ...(paidAt && { paidAt }),
    ...(refundedAt && { refundedAt }),
  });
}

module.exports = {
  buildWorld, addAppointment, addInvoice, addPayment, instantAt,
};
