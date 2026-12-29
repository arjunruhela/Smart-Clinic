const Clinic = require('../models/Clinic');
const ApiError = require('../utils/apiError');
const { ok, paginate } = require('../utils/respond');
const { audit } = require('../services/auditService');
const { orgData } = require('../utils/org');

const escapeRegex = (value) => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

exports.list = async (req, res) => {
  // Only approved, active organizations are visible to non-platform-admin callers.
  const filter = req.user.role === 'admin' ? {} : { isActive: true, approvalStatus: 'approved' };
  const { items, meta } = await paginate(Clinic, filter, req.valid.query, { sort: { name: 1 } });
  ok(res, items, 200, meta);
};

exports.get = async (req, res) => {
  const clinic = await Clinic.findById(req.valid.params.id);
  const visible = clinic && clinic.isActive && clinic.approvalStatus === 'approved';
  if (!clinic || (!visible && req.user.role !== 'admin')) throw ApiError.notFound('Clinic');
  ok(res, clinic);
};

exports.create = async (req, res) => {
  const data = orgData(req.valid.body);
  if (data.name && await Clinic.exists({ name: new RegExp(`^${escapeRegex(data.name)}$`, 'i') })) {
    throw ApiError.conflict('An organization with this name is already registered');
  }
  const clinic = await Clinic.create({
    ...data,
    timezone: data.timezone || 'Asia/Kolkata',
    approvalStatus: 'approved',
  });
  await audit(req, 'clinic.created', 'Clinic', clinic._id, { clinic: clinic._id });
  ok(res, clinic, 201);
};

exports.update = async (req, res) => {
  const clinic = await Clinic.findById(req.valid.params.id);
  if (!clinic) throw ApiError.notFound('Clinic');
  const data = orgData(req.valid.body);
  if (data.name && data.name.toLowerCase() !== clinic.name.toLowerCase()) {
    const taken = await Clinic.exists({ _id: { $ne: clinic._id }, name: new RegExp(`^${escapeRegex(data.name)}$`, 'i') });
    if (taken) throw ApiError.conflict('An organization with this name is already registered');
  }
  clinic.set(data);
  // Platform admins may also toggle organization lifecycle fields here.
  if (req.valid.body.isActive !== undefined) clinic.isActive = req.valid.body.isActive;
  if (req.valid.body.approvalStatus !== undefined) {
    clinic.approvalStatus = req.valid.body.approvalStatus;
    if (clinic.approvalStatus === 'approved') clinic.rejectionReason = undefined;
    if (clinic.approvalStatus === 'rejected' && req.valid.body.rejectionReason) clinic.rejectionReason = req.valid.body.rejectionReason;
    clinic.reviewedBy = req.user._id;
    clinic.reviewedAt = new Date();
  } else if (req.valid.body.rejectionReason !== undefined) {
    clinic.rejectionReason = req.valid.body.rejectionReason || undefined;
  }
  await clinic.save();
  await audit(req, 'clinic.updated', 'Clinic', clinic._id, {
    clinic: clinic._id, metadata: { fields: Object.keys(req.valid.body) },
  });
  ok(res, clinic);
};
