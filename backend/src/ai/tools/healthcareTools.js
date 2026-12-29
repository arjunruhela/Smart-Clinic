const Clinic = require('../../models/Clinic');
const Doctor = require('../../models/Doctor');
const User = require('../../models/User');
const Appointment = require('../../models/Appointment');
const ApiError = require('../../utils/apiError');
const time = require('../../utils/time');
const { openSlots } = require('../../services/availabilityService');
const { SPECIALIZATION_SYNONYMS } = require('../config/lexicon');
const { parseBookingDate, rangeFromRequest } = require('../services/dateRangeService');

const { MINUTE } = time;
const DEFAULT_OFFSET = 330;
const CLINIC_CARD_FIELDS = 'name type address city state pincode phone emergencyPhone timings logoUrl utcOffsetMinutes location specializations services';
const DAY = 86400000;

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const shiftDate = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY).toISOString().slice(0, 10);

function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const roundKm = (km) => Math.round(km * 10) / 10;

function distanceTo(org, lat, lng) {
  const coords = org.location?.coordinates;
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Array.isArray(coords) || coords.length !== 2) return null;
  return haversineKm(lat, lng, coords[1], coords[0]);
}

const publicOrgCard = (org, distanceKm) => ({
  id: String(org._id),
  name: org.name,
  // `type` is reserved for the chat card discriminator ('organization'); keep the facility kind separately.
  orgType: org.type,
  address: org.address,
  city: org.city || '',
  state: org.state || '',
  pincode: org.pincode || '',
  phone: org.phone || '',
  emergencyPhone: org.emergencyPhone || '',
  timings: org.timings || '',
  specializations: org.specializations || [],
  services: org.services || [],
  logoUrl: org.logoUrl || null,
  url: '/nearby',
  ...(distanceKm != null && { distanceKm: roundKm(distanceKm) }),
});

function doctorCard(doctor, org, distanceKm) {
  return {
    id: String(doctor._id),
    name: doctor.user?.name || 'Doctor',
    specialization: doctor.specialization || 'General',
    qualifications: doctor.qualifications || '',
    experienceYears: doctor.experienceYears ?? 0,
    consultationFee: doctor.consultationFee ?? 0,
    languages: doctor.languages || [],
    room: doctor.room || '',
    org: org ? {
      id: String(org._id),
      name: org.name,
      type: org.type,
      address: org.address,
      city: org.city || '',
      state: org.state || '',
      phone: org.phone || '',
    } : null,
    ...(distanceKm != null && { distanceKm: roundKm(distanceKm) }),
    url: `/doctors/${doctor._id}`,
  };
}

/** Formats a slot instant into the organization's local date/time for display. */
function formatSlot(startAt, endAt, offsetMinutes = DEFAULT_OFFSET) {
  const start = new Date(startAt);
  const end = new Date(endAt);
  const local = new Date(start.getTime() + offsetMinutes * MINUTE).toISOString();
  const hh24 = Number(local.slice(11, 13));
  const suffix = hh24 >= 12 ? 'PM' : 'AM';
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return {
    startAt: start.toISOString(),
    endAt: end.toISOString(),
    date: local.slice(0, 10),
    time: local.slice(11, 16),
    label: `${hh12}:${local.slice(14, 16)} ${suffix}`,
  };
}

