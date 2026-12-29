const Clinic = require('../models/Clinic');
const Doctor = require('../models/Doctor');
const User = require('../models/User');
const DoctorAvailability = require('../models/DoctorAvailability');
const ApiError = require('../utils/apiError');
const time = require('../utils/time');
const { ok } = require('../utils/respond');
const { openSlots, openSlotsForDoctors } = require('../services/availabilityService');
const { publicOrg } = require('../utils/org');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Great-circle distance in kilometres (used only if the 2dsphere index is unavailable).
function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a = Math.sin(dLat / 2) ** 2
    + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const doctorCard = (doctor) => ({
  id: String(doctor._id),
  name: doctor.user?.name || 'Doctor',
  specialization: doctor.specialization,
  qualifications: doctor.qualifications,
  experienceYears: doctor.experienceYears ?? 0,
  consultationFee: doctor.consultationFee ?? 0,
  languages: doctor.languages || [],
});

async function buildOrgMatch(filters) {
  const match = { approvalStatus: 'approved', isActive: true };
  const and = [];
  if (filters.city) match.city = new RegExp(`^${escapeRegex(filters.city)}$`, 'i');
  if (filters.type) match.type = filters.type;
  if (filters.q) {
    const re = new RegExp(escapeRegex(filters.q), 'i');
    and.push({
      $or: [{ name: re }, { city: re }, { description: re }, { specializations: re }, { services: re }],
    });
  }
  const specRe = filters.specialization ? new RegExp(`^${escapeRegex(filters.specialization)}$`, 'i') : null;
  const doctorLevel = Boolean(filters.doctor) || filters.minFee !== undefined || filters.maxFee !== undefined;

  if (specRe && !doctorLevel) {
    // An organization matches a specialization through its own tags or through its doctors.
    const doctorClinics = await Doctor.distinct('clinic', { isActive: true, specialization: specRe });
    and.push({ $or: [{ specializations: specRe }, { _id: { $in: doctorClinics } }] });
  }

  if (doctorLevel) {
    const doctorQuery = { isActive: true };
    if (specRe) doctorQuery.specialization = specRe;
    if (filters.doctor) {
      const userIds = await User.find({ role: 'doctor', name: new RegExp(escapeRegex(filters.doctor), 'i') }).distinct('_id');
      doctorQuery.user = { $in: userIds };
    }
    if (filters.minFee !== undefined || filters.maxFee !== undefined) {
      doctorQuery.consultationFee = {
        ...(filters.minFee !== undefined && { $gte: filters.minFee }),
        ...(filters.maxFee !== undefined && { $lte: filters.maxFee }),
      };
    }
    const clinicIds = await Doctor.distinct('clinic', doctorQuery);
    match._id = { $in: clinicIds };
  }

  if (and.length) match.$and = and;
  return match;
}

async function enrichOrganizations(docs) {
  const ids = docs.map((doc) => doc._id);
  const doctors = ids.length
    ? await Doctor.find({ clinic: { $in: ids }, isActive: true }).populate('user', 'name isActive').sort({ experienceYears: -1, consultationFee: 1 }).lean()
    : [];
  const byClinic = new Map();
  for (const doctor of doctors) {
    if (!doctor.user || doctor.user.isActive === false) continue;
    const key = String(doctor.clinic);
    if (!byClinic.has(key)) byClinic.set(key, []);
    byClinic.get(key).push(doctorCard(doctor));
  }
  return docs.map((doc) => {
    const base = publicOrg(doc);
    const list = byClinic.get(String(doc._id)) || [];
    const fees = list.map((d) => d.consultationFee).filter((n) => typeof n === 'number');
    const distanceKm = doc.distanceMeters != null
      ? Math.round((doc.distanceMeters / 1000) * 10) / 10
      : (doc.distanceKm != null ? Math.round(doc.distanceKm * 10) / 10 : undefined);
    return {
      ...base,
      ...(distanceKm !== undefined && { distanceKm }),
      doctorCount: list.length,
      minConsultationFee: fees.length ? Math.min(...fees) : null,
      doctors: list.slice(0, 4),
    };
  });
}

/* ----------------------- GET /discover/organizations ----------------------- */

