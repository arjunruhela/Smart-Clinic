const {
  test, before: beforeAll, after: afterAll, beforeEach,
} = require('node:test');
const { expect } = require('expect');
const h = require('./helpers');

let apis;
beforeAll(h.startDb);
afterAll(h.stopDb);

const publicGet = (url) => h.request(h.app).get(`/api${url}`);

beforeEach(async () => {
  await h.resetDb();
  const coastal = await h.makeOrg({
    name: 'Coastal Care Clinic', type: 'clinic', city: 'Mumbai', address: '3 Marine Drive',
    lat: 19.076, lng: 72.8777, specializations: ['General Medicine'],
    doctors: [
      { specialization: 'General Medicine', consultationFee: 400, experienceYears: 5, qualifications: 'MBBS, MD' },
      { specialization: 'Pediatrics', consultationFee: 600, experienceYears: 8, qualifications: 'MBBS, DCH' },
    ],
  });
  const heart = await h.makeOrg({
    name: 'Metro Heart Hospital', type: 'hospital', city: 'Mumbai', address: '100 Linking Road',
    lat: 19.05, lng: 72.865, specializations: ['Cardiology', 'Neurology'],
    doctors: [
      { specialization: 'Cardiology', consultationFee: 1200, experienceYears: 15, qualifications: 'MBBS, MD, DM', registrationNo: 'MCI-9001', bio: 'Interventional cardiologist' },
      { specialization: 'Neurology', consultationFee: 1500, experienceYears: 10, qualifications: 'MBBS, DM' },
    ],
  });
  const glow = await h.makeOrg({
    name: 'Glow Skin Centre', type: 'specialty_center', city: 'Pune', address: '5 FC Road',
    lat: 18.5204, lng: 73.8567, specializations: ['Dermatology'],
    doctors: [{ specialization: 'Dermatology', consultationFee: 700, experienceYears: 7 }],
  });
  const pending = await h.makeOrg({
    name: 'Hidden Oncology Hospital', type: 'hospital', city: 'Nagpur',
    lat: 19.07, lng: 72.88, specializations: ['Oncology'], approvalStatus: 'pending',
    doctors: [{ specialization: 'Oncology', consultationFee: 300, experienceYears: 3 }],
  });
  apis = { coastal, heart, glow, pending };
});

test('nearby search sorts by distance, honours the radius and excludes unapproved organizations', async () => {
  const near = await publicGet('/discover/organizations?lat=19.06&lng=72.87&radiusKm=2.5');
  expect(near.status).toBe(200);
  expect(near.body.meta.total).toBe(2);
  const names = near.body.data.map((o) => o.name);
  expect(names).toEqual(['Metro Heart Hospital', 'Coastal Care Clinic']);
  expect(near.body.data[0].distanceKm).toBeLessThan(near.body.data[1].distanceKm);
  expect(near.body.data[0].doctorCount).toBe(2);
  expect(near.body.data[0].minConsultationFee).toBe(1200);
  expect(near.body.data[1].minConsultationFee).toBe(400);
  expect(near.body.data[0].doctors).toHaveLength(2);
  expect(near.body.data[0].doctors[0].name).toBeTruthy();
  expect(near.body.data[0].owner).toBeUndefined();
  expect(near.body.data[0].doctors[0].user).toBeUndefined();

  const tight = await publicGet('/discover/organizations?lat=19.06&lng=72.87&radiusKm=1.5');
  expect(tight.body.data.map((o) => o.name)).toEqual(['Metro Heart Hospital']);
  // Distance is echoed for each organization; the pending hospital at ~1.6 km never appears.
  expect(tight.body.data[0].distanceKm).toBeCloseTo(1.2, 0);

  const wide = await publicGet('/discover/organizations?lat=19.06&lng=72.87&radiusKm=200');
  expect(wide.body.data.map((o) => o.name)).toEqual(['Metro Heart Hospital', 'Coastal Care Clinic', 'Glow Skin Centre']);
  expect(wide.body.data.every((o) => o.name !== 'Hidden Oncology Hospital')).toBe(true);
});

test('manual city search and text query work without coordinates', async () => {
  const pune = await publicGet('/discover/organizations?city=Pune');
  expect(pune.status).toBe(200);
  expect(pune.body.data.map((o) => o.name)).toEqual(['Glow Skin Centre']);
  expect(pune.body.data[0].distanceKm).toBeUndefined();

  const hospital = await publicGet('/discover/organizations?q=heart');
  expect(hospital.body.data.map((o) => o.name)).toEqual(['Metro Heart Hospital']);

  const bySpecialization = await publicGet('/discover/organizations?q=oncology');
  expect(bySpecialization.body.data).toHaveLength(0); // only the pending org offers it

  const badCoords = await publicGet('/discover/organizations?lat=19.06');
  expect(badCoords.status).toBe(400);
  const unknownParam = await publicGet('/discover/organizations?sort=asc');
  expect(unknownParam.status).toBe(400);
});

