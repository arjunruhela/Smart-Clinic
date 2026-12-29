const { z } = require('zod');
const { toMinutes, BUCKET_MINUTES } = require('../utils/time');

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const text = (max, min = 1) => z.string().trim().min(min).max(max);
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'Invalid date');
const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:mm')
  .refine((t) => toMinutes(t) % BUCKET_MINUTES === 0, 'Use 5-minute steps');
const instant = z.string().datetime({ offset: true }).transform((s) => new Date(s));
const email = z.string().trim().toLowerCase().email().max(120);
const phone = z.string().trim().regex(/^\+?[\d\s-]{7,20}$/, 'Invalid phone number');
const password = z.string().min(8).max(72)
  .regex(/[a-z]/, 'Needs a lowercase letter').regex(/[A-Z]/, 'Needs an uppercase letter').regex(/\d/, 'Needs a number');
const paging = { page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(100).default(20) };
const object = (shape) => z.object(shape).strict();
const nonEmpty = (schema) => schema.refine((v) => Object.keys(v).length > 0, 'Provide at least one field');

// Query strings arrive as text; an empty value means "not provided" rather than 0.
const num = (min, max) => z.preprocess(
  (v) => (v === '' || v === null ? undefined : v),
  z.coerce.number().min(min).max(max).optional(),
);
const qText = (max, min = 1) => z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  text(max, min).optional(),
);
const optText = (max) => z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  text(max).optional(),
);

const ORG_TYPES = ['hospital', 'clinic', 'diagnostic_center', 'specialty_center'];
const LOGO_DATA_RE = /^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=\s]{20,400000}$/;
const isHttpsUrl = (value, maxLength = 600) => {
  if (typeof value !== 'string' || value.length > maxLength || /\s/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
};
// Only HTTPS links (never http, never server-fetched) or bounded image data URLs are accepted.
// The PDF renderer never fetches remote logo URLs, which removes the server-side request forgery path.
const logoUrl = z.string().trim().max(401000).refine(
  (value) => LOGO_DATA_RE.test(value) || (value.length <= 600 && isHttpsUrl(value, 600) && /^https:\/\/[^\s]{4,600}$/.test(value)),
  'Logo must be an https:// link (max 600 chars) or a PNG/JPEG/WebP data URL',
);
const websiteUrl = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().max(200).refine((value) => isHttpsUrl(value, 200), 'Website must be a valid https:// URL').optional(),
);
const timezoneName = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().max(64).refine((value) => {
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: value });
      return true;
    } catch {
      return false;
    }
  }, 'Use a valid IANA timezone such as Asia/Kolkata').optional(),
);

const patientProfile = object({
  dateOfBirth: date.optional(),
  gender: z.enum(['female', 'male', 'other', 'undisclosed']).optional(),
  bloodGroup: z.enum(['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']).optional(),
  allergies: z.array(text(60)).max(20).optional(),
  emergencyContact: object({ name: text(80), phone }).optional(),
});

/* ------------------------------- organizations ------------------------------ */

const orgFields = {
  name: text(120, 2),
  type: z.enum(ORG_TYPES).optional(),
  description: optText(2000),
  address: text(250),
  city: text(80, 2),
  state: optText(80),
  pincode: optText(12),
  phone,
  email: email.optional(),
  website: websiteUrl,
  logoUrl: logoUrl.optional(),
  registrationNumber: optText(80),
  specializations: z.array(text(60)).max(30).optional(),
  services: z.array(text(80)).max(40).optional(),
  timings: optText(160),
  emergencyPhone: optText(30),
  utcOffsetMinutes: z.number().int().min(-720).max(840).optional(),
  timezone: timezoneName,
  lat: z.number().min(-90).max(90).optional(),
  lng: z.number().min(-180).max(180).optional(),
};

const clinic = object({
  name: text(120, 2), address: text(250), phone,
  utcOffsetMinutes: z.number().int().min(-720).max(840).optional(),
});
const clinicFull = object(orgFields);

const doctorFields = {
  specialization: text(80),
  qualifications: optText(150),
  room: optText(30),
  bio: optText(1000),
  consultationFee: z.number().min(0).max(100000).optional(),
  experienceYears: z.number().int().min(0).max(80).optional(),
  registrationNo: optText(60),
  languages: z.array(text(40)).max(12).optional(),
};

const medicine = object({
  name: text(100), dosage: text(60), frequency: text(60),
  durationDays: z.number().int().min(1).max(365),
  instructions: optText(200),
});

