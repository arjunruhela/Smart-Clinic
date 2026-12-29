// Shared helpers for organization (Clinic) payloads.

const ORG_FIELDS = [
  'name', 'type', 'description', 'address', 'city', 'state', 'pincode', 'phone', 'email',
  'website', 'logoUrl', 'registrationNumber', 'specializations', 'services', 'timings',
  'emergencyPhone', 'utcOffsetMinutes', 'timezone',
];

const slugify = (value = '') => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '').slice(0, 70) || 'organization';

// Converts validated request data into Clinic fields, translating lat/lng into GeoJSON.
function orgData(body = {}) {
  const data = {};
  for (const field of ORG_FIELDS) if (body[field] !== undefined) data[field] = body[field];
  if (body.lat !== undefined && body.lng !== undefined) {
    data.location = { type: 'Point', coordinates: [body.lng, body.lat] };
  }
  return data;
}

// Public-safe representation of an organization used by discovery endpoints.
function publicOrg(doc) {
  const org = doc.toObject ? doc.toObject() : doc;
  const coords = org.location?.coordinates;
  return {
    id: String(org._id),
    name: org.name,
    slug: org.slug,
    type: org.type,
    description: org.description,
    address: org.address,
    city: org.city,
    state: org.state,
    pincode: org.pincode,
    phone: org.phone,
    email: org.email,
    website: org.website,
    logoUrl: org.logoUrl,
    registrationNumber: org.registrationNumber,
    specializations: org.specializations || [],
    services: org.services || [],
    timings: org.timings,
    emergencyPhone: org.emergencyPhone,
    location: Array.isArray(coords) && coords.length === 2 ? { lat: coords[1], lng: coords[0] } : null,
  };
}

module.exports = { ORG_FIELDS, slugify, orgData, publicOrg };