/** Approved, active organizations matching optional text / city / type / specialization / location. */
async function searchOrganizations({
  lat, lng, radiusKm = 25, city, q, type, specialization, limit = 5,
} = {}) {
  const match = { approvalStatus: 'approved', isActive: true };
  if (type) match.type = type;
  if (city) match.city = new RegExp(`^${escapeRegex(city)}$`, 'i');
  const and = [];
  const clauses = [];
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    clauses.push({ name: re }, { city: re }, { type: re }, { specializations: re }, { services: re }, { description: re });
  }
  if (specialization) {
    const re = new RegExp(`^${escapeRegex(specialization)}$`, 'i');
    const doctorClinics = await Doctor.distinct('clinic', { isActive: true, specialization: re });
    clauses.push({ specializations: re }, { _id: { $in: doctorClinics } });
  }
  if (clauses.length) and.push({ $or: clauses });
  if (and.length) match.$and = and;

  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng);
  const query = Clinic.find(match).select(CLINIC_CARD_FIELDS).lean();
  let docs = await query;
  const withDistance = docs.map((doc) => ({ doc, km: hasGeo ? distanceTo(doc, lat, lng) : null }));
  let filtered = hasGeo
    ? withDistance.filter((item) => item.km != null && item.km <= radiusKm)
    : withDistance;
  if (hasGeo) filtered.sort((a, b) => a.km - b.km || a.doc.name.localeCompare(b.doc.name));
  else filtered.sort((a, b) => a.doc.name.localeCompare(b.doc.name));
  const total = filtered.length;
  filtered = filtered.slice(0, Math.max(1, Math.min(20, limit)));

  const ids = filtered.map((item) => item.doc._id);
  const doctors = ids.length
    ? await Doctor.find({ clinic: { $in: ids }, isActive: true }).populate('user', 'name isActive').lean()
    : [];
  const byClinic = new Map();
  for (const doctor of doctors) {
    if (!doctor.user || doctor.user.isActive === false) continue;
    const key = String(doctor.clinic);
    if (!byClinic.has(key)) byClinic.set(key, []);
    byClinic.get(key).push(doctor);
  }
  const cards = filtered.map(({ doc, km }) => {
    const list = byClinic.get(String(doc._id)) || [];
    const fees = list.map((d) => d.consultationFee).filter((n) => Number.isFinite(n));
    const sortByExperience = [...list].sort((a, b) => (b.experienceYears ?? 0) - (a.experienceYears ?? 0));
    return {
      ...publicOrgCard(doc, km),
      doctorCount: list.length,
      minConsultationFee: fees.length ? Math.min(...fees) : null,
      doctors: sortByExperience.slice(0, 3).map((doctor) => doctorCard(doctor, null, km)),
    };
  });
  return { organizations: cards, total };
}

/** Resolves a free-text city / pincode / organization name against real approved organizations. */
async function resolveCity(text) {
  const value = String(text || '').trim();
  if (!value) return undefined;
  const cities = await Clinic.distinct('city', { approvalStatus: 'approved', isActive: true });
  const lower = value.toLowerCase();
  return cities.find((city) => city && lower.includes(String(city).toLowerCase()))
    || cities.find((city) => city && String(city).toLowerCase().includes(lower))
    || undefined;
}

const CITY_STOPWORDS = new Set([
  'the', 'a', 'an', 'my', 'me', 'near', 'nearby', 'around', 'this', 'that', 'town', 'city',
  'clinic', 'clinics', 'hospital', 'hospitals', 'doctor', 'doctors', 'tomorrow', 'today',
  'morning', 'afternoon', 'evening', 'night', 'next', 'coming', 'monday', 'tuesday',
  'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
]);

/**
 * Like resolveCity, but when the user explicitly names a place ("in Chennai") that is not a
 * known city in our database, returns that name so callers report zero matches instead of
 * silently showing organizations from other cities.
 */
async function resolveRequestedCity(text) {
  const resolved = await resolveCity(text);
  if (resolved) return resolved;
  const raw = String(text || '');
  const match = raw.match(/\b(?:in|at)\s+([A-Za-z][A-Za-z-]{2,}(?:\s+[A-Za-z][A-Za-z-]{2,})?)/);
  if (!match) return undefined;
  const words = match[1].trim().split(/\s+/);
  if (CITY_STOPWORDS.has(words[0].toLowerCase())) return undefined;
  const candidate = words.filter((word) => !CITY_STOPWORDS.has(word.toLowerCase())).slice(0, 2).join(' ');
  return candidate || undefined;
}