exports.listOrganizations = async (req, res) => {
  const filters = req.valid.query;
  const { page, limit } = filters;
  const match = await buildOrgMatch(filters);
  const hasGeo = filters.lat !== undefined && filters.lng !== undefined;
  let rows;
  let total;

  if (hasGeo) {
    const radiusKm = filters.radiusKm ?? 10;
    const near = { type: 'Point', coordinates: [filters.lng, filters.lat] };
    try {
      const aggregated = await Clinic.aggregate([
        {
          $geoNear: {
            near, distanceField: 'distanceMeters', maxDistance: radiusKm * 1000, spherical: true, query: match,
          },
        },
      ]);
      total = aggregated.length;
      rows = aggregated.slice((page - 1) * limit, page * limit);
    } catch {
      // A fresh database may not have finished building the 2dsphere index yet.
      const all = await Clinic.find(match).lean();
      const maxMeters = radiusKm * 1000;
      const nearRows = [];
      for (const doc of all) {
        const coords = doc.location?.coordinates;
        if (!Array.isArray(coords) || coords.length !== 2) continue;
        const km = haversineKm(filters.lat, filters.lng, coords[1], coords[0]);
        if (km * 1000 <= maxMeters) nearRows.push({ ...doc, distanceKm: km });
      }
      nearRows.sort((a, b) => a.distanceKm - b.distanceKm);
      total = nearRows.length;
      rows = nearRows.slice((page - 1) * limit, page * limit);
    }
  } else {
    const [items, count] = await Promise.all([
      Clinic.find(match).sort({ name: 1 }).skip((page - 1) * limit).limit(limit).lean(),
      Clinic.countDocuments(match),
    ]);
    rows = items;
    total = count;
  }

  ok(res, await enrichOrganizations(rows), 200, { page, limit, total });
};

/* -------------------- GET /discover/organizations/:id -------------------- */

exports.getOrganization = async (req, res) => {
  const clinic = await Clinic.findOne({ _id: req.valid.params.id, approvalStatus: 'approved', isActive: true });
  if (!clinic) throw ApiError.notFound('Organization');
  const doctorDocs = await Doctor.find({ clinic: clinic._id, isActive: true }).populate('user', 'name isActive').sort({ experienceYears: -1 }).lean();
  const doctors = doctorDocs.filter((d) => d.user && d.user.isActive !== false).map((d) => ({
    ...doctorCard(d),
    bio: d.bio,
    registrationNo: d.registrationNo,
  }));
  ok(res, { ...publicOrg(clinic), doctors });
};

/* -------------------------- GET /discover/doctors -------------------------- */

exports.listDoctors = async (req, res) => {
  const {
    page, limit, q, specialization, orgId, clinicId, city, minFee, maxFee, date, sort,
  } = req.valid.query;

  const orgFilter = { approvalStatus: 'approved', isActive: true };
  if (orgId || clinicId) orgFilter._id = orgId || clinicId;
  if (city) orgFilter.city = new RegExp(`^${escapeRegex(city)}$`, 'i');
  const orgs = await Clinic.find(orgFilter).select('_id name').lean();
  if (!orgs.length) {
    ok(res, [], 200, { page, limit, total: 0 });
    return;
  }

  const doctorQuery = { isActive: true, clinic: { $in: orgs.map((o) => o._id) } };
  if (specialization) doctorQuery.specialization = new RegExp(`^${escapeRegex(specialization)}$`, 'i');
  if (minFee !== undefined || maxFee !== undefined) {
    doctorQuery.consultationFee = {
      ...(minFee !== undefined && { $gte: minFee }),
      ...(maxFee !== undefined && { $lte: maxFee }),
    };
  }
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    const userIds = await User.find({ role: 'doctor', name: re }).distinct('_id');
    const orgNameIds = orgs.filter((o) => re.test(o.name)).map((o) => o._id);
    doctorQuery.$or = [{ user: { $in: userIds } }, { specialization: re }, { clinic: { $in: orgNameIds } }];
  }

  const docs = await Doctor.find(doctorQuery)
    .populate('user', 'name isActive')
    .populate('clinic', 'name type address city state pincode phone logoUrl utcOffsetMinutes timezone')
    .lean();
  let list = docs.filter((d) => d.user && d.user.isActive !== false && d.clinic);

  if (date) {
    // Batch availability for all filtered doctors in a fixed number of queries, then sort and
    // paginate once instead of issuing sequential per-doctor queries.
    const slotMap = await openSlotsForDoctors(list, date);
    const available = [];
    for (const doctor of list) {
      const slots = slotMap.get(String(doctor._id)) || [];
      if (!slots.length) continue;
      available.push({
        ...doctor,
        availableSlots: slots.slice(0, 8).map((s) => ({ startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString() })),
        slotsAvailable: slots.length,
      });
    }
    list = available;
  }

  const sorters = {
    fee_low: (a, b) => (a.consultationFee ?? 0) - (b.consultationFee ?? 0),
    fee_high: (a, b) => (b.consultationFee ?? 0) - (a.consultationFee ?? 0),
    experience: (a, b) => (b.experienceYears ?? 0) - (a.experienceYears ?? 0),
  };
  const sorter = sorters[sort] || ((a, b) => ((b.experienceYears ?? 0) - (a.experienceYears ?? 0))
    || String(a.user?.name || '').localeCompare(String(b.user?.name || '')));
  list.sort(sorter);

  const total = list.length;
  const items = list.slice((page - 1) * limit, page * limit).map((d) => ({
    id: String(d._id),
    name: d.user.name,
    specialization: d.specialization,
    qualifications: d.qualifications,
    bio: d.bio,
    experienceYears: d.experienceYears ?? 0,
    consultationFee: d.consultationFee ?? 0,
    languages: d.languages || [],
    ...(date && { availableSlots: d.availableSlots, slotsAvailable: d.slotsAvailable }),
    org: {
      id: String(d.clinic._id),
      name: d.clinic.name,
      type: d.clinic.type,
      address: d.clinic.address,
      city: d.clinic.city,
      state: d.clinic.state,
      pincode: d.clinic.pincode,
      phone: d.clinic.phone,
      logoUrl: d.clinic.logoUrl,
    },
  }));
  ok(res, items, 200, { page, limit, total });
};

