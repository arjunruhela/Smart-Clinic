const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');
const Clinic = require('../src/models/Clinic');
const Doctor = require('../src/models/Doctor');

let f;
beforeAll(h.startDb);
afterAll(h.stopDb);
beforeEach(async () => { await h.resetDb(); f = await h.fixtures(); });

const registration = (overrides = {}) => ({
  name: 'Sunrise Multispeciality Hospital',
  type: 'hospital',
  description: 'Multi-speciality care with 24x7 emergency',
  address: '12 MG Road',
  city: 'Pune',
  state: 'Maharashtra',
  pincode: '411001',
  phone: '+91 9876543210',
  email: 'care@sunrise.test',
  website: 'https://sunrise.test',
  registrationNumber: 'REG-2026-001',
  specializations: ['Cardiology', 'Orthopaedics'],
  services: ['Emergency', 'Pharmacy'],
  emergencyPhone: '+91 9876543211',
  lat: 18.5204,
  lng: 73.8567,
  ownerName: 'Sunrise Owner',
  ownerEmail: 'owner@sunrise.test',
  ownerPassword: 'Passw0rd!',
  ownerPhone: '+91 9999999999',
  privacyAccepted: true,
  ...overrides,
});

const registerOrg = (overrides) => h.request(h.app).post('/api/organizations/register').send(registration(overrides));

test('public registration stays pending and hidden until a platform admin approves it', async () => {
  const registered = await registerOrg();
  expect(registered.status).toBe(201);
  const org = registered.body.data.organization;
  expect(org.approvalStatus).toBe('pending');
  expect(org.location).toEqual({ type: 'Point', coordinates: [73.8567, 18.5204] });
  expect(org.specializations).toContain('Cardiology');
  expect(registered.body.data.user.role).toBe('org_admin');
  // The session is delivered as an HttpOnly cookie, not in the JSON body.
  expect(registered.body.data.token).toBeUndefined();
  const ownerCookie = h.cookieFrom(registered);
  expect(ownerCookie).toBeTruthy();
  const setCookie = registered.headers['set-cookie'].find((line) => line.startsWith('smartclinic_session='));
  expect(setCookie).toMatch(/HttpOnly/i);
  expect(setCookie).toMatch(/SameSite=Lax/i);

  // While pending, the owner can inspect the profile but cannot operate the organization.
  const owner = h.as(ownerCookie);
  const profile = await owner.get('/org/profile');
  expect(profile.status).toBe(200);
  expect(profile.body.data.approvalStatus).toBe('pending');
  expect((await owner.get('/org/dashboard')).status).toBe(403);
  expect((await owner.patch('/org/profile').send({ description: 'Changed too early' })).status).toBe(403);
  expect((await owner.get('/org/staff')).status).toBe(403);

  // Hidden from public discovery, clinic listing and non-admin doctor lookups.
  const discover = await h.request(h.app).get('/api/discover/organizations?q=Sunrise');
  expect(discover.status).toBe(200);
  expect(discover.body.data).toHaveLength(0);
  const patientToken = await h.login(f.users.asha.email);
  const clinics = await h.as(patientToken).get('/clinics');
  expect(clinics.body.data.map((c) => c.name)).not.toContain('Sunrise Multispeciality Hospital');
  const adminClinics = await h.as(f.tokens.admin).get('/clinics');
  expect(adminClinics.body.data.map((c) => c.name)).toContain('Sunrise Multispeciality Hospital');

  // The platform admin got a notification and can see the pending registration.
  const admin = h.as(f.tokens.admin);
  const notifications = await admin.get('/notifications?type=organization');
  expect(notifications.status).toBe(200);
  expect(notifications.body.data.length).toBeGreaterThanOrEqual(1);
  const pending = await admin.get('/organizations?status=pending');
  expect(pending.status).toBe(200);
  expect(pending.body.data.map((o) => o.name)).toContain('Sunrise Multispeciality Hospital');
  const detail = await admin.get(`/organizations/${org._id}`);
  expect(detail.body.data.owner.email).toBe('owner@sunrise.test');

  // Approve.
  const approved = await admin.patch(`/organizations/${org._id}/review`).send({ decision: 'approved' });
  expect(approved.status).toBe(200);
  expect(approved.body.data.approvalStatus).toBe('approved');
  expect(approved.body.data.rejectionReason).toBeUndefined();

  const ownerNotes = await owner.get('/notifications?type=organization');
  expect(ownerNotes.body.data.some((n) => n.title === 'Organization approved')).toBe(true);

  // Now the organization is discoverable and manageable.
  const afterApproval = await h.request(h.app).get('/api/discover/organizations?q=Sunrise');
  expect(afterApproval.body.data.map((o) => o.name)).toEqual(['Sunrise Multispeciality Hospital']);
  const patched = await owner.patch('/org/profile').send({ description: 'Updated description', lat: 18.53, lng: 73.87 });
  expect(patched.status).toBe(200);
  expect(patched.body.data.description).toBe('Updated description');
  expect(patched.body.data.location.coordinates).toEqual([73.87, 18.53]);

  const dashboard = await owner.get('/org/dashboard');
  expect(dashboard.status).toBe(200);
  expect(dashboard.body.data.organization.name).toBe('Sunrise Multispeciality Hospital');
  expect(dashboard.body.data.stats.totalDoctors).toBe(0);
  expect(dashboard.body.data.trend).toHaveLength(14);
});