const INVOICE_STATUS = ['pending', 'partially_paid', 'paid', 'failed', 'refunded'];
const MANUAL_METHODS = ['cash', 'card', 'upi', 'netbanking', 'wallet', 'other'];
const ALL_METHODS = [...MANUAL_METHODS, 'razorpay'];
const DISCOUNT_TYPES = ['amount', 'percent'];
const ITEM_KINDS = ['consultation', 'service', 'medicine', 'diagnostic', 'other'];

const invoiceItem = object({
  kind: z.enum(ITEM_KINDS).default('service'),
  description: text(200),
  quantity: z.coerce.number().min(0.01).max(1000).default(1),
  unitPrice: z.coerce.number().min(0).max(10000000),
});

const invoiceShape = {
  items: z.array(invoiceItem).min(1).max(30).optional(),
  discountType: z.enum(DISCOUNT_TYPES).optional(),
  discountValue: z.coerce.number().min(0).max(100000000).optional(),
  taxRate: z.coerce.number().min(0).max(100).optional(),
  notes: z.string().trim().max(1000).optional(),
  dueDate: date.optional(),
};

const safePage = (limit = 20, max = 100) => ({ page: z.coerce.number().int().min(1).default(1), limit: z.coerce.number().int().min(1).max(max).default(limit) });

const latLng = (schema) => schema.refine(
  (v) => (v.lat === undefined) === (v.lng === undefined),
  { message: 'Provide both lat and lng', path: ['lat'] },
);
const coordsPatch = (schema) => schema.refine(
  (v) => (v.lat === undefined) === (v.lng === undefined),
  { message: 'Provide both lat and lng', path: ['lat'] },
);

const discoverOrgs = latLng(object({
  ...safePage(12, 50),
  q: qText(80, 2),
  city: qText(80, 2),
  type: z.enum(ORG_TYPES).optional(),
  specialization: qText(80, 2),
  doctor: qText(80, 2),
  minFee: num(0, 100000),
  maxFee: num(0, 100000),
  radiusKm: num(0.5, 500),
  lat: num(-90, 90),
  lng: num(-180, 180),
}));

const discoverDoctors = object({
  ...safePage(12, 50),
  q: qText(80, 2),
  specialization: qText(80, 2),
  orgId: id.optional(),
  clinicId: id.optional(),
  city: qText(80, 2),
  minFee: num(0, 100000),
  maxFee: num(0, 100000),
  date: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
  sort: z.enum(['relevance', 'fee_low', 'fee_high', 'experience']).optional(),
});

