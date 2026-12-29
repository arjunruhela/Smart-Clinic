const { Schema, model } = require('mongoose');

const ORG_TYPES = ['hospital', 'clinic', 'diagnostic_center', 'specialty_center'];
const APPROVAL_STATUS = ['pending', 'approved', 'rejected'];

const slugify = (value = '') => String(value).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 70) || 'organization';

// A "Clinic" document is an organization on the platform: a hospital, clinic, diagnostic
// centre or specialty centre. The legacy single-clinic fields are preserved so existing
// modules (schedules, queue, appointments) keep working unchanged.
const clinicSchema = new Schema({
  name: { type: String, required: true, trim: true, unique: true, maxlength: 120 },
  slug: { type: String, trim: true, lowercase: true },
  type: { type: String, enum: ORG_TYPES, default: 'clinic' },
  description: { type: String, maxlength: 2000 },
  address: { type: String, required: true, trim: true, maxlength: 250 },
  city: { type: String, trim: true, maxlength: 80 },
  state: { type: String, trim: true, maxlength: 80 },
  pincode: { type: String, trim: true, maxlength: 12 },
  // GeoJSON Point: coordinates are [longitude, latitude].
  location: {
    type: { type: String, enum: ['Point'] },
    coordinates: {
      type: [Number],
      validate: {
        validator: (value) => value == null || (value.length === 2
          && value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90),
        message: 'Invalid coordinates',
      },
    },
  },
  phone: { type: String, required: true, trim: true },
  email: { type: String, trim: true, lowercase: true, maxlength: 120 },
  website: { type: String, trim: true, maxlength: 200 },
  logoUrl: { type: String, trim: true, maxlength: 1000 },
  registrationNumber: { type: String, trim: true, maxlength: 80 },
  specializations: { type: [String], default: [] },
  services: { type: [String], default: [] },
  timings: { type: String, trim: true, maxlength: 160 },
  emergencyPhone: { type: String, trim: true, maxlength: 30 },
  // Fixed offset is kept as a fallback (legacy documents without a timezone); an IANA timezone
  // drives DST-aware date boundaries and always takes precedence when present.
  utcOffsetMinutes: { type: Number, default: 330, min: -720, max: 840 },
  timezone: { type: String, trim: true, maxlength: 64 },
  isActive: { type: Boolean, default: true },
  // Existing clinics default to approved so upgrades stay backward compatible.
  approvalStatus: { type: String, enum: APPROVAL_STATUS, default: 'approved' },
  rejectionReason: { type: String, maxlength: 500 },
  owner: { type: Schema.Types.ObjectId, ref: 'User' },
  reviewedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  reviewedAt: Date,
}, { timestamps: true });

clinicSchema.pre('validate', function ensureSlug() {
  if (!this.slug && this.name) this.slug = slugify(this.name);
});

clinicSchema.index({ slug: 1 }, { unique: true, sparse: true });
clinicSchema.index({ location: '2dsphere' });
clinicSchema.index({ approvalStatus: 1, isActive: 1, type: 1 });
clinicSchema.index({ city: 1 });

module.exports = model('Clinic', clinicSchema);
module.exports.ORG_TYPES = ORG_TYPES;
module.exports.APPROVAL_STATUS = APPROVAL_STATUS;