test('registration validates input, duplicates and coordinates', async () => {
  const first = await registerOrg();
  expect(first.status).toBe(201);

  // Duplicate organization name (case-insensitive) with a new owner email.
  const sameName = await registerOrg({ ownerEmail: 'other-owner@sunrise.test' });
  expect(sameName.status).toBe(409);
  // Duplicate owner email with a new organization name.
  const sameEmail = await registerOrg({ name: 'Another Hospital', ownerEmail: 'owner@sunrise.test' });
  expect(sameEmail.status).toBe(409);
  // The failed attempts did not leave a stray organization or user behind.
  expect(await Clinic.countDocuments({ name: /another hospital/i })).toBe(0);

  const weak = await registerOrg({ name: 'Weak Password Clinic', ownerEmail: 'weak@test.dev', ownerPassword: 'weak' });
  expect(weak.status).toBe(400);
  const halfCoords = await registerOrg({ name: 'Half Coords Clinic', ownerEmail: 'half@test.dev', lat: 18.5, lng: undefined });
  expect(halfCoords.status).toBe(400);
  const extra = await registerOrg({ name: 'Extra Field Clinic', ownerEmail: 'extra@test.dev', role: 'admin' });
  expect(extra.status).toBe(400);
  const badType = await registerOrg({ name: 'Bad Type Clinic', ownerEmail: 'badtype@test.dev', type: 'spaceship' });
  expect(badType.status).toBe(400);
});

test('rejecting requires a reason, notifies the owner and keeps the organization hidden', async () => {
  const registered = await registerOrg({ name: 'Rejected Clinic', ownerEmail: 'rejected@test.dev', city: 'Nashik' });
  const org = registered.body.data.organization;
  const owner = h.as(h.cookieFrom(registered));
  const admin = h.as(f.tokens.admin);

  const noReason = await admin.patch(`/organizations/${org._id}/review`).send({ decision: 'rejected' });
  expect(noReason.status).toBe(400);

  const rejected = await admin.patch(`/organizations/${org._id}/review`).send({ decision: 'rejected', reason: 'Incomplete registration details' });
  expect(rejected.status).toBe(200);
  expect(rejected.body.data.approvalStatus).toBe('rejected');
  expect(rejected.body.data.rejectionReason).toBe('Incomplete registration details');

  const notes = await owner.get('/notifications?type=organization');
  expect(notes.body.data.some((n) => n.title.includes('needs changes') && n.message.includes('Incomplete registration details'))).toBe(true);
  expect((await owner.get('/org/dashboard')).status).toBe(403);
  expect((await owner.get('/org/profile')).body.data.rejectionReason).toBe('Incomplete registration details');

  const discover = await h.request(h.app).get('/api/discover/organizations?q=Rejected');
  expect(discover.body.data).toHaveLength(0);
  const rejectedLogs = await admin.get('/admin/audit-logs?action=organization.rejected');
  expect(rejectedLogs.body.data).toHaveLength(1);

  // A rejected organization can be reconsidered later.
  const reconsidered = await admin.patch(`/organizations/${org._id}/review`).send({ decision: 'approved' });
  expect(reconsidered.body.data.approvalStatus).toBe('approved');
  expect(reconsidered.body.data.rejectionReason).toBeUndefined();
  expect((await owner.get('/org/dashboard')).status).toBe(200);
});