test('organization filters cover type, specialization, doctor name and fee range', async () => {
  const names = async (query) => (await publicGet(`/discover/organizations?${query}`)).body.data.map((o) => o.name);

  expect(await names('type=hospital')).toEqual(['Metro Heart Hospital']);
  expect(await names('type=specialty_center')).toEqual(['Glow Skin Centre']);
  // Pediatrics is offered through a doctor rather than an organization tag.
  expect(await names('specialization=Pediatrics')).toEqual(['Coastal Care Clinic']);
  expect(await names('specialization=Dermatology')).toEqual(['Glow Skin Centre']);
  expect(await names('specialization=Cardiology&type=hospital')).toEqual(['Metro Heart Hospital']);
  expect(await names(`doctor=${encodeURIComponent('metroheartho-doc0')}`)).toEqual(['Metro Heart Hospital']);
  expect(await names('minFee=800')).toEqual(['Metro Heart Hospital']);
  expect(await names('maxFee=500')).toEqual(['Coastal Care Clinic']);
  expect((await names('minFee=600&maxFee=800')).sort()).toEqual(['Coastal Care Clinic', 'Glow Skin Centre']);
  expect(await names('minFee=600&maxFee=800&type=specialty_center')).toEqual(['Glow Skin Centre']);
  expect(await names('city=Mumbai&specialization=Neurology')).toEqual(['Metro Heart Hospital']);
});

test('organization detail exposes public information and doctors of approved organizations only', async () => {
  const heart = apis.heart;
  const res = await publicGet(`/discover/organizations/${heart.clinic._id}`);
  expect(res.status).toBe(200);
  expect(res.body.data.name).toBe('Metro Heart Hospital');
  expect(res.body.data.location).toEqual({ lat: 19.05, lng: 72.865 });
  expect(res.body.data.doctors).toHaveLength(2);
  const cardio = res.body.data.doctors.find((d) => d.specialization === 'Cardiology');
  expect(cardio.consultationFee).toBe(1200);
  expect(cardio.qualifications).toBe('MBBS, MD, DM');
  expect(cardio.bio).toBe('Interventional cardiologist');
  expect(cardio.registrationNo).toBe('MCI-9001');
  expect(cardio.user).toBeUndefined();
  expect(res.body.data.owner).toBeUndefined();
  expect(res.body.data.reviewedBy).toBeUndefined();

  expect((await publicGet(`/discover/organizations/${apis.pending.clinic._id}`)).status).toBe(404);
  expect((await publicGet('/discover/organizations/ffffffffffffffffffffffff')).status).toBe(404);
  expect((await publicGet('/discover/organizations/not-an-id')).status).toBe(400);
});