/* ----------------------- GET /discover/doctors/:id ----------------------- */

exports.getDoctor = async (req, res) => {
  const doctor = await Doctor.findById(req.valid.params.id).populate('user', 'name isActive').populate('clinic').lean();
  const clinic = doctor?.clinic;
  if (!doctor || !doctor.user || doctor.user.isActive === false || !clinic
    || clinic.approvalStatus !== 'approved' || !clinic.isActive) {
    throw ApiError.notFound('Doctor');
  }
  const today = time.localDateFor(new Date(), clinic);
  const [windows, leaves] = await Promise.all([
    DoctorAvailability.find({ doctor: doctor._id, kind: 'weekly' })
      .select('kind dayOfWeek startTime endTime slotMinutes').sort({ dayOfWeek: 1, startTime: 1 }).lean(),
    DoctorAvailability.find({ doctor: doctor._id, kind: 'leave', endDate: { $gte: today } })
      .select('kind startDate endDate').sort({ startDate: 1 }).lean(),
  ]);

  // Next day with an open slot within the next two weeks, to power "Book now" shortcuts.
  let nextAvailable = null;
  for (let i = 0; i < 14 && !nextAvailable; i += 1) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) + i * 86400000).toISOString().slice(0, 10);
    const slots = await openSlots(doctor, clinic, date);
    if (slots.length) {
      nextAvailable = {
        date,
        total: slots.length,
        slots: slots.slice(0, 6).map((s) => ({ startAt: s.startAt.toISOString(), endAt: s.endAt.toISOString() })),
      };
    }
  }

  ok(res, {
    ...doctorCard({ ...doctor, user: doctor.user }),
    bio: doctor.bio,
    registrationNo: doctor.registrationNo,
    room: doctor.room,
    org: publicOrg(clinic),
    availability: windows,
    leaves,
    nextAvailable,
  });
};

/* ------------------------------ GET /discover/meta ------------------------------ */

exports.meta = async (_req, res) => {
  const orgs = await Clinic.find({ approvalStatus: 'approved', isActive: true }).select('_id specializations city').lean();
  const orgIds = orgs.map((o) => o._id);
  const doctorSpecs = orgIds.length
    ? await Doctor.distinct('specialization', { isActive: true, clinic: { $in: orgIds } })
    : [];
  const specializations = [...new Set([
    ...orgs.flatMap((o) => o.specializations || []),
    ...doctorSpecs,
  ].map((s) => String(s).trim()).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const cities = [...new Set(orgs.map((o) => o.city).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  ok(res, { specializations, cities, types: Clinic.ORG_TYPES });
};

exports._internal = { haversineKm, buildOrgMatch, enrichOrganizations };