test('only platform admins can list or review organizations', async () => {
  const registered = await registerOrg();
  const org = registered.body.data.organization;
  const owner = h.as(h.cookieFrom(registered));
  expect((await owner.get('/organizations')).status).toBe(403);
  expect((await owner.patch(`/organizations/${org._id}/review`).send({ decision: 'approved' })).status).toBe(403);
  expect((await h.as(f.tokens.reception).get('/organizations')).status).toBe(403);
  const patientToken = await h.login(f.users.asha.email);
  expect((await h.as(patientToken).get('/organizations')).status).toBe(403);
  expect((await h.request(h.app).get('/api/organizations')).status).toBe(401);
});

test('organization admins are isolated to their own organization', async () => {
  const a = await h.makeOrg({
    name: 'Alpha Heart Centre', type: 'specialty_center', city: 'Mumbai', lat: 19.076, lng: 72.8777,
    specializations: ['Cardiology'], doctors: [{ specialization: 'Cardiology', consultationFee: 800, experienceYears: 12, registrationNo: 'MCI-111' }],
  });
  const b = await h.makeOrg({
    name: 'Beta Skin Clinic', city: 'Thane', lat: 19.2183, lng: 72.9781,
    specializations: ['Dermatology'], doctors: [{ specialization: 'Dermatology', consultationFee: 500, experienceYears: 6 }],
  });

  const adminA = h.as(a.tokens.orgAdmin);
  const adminB = h.as(b.tokens.orgAdmin);
  const doctorB = b.doctors[0].doctor;

  // Staff lists only contain the caller's organization.
  const staffA = (await adminA.get('/org/staff')).body.data;
  expect(staffA.map((s) => s.id).sort()).toEqual([a.orgAdmin.id, a.reception.id].sort());
  expect(staffA.some((s) => s.role === 'org_admin')).toBe(true);
  expect(staffA.some((s) => s.role === 'receptionist')).toBe(true);

  // Creating staff: new receptionist belongs to A; duplicate email rejected; B's staff cannot be edited by A.
  const created = await adminA.post('/org/staff').send({
    name: 'Front Desk', email: 'frontdesk@alpha.test', password: 'Passw0rd!', phone: '9876500000',
  });
  expect(created.status).toBe(201);
  expect(created.body.data.role).toBe('receptionist');
  const staffUserId = created.body.data.id;
  const staffDoc = await require('../src/models/User').findById(staffUserId).lean();
  expect(String(staffDoc.clinic)).toBe(String(a.clinic._id));
  expect((await adminA.post('/org/staff').send({ name: 'Dup', email: 'frontdesk@alpha.test', password: 'Passw0rd!' })).status).toBe(409);
  expect((await adminA.patch(`/org/staff/${b.reception._id}`).send({ isActive: false })).status).toBe(404);
  expect((await adminA.patch(`/org/staff/${staffUserId}`).send({ isActive: false })).status).toBe(200);
  expect((await adminA.patch(`/org/staff/${staffUserId}`).send({ isActive: false })).body.data.isActive).toBe(false);

  // Organization admin cannot use platform-admin staff management.
  expect((await adminA.get('/admin/users')).status).toBe(403);
  expect((await adminA.post('/admin/staff').send({ name: 'X', email: 'x@alpha.test', password: 'Passw0rd!', role: 'admin' })).status).toBe(403);

  // Doctors: listing is forced to own org even when another clinicId is requested; update/create stay in-org.
  const ownList = (await adminA.get('/doctors')).body.data;
  expect(ownList).toHaveLength(1);
  expect(String(ownList[0].clinic._id || ownList[0].clinic)).toBe(String(a.clinic._id));
  const foreignList = (await adminA.get(`/doctors?clinicId=${b.clinic._id}`)).body.data;
  expect(foreignList.map((d) => String(d._id))).toEqual([String(a.doctors[0].doctor._id)]);
  expect((await adminA.patch(`/doctors/${doctorB._id}`).send({ consultationFee: 100 })).status).toBe(403);
  expect((await adminA.post('/doctors').send({
    name: 'Dr New', email: 'drnew@alpha.test', password: 'Passw0rd!', clinicId: String(b.clinic._id), specialization: 'Neurology',
  })).status).toBe(403);
  const newDoc = await adminA.post('/doctors').send({
    name: 'Dr New', email: 'drnew@alpha.test', password: 'Passw0rd!', specialization: 'Neurology', consultationFee: 900,
  });
  expect(newDoc.status).toBe(201);
  expect(String(newDoc.body.data.clinic._id || newDoc.body.data.clinic)).toBe(String(a.clinic._id));
  const updatedDoc = await adminA.patch(`/doctors/${a.doctors[0].doctor._id}`).send({ consultationFee: 850 });
  expect(updatedDoc.status).toBe(200);
  expect(updatedDoc.body.data.consultationFee).toBe(850);
  expect((await adminA.patch(`/doctors/${doctorB._id}`).send({ isActive: false })).status).toBe(403);

  // Appointments and patients: A only sees its own; B's appointment id answers 404 to A.
  const asha = f.users.asha;
  const bookedB = await h.as(b.tokens.reception).post('/appointments').send({
    doctorId: doctorB._id, patientId: asha._id, startAt: h.at(h.dateIn(2), '10:00'),
  });
  expect(bookedB.status).toBe(201);
  const bookedA = await adminA.post('/appointments').send({
    doctorId: a.doctors[0].doctor._id, patientId: asha._id, startAt: h.at(h.dateIn(2), '10:15'),
  });
  expect(bookedA.status).toBe(201);

  const listA = (await adminA.get('/appointments')).body.data;
  expect(listA).toHaveLength(1);
  expect(listA[0]._id).toBe(bookedA.body.data._id);
  expect((await adminA.get(`/appointments/${bookedB.body.data._id}`)).status).toBe(404);
  expect((await adminA.post(`/appointments/${bookedB.body.data._id}/cancel`).send({})).status).toBe(404);
  expect((await adminB.get('/appointments')).body.data).toHaveLength(1);

  // Patient search is org-scoped: asha is related to both (has appointments), while ravi is related to neither.
  const newPatient = await adminA.post('/patients').send({ name: 'Alpha Patient', phone: '9123456780' });
  expect(newPatient.status).toBe(201);
  const alphaPatientDoc = await require('../src/models/User').findById(newPatient.body.data.id).lean();
  expect(String(alphaPatientDoc.clinic)).toBe(String(a.clinic._id));
  const searchAsha = (await adminA.get('/patients?q=asha')).body.data.map((p) => p.name);
  expect(searchAsha).toEqual(['asha']);
  const searchNewA = (await adminA.get('/patients?q=Alpha Patient')).body.data.map((p) => p.name);
  expect(searchNewA).toEqual(['Alpha Patient']);
  const searchNewB = (await adminB.get('/patients?q=Alpha Patient')).body.data;
  expect(searchNewB).toHaveLength(0);
  expect((await adminA.get('/patients?q=ravi')).body.data).toHaveLength(0);
  expect((await h.as(f.tokens.admin).get('/patients?q=Alpha Patient')).body.data).toHaveLength(1);

  // Analytics and audit logs are scoped to the caller's own organization.
  const analyticsA = (await adminA.get('/admin/analytics')).body.data;
  expect(analyticsA.totalAppointments).toBe(1);
  const analyticsB = (await adminB.get('/admin/analytics')).body.data;
  expect(analyticsB.totalAppointments).toBe(1);
  const platform = (await h.as(f.tokens.admin).get('/admin/analytics')).body.data;
  expect(platform.totalAppointments).toBe(2);

  await adminA.get('/admin/audit-logs');
  const logsA = (await adminA.get('/admin/audit-logs')).body.data;
  expect(logsA.length).toBeGreaterThan(0);
  expect(logsA.every((l) => String(l.clinic) === String(a.clinic._id))).toBe(true);
  const logsAdmin = (await h.as(f.tokens.admin).get('/admin/audit-logs')).body.data;
  expect(logsAdmin.length).toBeGreaterThan(logsA.length);

  // Receptionists and doctors cannot use organization-admin endpoints.
  expect((await h.as(a.tokens.reception).get('/org/dashboard')).status).toBe(403);
  expect((await h.as(a.doctors[0].token).get('/org/staff')).status).toBe(403);
  // Org admin endpoints require auth.
  expect((await h.request(h.app).get('/api/org/profile')).status).toBe(401);

  // Booking across organizations via the public flow still works for a patient at B's doctor.
  const patient = h.as(await h.login(asha.email));
  const direct = await patient.post('/appointments').send({ doctorId: doctorB._id, startAt: h.at(h.dateIn(2), '11:00') });
  expect(direct.status).toBe(201);
  // A doctor of an unapproved organization cannot be booked.
  b.clinic.approvalStatus = 'pending';
  await b.clinic.save();
  const blocked = await patient.post('/appointments').send({ doctorId: doctorB._id, startAt: h.at(h.dateIn(2), '12:00') });
  expect(blocked.status).toBe(404);
  const blockedDiscover = await h.request(h.app).get('/api/discover/doctors');
  expect(blockedDiscover.body.data.map((d) => d.id)).not.toContain(String(doctorB._id));
  expect(await Doctor.exists({ _id: doctorB._id })).toBeTruthy();
});