/** Active doctors across approved, active organizations, with real open-slot previews. */
async function searchDoctors({
  q, specialization, city, lat, lng, radiusKm = 25, date, limit = 5, withAvailability = true, orgId,
} = {}) {
  const orgMatch = { approvalStatus: 'approved', isActive: true };
  if (orgId) orgMatch._id = orgId;
  if (city) orgMatch.city = new RegExp(`^${escapeRegex(city)}$`, 'i');
  let orgs = await Clinic.find(orgMatch).select(CLINIC_CARD_FIELDS).lean();
  const hasGeo = Number.isFinite(lat) && Number.isFinite(lng);
  if (hasGeo) {
    orgs = orgs
      .map((org) => ({ org, km: distanceTo(org, lat, lng) }))
      .filter((item) => item.km != null && item.km <= radiusKm);
  }
  if (!orgs.length) return { doctors: [], total: 0 };
  const orgById = new Map(orgs.map((item) => [String((item.org || item)._id), item]));
  const orgIds = orgs.map((item) => (item.org || item)._id);

  const doctorQuery = { isActive: true, clinic: { $in: orgIds } };
  if (specialization) doctorQuery.specialization = new RegExp(`^${escapeRegex(specialization)}$`, 'i');
  if (q) {
    const cleaned = String(q).replace(/^dr\.?\s+/i, '').trim();
    if (cleaned) {
      const re = new RegExp(escapeRegex(cleaned), 'i');
      const userIds = await User.find({ role: 'doctor', name: re }).distinct('_id');
      doctorQuery.$or = [{ user: { $in: userIds } }, { specialization: re }];
    }
  }
  const docs = await Doctor.find(doctorQuery).populate('user', 'name isActive').lean();
  let list = docs.filter((doc) => doc.user && doc.user.isActive !== false && doc.user.name)
    .map((doc) => {
      const item = orgById.get(String(doc.clinic));
      const org = item?.org || item;
      return { doctor: doc, org, km: item?.km ?? null };
    });
  const comparators = [
    (a, b) => ((b.doctor.experienceYears ?? 0) - (a.doctor.experienceYears ?? 0))
      || ((a.doctor.consultationFee ?? 0) - (b.doctor.consultationFee ?? 0))
      || String(a.doctor.user?.name || '').localeCompare(String(b.doctor.user?.name || '')),
  ];
  if (hasGeo) comparators.unshift((a, b) => (a.km ?? Infinity) - (b.km ?? Infinity));
  // Compare in priority order: first non-zero result wins.
  list.sort((a, b) => {
    for (const compare of comparators) {
      const result = compare(a, b);
      if (result) return result;
    }
    return 0;
  });
  const total = list.length;
  const capped = list.slice(0, Math.max(1, Math.min(20, limit)));

  const results = [];
  for (const { doctor, org, km } of capped) {
    const card = doctorCard(doctor, org, km);
    if (withAvailability) {
      const offset = org.utcOffsetMinutes ?? DEFAULT_OFFSET;
      const today = time.localDate(new Date(), offset);
      let preview = null;
      if (date) {
        const slots = await openSlots(doctor, org, date);
        if (slots.length) preview = { date, count: slots.length, first: formatSlot(slots[0].startAt, slots[0].endAt, offset) };
      } else {
        for (let i = 0; i < 5 && !preview; i += 1) {
          const day = shiftDate(today, i);
          const slots = await openSlots(doctor, org, day);
          if (slots.length) preview = { date: day, count: slots.length, first: formatSlot(slots[0].startAt, slots[0].endAt, offset) };
        }
      }
      card.nextAvailable = preview;
    }
    results.push(card);
  }
  return { doctors: results, total, orgs: orgs.map((item) => item.org || item) };
}