test('doctor discovery filters, sorts and reports open slots for a date', async () => {
  const heartDocs = await publicGet(`/discover/doctors?orgId=${apis.heart.clinic._id}&sort=experience`);
  expect(heartDocs.status).toBe(200);
  expect(heartDocs.body.data.map((d) => d.specialization)).toEqual(['Cardiology', 'Neurology']);
  expect(heartDocs.body.data[0].org.name).toBe('Metro Heart Hospital');
  expect(heartDocs.body.data[0].user).toBeUndefined();

  const lowFirst = await publicGet(`/discover/doctors?orgId=${apis.heart.clinic._id}&sort=fee_low`);
  expect(lowFirst.body.data.map((d) => d.consultationFee)).toEqual([1200, 1500]);
  const highFirst = await publicGet(`/discover/doctors?orgId=${apis.heart.clinic._id}&sort=fee_high`);
  expect(highFirst.body.data.map((d) => d.consultationFee)).toEqual([1500, 1200]);

  const bySpecialization = await publicGet('/discover/doctors?specialization=Cardiology');
  expect(bySpecialization.body.data.map((d) => d.name)).toEqual(['metroheartho-doc0']);
  const byText = await publicGet('/discover/doctors?q=Pediatric');
  expect(byText.body.data.map((d) => d.specialization)).toEqual(['Pediatrics']);
  const byOrgName = await publicGet('/discover/doctors?q=Glow');
  expect(byOrgName.body.data.map((d) => d.specialization)).toEqual(['Dermatology']);
  const byCity = await publicGet('/discover/doctors?city=Pune');
  expect(byCity.body.data.map((d) => d.specialization)).toEqual(['Dermatology']);
  const byFee = await publicGet('/discover/doctors?minFee=700&maxFee=1200&sort=fee_low');
  expect(byFee.body.data.map((d) => d.consultationFee)).toEqual([700, 1200]);
  // Nothing from the unapproved organization.
  expect((await publicGet(`/discover/doctors?orgId=${apis.pending.clinic._id}`)).body.data).toHaveLength(0);
  expect((await publicGet('/discover/doctors?q=Oncology')).body.data).toHaveLength(0);
  expect((await publicGet('/discover/doctors?limit=1&page=2')).body.data).toHaveLength(1);
  expect((await publicGet('/discover/doctors?sort=unknown')).status).toBe(400);

  // Date filter: report open slots and shrink when one is booked.
  const date = h.dateIn(3);
  const withSlots = await publicGet(`/discover/doctors?orgId=${apis.heart.clinic._id}&date=${date}`);
  expect(withSlots.status).toBe(200);
  expect(withSlots.body.data).toHaveLength(2);
  for (const item of withSlots.body.data) {
    expect(item.slotsAvailable).toBe(16); // 09:00-13:00 in 15 minute steps
    expect(item.availableSlots).toHaveLength(8);
    expect(item.availableSlots[0].startAt).toMatch(/Z$/);
  }
  const cardio = withSlots.body.data.find((d) => d.specialization === 'Cardiology');

  // Book the first slot as a real patient through the existing endpoint.
  const bcrypt = require('bcrypt');
  const User = require('../src/models/User');
  const asha = await User.create({
    name: 'Discovery Patient', email: 'discovery@test.dev', role: 'patient',
    passwordHash: await bcrypt.hash(h.PASSWORD, 4),
  });
  const token = await h.login(asha.email);
  const booking = await h.as(token).post('/appointments').send({ doctorId: cardio.id, startAt: cardio.availableSlots[0].startAt });
  expect(booking.status).toBe(201);
  expect(String(booking.body.data.clinic)).toBe(String(apis.heart.clinic._id));

  const afterBooking = await publicGet(`/discover/doctors?orgId=${apis.heart.clinic._id}&date=${date}`);
  const cardioAfter = afterBooking.body.data.find((d) => d.specialization === 'Cardiology');
  const neuroAfter = afterBooking.body.data.find((d) => d.specialization === 'Neurology');
  expect(cardioAfter.slotsAvailable).toBe(15);
  expect(cardioAfter.availableSlots.map((s) => s.startAt)).not.toContain(cardio.availableSlots[0].startAt);
  expect(neuroAfter.slotsAvailable).toBe(16);
  const myAppointments = (await h.as(token).get('/appointments')).body.data;
  expect(myAppointments).toHaveLength(1);
  expect(myAppointments[0].clinic.name).toBe('Metro Heart Hospital');
});

test('doctor profile includes availability, next open slot and stays private for pending organizations', async () => {
  const cardio = apis.heart.doctors[0].doctor;
  const res = await publicGet(`/discover/doctors/${cardio._id}`);
  expect(res.status).toBe(200);
  const data = res.body.data;
  expect(data.name).toBe('metroheartho-doc0');
  expect(data.specialization).toBe('Cardiology');
  expect(data.consultationFee).toBe(1200);
  expect(data.experienceYears).toBe(15);
  expect(data.qualifications).toBe('MBBS, MD, DM');
  expect(data.registrationNo).toBe('MCI-9001');
  expect(data.bio).toBe('Interventional cardiologist');
  expect(data.org.name).toBe('Metro Heart Hospital');
  expect(data.org.address).toBe('100 Linking Road');
  expect(data.org.city).toBe('Mumbai');
  expect(data.availability).toHaveLength(7);
  expect(data.availability[0]).toMatchObject({ kind: 'weekly', startTime: '09:00', endTime: '13:00', slotMinutes: 15 });
  expect(data.nextAvailable).toBeTruthy();
  expect(data.nextAvailable.date >= h.dateIn(0)).toBe(true);
  expect(data.nextAvailable.total).toBeGreaterThan(0);
  expect(data.nextAvailable.slots.length).toBeGreaterThan(0);
  expect(data.email).toBeUndefined();
  expect(data.user).toBeUndefined();

  const pendingDoctor = apis.pending.doctors[0].doctor;
  expect((await publicGet(`/discover/doctors/${pendingDoctor._id}`)).status).toBe(404);
  expect((await publicGet('/discover/doctors/ffffffffffffffffffffffff')).status).toBe(404);
});

test('meta lists filter options from approved organizations only', async () => {
  const res = await publicGet('/discover/meta');
  expect(res.status).toBe(200);
  expect(res.body.data.specializations).toEqual(expect.arrayContaining([
    'Cardiology', 'Dermatology', 'General Medicine', 'Neurology', 'Pediatrics',
  ]));
  expect(res.body.data.specializations).not.toContain('Oncology');
  expect(res.body.data.cities).toEqual(expect.arrayContaining(['Mumbai', 'Pune']));
  expect(res.body.data.cities).not.toContain('Nagpur');
  expect(res.body.data.types).toEqual(['hospital', 'clinic', 'diagnostic_center', 'specialty_center']);
});