test('platform admin can create an org admin, and the org admin dashboard reports live data', async () => {
  const admin = h.as(f.tokens.admin);
  // org_admin requires a clinicId.
  expect((await admin.post('/admin/staff').send({ name: 'Org Boss', email: 'orgboss@test.dev', password: 'Passw0rd!', role: 'org_admin' })).status).toBe(400);
  expect((await admin.post('/admin/staff').send({ name: 'Org Boss', email: 'orgboss@test.dev', password: 'Passw0rd!', role: 'org_admin', clinicId: String(f.clinic._id) })).status).toBe(201);
  const bossToken = await h.login('orgboss@test.dev');
  const boss = h.as(bossToken);
  expect((await boss.get('/org/profile')).body.data.name).toBe('Test Clinic');

  // Give the organization some billable activity: complete an appointment and collect a payment.
  const desk = h.as(f.tokens.reception);
  const doc = h.as(f.tokens.doc);
  const walkIn = (await desk.post('/appointments/walk-in').send({ doctorId: f.doctor.id, patientId: f.users.asha.id })).body.data;
  expect((await doc.post(`/appointments/${walkIn._id}/start`)).status).toBe(200);
  expect((await doc.put(`/appointments/${walkIn._id}/consultation`).send({ notes: 'Fever, rest advised' })).status).toBe(201);
  expect((await doc.post(`/appointments/${walkIn._id}/complete`)).status).toBe(200);

  const invoices = (await boss.get('/invoices')).body.data;
  expect(invoices).toHaveLength(1);
  expect(invoices[0].status).toBe('pending');
  const invoiceId = invoices[0]._id;
  expect((await boss.post(`/invoices/${invoiceId}/finalize`)).status).toBe(200);
  const paid = await boss.post(`/invoices/${invoiceId}/payments`).send({ amount: 300, method: 'cash' });
  expect(paid.status).toBe(201);
  expect(paid.body.data.invoice.status).toBe('partially_paid');

  const dash = (await boss.get('/org/dashboard')).body.data;
  expect(dash.stats.totalDoctors).toBe(2);
  expect(dash.stats.totalAppointments).toBe(1);
  expect(dash.stats.todayAppointments).toBe(1);
  expect(dash.stats.completedAppointments).toBe(1);
  expect(dash.stats.totalRevenue).toBe(300);
  expect(dash.stats.pendingPayments).toBeGreaterThan(0);
  expect(dash.recentTransactions).toHaveLength(1);
  expect(dash.todayAppointmentsList).toHaveLength(1);
  expect(dash.patients).toBeUndefined();
  expect(dash.stats.totalPatients).toBe(1);
});