module.exports = {
  idParam: object({ id }),
  availabilityParam: object({ id, availabilityId: id }),
  paging: object(paging),

  /* auth + profile */
  register: object({
    name: text(80, 2), email, password, phone: phone.optional(),
    privacyAccepted: z.boolean().refine((v) => v === true, 'You must accept the privacy notice'),
  }),
  login: object({ email, password: z.string().min(1).max(72) }),
  profile: nonEmpty(object({ name: text(80, 2).optional(), phone: phone.optional(), patientProfile: patientProfile.optional() })),
  changePassword: object({ currentPassword: z.string().min(1).max(72), newPassword: password }),
  emailOnly: object({ email }),
  tokenOnly: object({ token: z.string().trim().min(20).max(200) }),
  resetPassword: object({ token: z.string().trim().min(20).max(200), newPassword: password }),
  changeEmail: object({ newEmail: email, password: z.string().min(1).max(72) }),

  /* privacy notice, consent and data-subject rights */
  consentAccept: object({
    version: text(64).optional(),
    purpose: z.enum(['account_and_care', 'ai_assistant', 'voice_input', 'external_ai']).default('account_and_care'),
    context: optText(80),
  }),
  consentWithdraw: object({
    purpose: z.enum(['account_and_care', 'ai_assistant', 'voice_input', 'external_ai']),
    note: optText(300),
  }),
  privacyRequest: object({
    type: z.enum(['erasure', 'export', 'correction', 'consent_withdrawal']),
    reason: optText(500),
    purpose: z.enum(['account_and_care', 'ai_assistant', 'voice_input', 'external_ai']).optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }).refine((v) => v.type !== 'consent_withdrawal' || v.purpose, {
    message: 'purpose is required to withdraw consent', path: ['purpose'],
  }),
  privacyAdminList: object({
    ...paging,
    status: z.enum(['pending', 'processing', 'completed', 'rejected']).optional(),
    type: z.enum(['erasure', 'export', 'correction', 'consent_withdrawal']).optional(),
  }),
  privacyAdminUpdate: object({
    status: z.enum(['pending', 'processing', 'completed', 'rejected']),
    decisionNote: optText(500),
  }),

  /* organizations */
  orgRegister: latLng(object({
    ...orgFields,
    city: text(80, 2),
    ownerName: text(80, 2),
    ownerEmail: email,
    ownerPassword: password,
    ownerPhone: phone.optional(),
    privacyAccepted: z.boolean().refine((v) => v === true, 'You must accept the privacy notice'),
  })),
  orgReview: object({
    decision: z.enum(['approved', 'rejected']),
    reason: optText(500),
  }).refine((v) => v.decision !== 'rejected' || v.reason, { message: 'A reason is required when rejecting', path: ['reason'] }),
  orgList: object({
    ...paging,
    status: z.enum(['pending', 'approved', 'rejected']).optional(),
    type: z.enum(ORG_TYPES).optional(),
    q: qText(80, 2),
  }),
  orgProfileUpdate: coordsPatch(nonEmpty(object({
    name: orgFields.name.optional(),
    type: z.enum(ORG_TYPES).optional(),
    description: orgFields.description,
    address: orgFields.address.optional(),
    city: orgFields.city.optional(),
    state: orgFields.state,
    pincode: orgFields.pincode,
    phone: phone.optional(),
    email: email.optional(),
    website: orgFields.website,
    logoUrl: logoUrl.optional(),
    registrationNumber: orgFields.registrationNumber,
    specializations: orgFields.specializations,
    services: orgFields.services,
    timings: orgFields.timings,
    emergencyPhone: orgFields.emergencyPhone,
    utcOffsetMinutes: orgFields.utcOffsetMinutes,
    timezone: orgFields.timezone,
    lat: orgFields.lat,
    lng: orgFields.lng,
  }))),
  orgStaffCreate: object({ name: text(80, 2), email, password, phone: phone.optional() }),
  orgStaffUpdate: nonEmpty(object({ isActive: z.boolean().optional() })),

  /* discovery */
  discoverOrgs,
  discoverDoctors,

  /* legacy clinics (extended with organization fields) */
  clinicCreate: clinicFull,
  clinicUpdate: nonEmpty(object({
    ...Object.fromEntries(Object.entries(orgFields).map(([key, schema]) => [key, schema.optional()])),
    isActive: z.boolean().optional(),
    approvalStatus: z.enum(['pending', 'approved', 'rejected']).optional(),
    rejectionReason: optText(500),
  })),

  /* users, staff, doctors */
  staffCreate: object({ name: text(80, 2), email, password, phone: phone.optional(), role: z.enum(['receptionist', 'org_admin', 'admin']), clinicId: id.optional() })
    .refine((v) => !['receptionist', 'org_admin'].includes(v.role) || v.clinicId, { message: 'clinicId is required for organization staff', path: ['clinicId'] }),
  userUpdate: nonEmpty(object({ isActive: z.boolean().optional(), clinicId: id.optional() })),
  userList: object({ ...paging, role: z.enum(['patient', 'doctor', 'receptionist', 'org_admin', 'admin']).optional() }),

  doctorCreate: object({ name: text(80, 2), email, password, phone: phone.optional(), clinicId: id.optional(), ...doctorFields }),
  doctorUpdate: nonEmpty(object(doctorFields).partial().extend({ isActive: z.boolean().optional() })),
  doctorList: object({
    ...paging,
    clinicId: id.optional(),
    specialization: qText(80, 2),
    q: qText(80, 2),
    city: qText(80, 2),
    maxFee: num(0, 100000),
    minFee: num(0, 100000),
    orgId: id.optional(),
    date: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
  }),
  weekly: object({
    windows: z.array(object({
      dayOfWeek: z.number().int().min(0).max(6),
      startTime: time,
      endTime: time,
      slotMinutes: z.number().int().min(5).max(120).multipleOf(BUCKET_MINUTES).default(15),
    }).refine((w) => w.startTime < w.endTime, 'endTime must be after startTime')).max(21),
  }).refine(({ windows }) => windows.every((a, i) => windows.every((b, j) =>
    i === j || a.dayOfWeek !== b.dayOfWeek || a.endTime <= b.startTime || b.endTime <= a.startTime)), 'Windows must not overlap'),
  leave: object({ startDate: date, endDate: date, reason: optText(200), cancelAffected: z.boolean().default(false) })
    .refine((v) => v.startDate <= v.endDate, 'endDate must not be before startDate'),
  slotsQuery: object({ date }),

  /* appointments + waitlist */
  book: object({ doctorId: id, startAt: instant, patientId: id.optional(), reason: optText(300) }),
  reschedule: object({ startAt: instant }),
  cancel: object({ reason: optText(300) }),
  walkIn: object({ doctorId: id, patientId: id, reason: optText(300) }),
  appointmentList: object({
    ...paging,
    status: z.enum(['booked', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show']).optional(),
    scope: z.enum(['upcoming', 'past']).optional(),
    date: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
    doctorId: id.optional(),
    patientId: id.optional(),
    clinicId: id.optional(),
  }),

  patientRegister: object({ name: text(80, 2), phone, email: email.optional(), password: password.optional(), patientProfile: patientProfile.optional() })
    .refine((v) => !v.password || v.email, { message: 'email is required with a password', path: ['email'] }),
  patientSearch: object({ ...paging, q: text(60, 2) }),

  /* clinical records */
  consultation: object({
    symptoms: optText(2000),
    diagnosis: optText(2000),
    notes: text(5000),
    followUpDate: date.optional(),
    amendmentReason: optText(300),
  }),
  prescription: object({
    medicines: z.array(medicine).min(1).max(20),
    advice: optText(2000),
    diagnosis: optText(2000),
    symptoms: optText(2000),
    followUpDate: date.optional(),
    ageYears: z.number().int().min(0).max(130).optional(),
    gender: z.enum(['female', 'male', 'other', 'undisclosed']).optional(),
  }),
  prescriptionUpdate: nonEmpty(object({
    medicines: z.array(medicine).min(1).max(20).optional(),
    advice: optText(2000),
    diagnosis: optText(2000),
    symptoms: optText(2000),
    followUpDate: date.optional(),
    ageYears: z.number().int().min(0).max(130).optional(),
    gender: z.enum(['female', 'male', 'other', 'undisclosed']).optional(),
    note: optText(300),
  })),
  revoke: object({ reason: text(300) }),

  waitlistJoin: object({ doctorId: id, date }),
  claim: object({ startAt: instant }),

  /* billing + payments */
  invoiceCreate: object({
    patientId: id,
    doctorId: id,
    appointmentId: id.optional(),
    items: z.array(invoiceItem).min(1).max(30).optional(),
    discountType: z.enum(DISCOUNT_TYPES).optional(),
    discountValue: z.coerce.number().min(0).max(100000000).optional(),
    taxRate: z.coerce.number().min(0).max(100).optional(),
    notes: z.string().trim().max(1000).optional(),
    dueDate: date.optional(),
    finalize: z.boolean().optional(),
  }),
  invoiceUpdate: nonEmpty(object(invoiceShape)),
  invoiceList: object({
    ...paging,
    status: z.enum(INVOICE_STATUS).optional(),
    patientId: id.optional(),
    doctorId: id.optional(),
    clinicId: id.optional(),
    q: qText(80, 1),
    from: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
    to: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
    scope: z.enum(['pending', 'all']).optional(),
  }),
  paymentRecord: object({
    amount: z.coerce.number().positive().max(100000000),
    method: z.enum(MANUAL_METHODS).default('cash'),
    notes: optText(500),
    idempotencyKey: optText(120),
  }),
  refundBody: object({
    reason: text(300),
    mode: z.enum(['gateway', 'manual']).optional(),
    reference: optText(120),
    idempotencyKey: optText(120),
  }),
  paymentList: object({
    ...paging,
    invoiceId: id.optional(),
    patientId: id.optional(),
    clinicId: id.optional(),
    status: z.enum(['pending', 'authorized', 'success', 'failed', 'refunded']).optional(),
    method: z.enum(ALL_METHODS).optional(),
    from: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
    to: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
  }),
  razorpayOrderBody: object({
    invoiceId: id,
    // Deprecated: the server always charges the full outstanding balance. Kept only so a
    // mismatching client value can be rejected explicitly instead of silently ignored.
    amount: z.coerce.number().positive().max(100000000).optional(),
    idempotencyKey: optText(120),
  }),
  razorpayVerifyBody: object({
    razorpay_order_id: text(120),
    razorpay_payment_id: text(120),
    razorpay_signature: text(300),
  }),
  billingReportQuery: object({
    clinicId: id.optional(),
    from: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
    to: z.preprocess((v) => (v === '' || v == null ? undefined : v), date.optional()),
  }),

  /* notifications + push */
  notificationList: object({ ...paging, type: z.enum(['booked', 'cancelled', 'rescheduled', 'reminder', 'waitlist', 'prescription', 'queue', 'billing', 'organization', 'system']).optional() }),
  pushSubscribe: object({
    endpoint: z.string().trim().url().max(600).refine((value) => value.startsWith('https://'), 'Push endpoint must use https'),
    keys: object({ p256dh: text(300), auth: text(200) }),
    userAgent: optText(300),
  }),
  pushUnsubscribe: object({ endpoint: z.string().trim().max(600).optional() }),

  /* admin */
  analytics: object({ clinicId: id.optional(), from: date.optional(), to: date.optional() }),
  auditList: object({ ...paging, patientId: id.optional(), actorId: id.optional(), clinicId: id.optional(), action: text(60).optional() }),
};