/** Lists real, in-use specializations and cities from approved organizations and their doctors. */
async function listSpecializations() {
  const orgs = await Clinic.find({ approvalStatus: 'approved', isActive: true }).select('_id specializations').lean();
  const doctorSpecs = orgs.length
    ? await Doctor.distinct('specialization', { isActive: true, clinic: { $in: orgs.map((org) => org._id) } })
    : [];
  return [...new Set([...orgs.flatMap((org) => org.specializations || []), ...doctorSpecs]
    .map((value) => String(value).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

async function listCities() {
  const cities = await Clinic.distinct('city', { approvalStatus: 'approved', isActive: true });
  return [...new Set(cities.map((value) => String(value || '').trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

const SPECIALIZATION_STOPWORDS = new Set(['medicine', 'general', 'and', 'the', 'for', 'care', 'clinic']);

/**
 * Matches free text ("skin doctor", "heart specialist", "dermatology") to a real specialization
 * that exists in the database. Returns the database spelling when found.
 */
async function matchSpecialization(text) {
  const raw = String(text || '').toLowerCase();
  if (!raw.trim()) return { specialization: null, known: [] };
  const known = await listSpecializations();
  for (const name of known) {
    const lower = name.toLowerCase();
    if (raw.includes(lower)) return { specialization: name, known };
    // match distinctive words for multi-word names ("general medicine" → "medicine")
    const significant = lower.split(/[^a-z]+/).filter((word) => word.length >= 5 && !SPECIALIZATION_STOPWORDS.has(word));
    if (significant.some((word) => new RegExp(`\\b${escapeRegex(word)}\\b`).test(raw))) return { specialization: name, known };
  }
  for (const [canonical, synonyms] of Object.entries(SPECIALIZATION_SYNONYMS)) {
    if (synonyms.some((synonym) => {
      const lower = synonym.toLowerCase();
      // ASCII aliases must match whole words ("ent" must not match "appointments" or "near").
      if (/^[a-z0-9\s.-]+$/.test(lower)) {
        return new RegExp(`(^|[^a-z0-9])${escapeRegex(lower)}([^a-z0-9]|$)`).test(raw);
      }
      return raw.includes(lower);
    })) {
      const actual = known.find((name) => name.toLowerCase() === canonical) || canonical.replace(/\b\w/g, (c) => c.toUpperCase());
      return { specialization: actual, known };
    }
  }
  return { specialization: null, known };
}

async function resolveDoctorById(doctorId) {
  let doctor;
  try {
    doctor = await Doctor.findById(doctorId).populate('user', 'name isActive').lean();
  } catch {
    return null;
  }
  if (!doctor || !doctor.user || doctor.user.isActive === false || !doctor.isActive) return null;
  const org = await Clinic.findOne({ _id: doctor.clinic, approvalStatus: 'approved', isActive: true }).select(CLINIC_CARD_FIELDS).lean();
  if (!org) return null;
  return { doctor, org };
}

/** Finds matching doctors by free-text name (used when confirming a named doctor). */
async function findDoctorsByName(name) {
  const cleaned = String(name || '').replace(/^dr\.?\s+/i, '').trim();
  if (!cleaned) return [];
  const re = new RegExp(escapeRegex(cleaned), 'i');
  const userIds = await User.find({ role: 'doctor', name: re, isActive: true }).distinct('_id');
  if (!userIds.length) return [];
  const docs = await Doctor.find({ user: { $in: userIds }, isActive: true })
    .populate('user', 'name isActive').lean();
  const results = [];
  for (const doctor of docs) {
    if (!doctor.user) continue;
    const org = await Clinic.findOne({ _id: doctor.clinic, approvalStatus: 'approved', isActive: true }).select(CLINIC_CARD_FIELDS).lean();
    if (org) results.push({ doctor, org });
  }
  return results;
}

/**
 * Real active doctors from approved organizations whose name is mentioned in free text.
 * Returns the best-matching tier only (e.g. "Kabir Rao" should not also select another "Rao").
 */
async function findDoctorsMentionedInText(text) {
  const raw = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9\u0900-\u097F]+/g, ' ').trim()} `;
  if (raw.trim().length < 3) return [];
  const docs = await Doctor.find({ isActive: true }).populate('user', 'name isActive').lean();
  const active = docs.filter((doc) => doc.isActive && doc.user && doc.user.isActive !== false && doc.user.name);
  const scored = [];
  for (const doctor of active) {
    const full = String(doctor.user.name).toLowerCase().replace(/\bdr\.?\s*/g, '').replace(/\s+/g, ' ').trim();
    if (!full) continue;
    let score = 0;
    if (raw.includes(` ${full} `)) score = full.length + 10;
    else {
      const tokens = full.split(' ').filter((token) => token.length >= 4);
      const hit = tokens.find((token) => raw.includes(` ${token} `));
      if (hit) score = hit.length;
    }
    if (score > 0) scored.push({ doctor, score });
  }
  if (!scored.length) return [];
  scored.sort((a, b) => b.score - a.score);
  const top = scored[0].score;
  const results = [];
  for (const { doctor } of scored.filter((item) => item.score === top).slice(0, 5)) {
    const org = await Clinic.findOne({ _id: doctor.clinic, approvalStatus: 'approved', isActive: true }).select(CLINIC_CARD_FIELDS).lean();
    if (org) results.push({ doctor, org });
  }
  return results;
}

/* ------------------------------ patient data ------------------------------ */

const APPOINTMENT_POPULATE = [
  { path: 'doctor', select: 'specialization qualifications room consultationFee user clinic', populate: [{ path: 'user', select: 'name' }, { path: 'clinic', select: CLINIC_CARD_FIELDS }] },
  { path: 'clinic', select: CLINIC_CARD_FIELDS },
];

function appointmentCard(appointment) {
  const doctor = appointment.doctor || {};
  const clinic = appointment.clinic || doctor.clinic || {};
  const offset = clinic.utcOffsetMinutes ?? DEFAULT_OFFSET;
  const local = new Date(new Date(appointment.startAt).getTime() + offset * MINUTE).toISOString();
  const hh24 = Number(local.slice(11, 13));
  const hh12 = hh24 % 12 === 0 ? 12 : hh24 % 12;
  return {
    id: String(appointment._id),
    status: appointment.status,
    appointmentType: appointment.type || 'scheduled',
    date: appointment.date || local.slice(0, 10),
    startAt: new Date(appointment.startAt).toISOString(),
    endAt: new Date(appointment.endAt).toISOString(),
    time: local.slice(11, 16),
    timeLabel: `${hh12}:${local.slice(14, 16)} ${hh24 >= 12 ? 'PM' : 'AM'}`,
    reason: appointment.reason || '',
    doctor: {
      id: doctor._id ? String(doctor._id) : null,
      name: doctor.user?.name || 'Doctor',
      specialization: doctor.specialization || 'General',
      consultationFee: doctor.consultationFee ?? 0,
      room: doctor.room || '',
    },
    org: clinic._id || clinic.name ? {
      id: clinic._id ? String(clinic._id) : null,
      name: clinic.name || 'Organization',
      type: clinic.type || 'clinic',
      address: clinic.address || '',
      city: clinic.city || '',
      phone: clinic.phone || '',
    } : null,
  };
}

async function loadOwnedAppointment(userId, appointmentId) {
  const appointment = await Appointment.findOne({ _id: appointmentId, patient: userId }).populate(APPOINTMENT_POPULATE);
  if (!appointment) return null;
  // populate nested clinic on doctor for cards
  return appointment;
}

const toPlainAppointment = (appointment) => {
  const plain = typeof appointment.toObject === 'function' ? appointment.toObject() : appointment;
  return plain;
};

/** The patient's own upcoming appointments (real data only). */
async function patientUpcomingAppointments(userId, { limit = 5, now = new Date() } = {}) {
  const docs = await Appointment.find({
    patient: userId,
    endAt: { $gte: now },
    status: { $in: ['booked', 'checked_in', 'in_progress'] },
  }).sort({ startAt: 1 }).limit(limit).populate(APPOINTMENT_POPULATE);
  return docs.map((doc) => appointmentCard(doc));
}

/** Booked, future appointments the patient can still cancel or reschedule. */
async function patientBookableAppointments(userId, { now = new Date() } = {}) {
  const docs = await Appointment.find({
    patient: userId, status: 'booked', startAt: { $gt: now },
  }).sort({ startAt: 1 }).populate(APPOINTMENT_POPULATE);
  return docs.map((doc) => ({ doc, card: appointmentCard(doc) }));
}

async function getOwnedAppointmentForAssistant(userId, appointmentId) {
  const doc = await Appointment.findOne({ _id: appointmentId, patient: userId }).populate(APPOINTMENT_POPULATE);
  if (!doc) throw ApiError.notFound('Appointment');
  return doc;
}

/** Next open slots for one doctor, optionally restricted to a date or time window. */
async function slotsForDoctor({
  doctor, org, date, window: timeWindow, limit = 8, searchDays = 7, fromDate, now = new Date(),
}) {
  const offset = org.utcOffsetMinutes ?? DEFAULT_OFFSET;
  const today = fromDate || time.localDate(now, offset);
  const dates = [];
  if (date) dates.push(date);
  else for (let i = 0; i < searchDays; i += 1) dates.push(shiftDate(today, i));

  const collect = async (day) => {
    const slots = await openSlots(doctor, org, day);
    return slots
      .filter((slot) => slot.startAt > now)
      .filter((slot) => {
        if (!timeWindow) return true;
        const local = formatSlot(slot.startAt, slot.endAt, offset);
        const hour = Number(local.time.slice(0, 2));
        if (timeWindow === 'morning') return hour < 12;
        if (timeWindow === 'afternoon') return hour >= 12 && hour < 17;
        if (timeWindow === 'evening') return hour >= 17;
        if (timeWindow === 'exact') return true;
        return true;
      })
      .map((slot) => ({ ...formatSlot(slot.startAt, slot.endAt, offset), offsetMinutes: offset }));
  };

  if (date) {
    return { date, slots: (await collect(date)).slice(0, limit), searchedDates: [date] };
  }
  const slots = [];
  const searchedDates = [];
  for (const day of dates) {
    searchedDates.push(day);
    const daySlots = await collect(day);
    slots.push(...daySlots.slice(0, Math.max(0, limit - slots.length)));
    if (slots.length >= limit) break;
  }
  return { date: null, slots, searchedDates };
}

/** Earliest real open slots for each doctor in the next `days` days. */
async function earliestSlotsForDoctors({
  doctors, fromDate, days = 7, timeWindow, limit = 5, now = new Date(),
}) {
  const results = [];
  for (const { doctor, org } of doctors) {
    const offset = org.utcOffsetMinutes ?? DEFAULT_OFFSET;
    const today = fromDate || time.localDate(now, offset);
    let found = null;
    for (let i = 0; i < days && !found; i += 1) {
      const day = shiftDate(today, i);
      const slots = await openSlots(doctor, org, day);
      const usable = slots.filter((slot) => slot.startAt > now).map((slot) => formatSlot(slot.startAt, slot.endAt, offset));
      const matching = timeWindow
        ? usable.filter((slot) => {
          const hour = Number(slot.time.slice(0, 2));
          if (timeWindow === 'morning') return hour < 12;
          if (timeWindow === 'afternoon') return hour >= 12 && hour < 17;
          if (timeWindow === 'evening') return hour >= 17;
          return true;
        })
        : usable;
      if (matching.length) found = { date: day, slot: matching[0], count: matching.length };
    }
    if (found) {
      const card = doctorCard(doctor, org, null);
      results.push({
        ...card,
        earliest: found.slot,
        date: found.date,
        slotsThatDay: found.count,
      });
    }
  }
  results.sort((a, b) => new Date(a.earliest.startAt) - new Date(b.earliest.startAt)
    || a.earliest.startAt.localeCompare(b.earliest.startAt));
  return results.slice(0, limit);
}

module.exports = {
  DEFAULT_OFFSET,
  APPOINTMENT_POPULATE,
  escapeRegex,
  haversineKm,
  publicOrgCard,
  doctorCard,
  formatSlot,
  shiftDate,
  searchOrganizations,
  resolveCity,
  resolveRequestedCity,
  searchDoctors,
  listSpecializations,
  listCities,
  matchSpecialization,
  resolveDoctorById,
  findDoctorsByName,
  findDoctorsMentionedInText,
  appointmentCard,
  loadOwnedAppointment,
  toPlainAppointment,
  patientUpcomingAppointments,
  patientBookableAppointments,
  getOwnedAppointmentForAssistant,
  slotsForDoctor,
  earliestSlotsForDoctors,
  _internal: { parseBookingDate, rangeFromRequest },
};
