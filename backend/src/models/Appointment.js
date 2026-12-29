const { Schema, model } = require('mongoose');

const STATUS = ['booked', 'checked_in', 'in_progress', 'completed', 'cancelled', 'no_show'];

const ref = (name) => ({ type: Schema.Types.ObjectId, ref: name, required: true });

const appointmentSchema = new Schema({
  patient: ref('User'),
  doctor: ref('Doctor'),
  clinic: ref('Clinic'),
  createdBy: ref('User'),
  type: { type: String, enum: ['scheduled', 'walk_in'], default: 'scheduled' },
  status: { type: String, enum: STATUS, default: 'booked' },
  date: { type: String, required: true }, // clinic-local YYYY-MM-DD
  startAt: { type: Date, required: true },
  endAt: { type: Date, required: true },
  reason: { type: String, maxlength: 300 },
  cancelReason: { type: String, maxlength: 300 },
  checkedInAt: Date,
  queueOrderAt: Date,
  startedAt: Date,
  completedAt: Date,
  reminderSentAt: Date,
  // Lock fields: present only while the appointment occupies the time.
  slotKeys: { type: [String], default: undefined, select: false },
  patientKeys: { type: [String], default: undefined, select: false },
  walkInKey: { type: String, select: false },
}, { timestamps: true });

const whenPresent = (field) => ({ unique: true, partialFilterExpression: { [field]: { $exists: true } } });
appointmentSchema.index({ slotKeys: 1 }, whenPresent('slotKeys'));
appointmentSchema.index({ patientKeys: 1 }, whenPresent('patientKeys'));
appointmentSchema.index({ walkInKey: 1 }, whenPresent('walkInKey'));
// A doctor can consult only one patient at a time.
appointmentSchema.index({ doctor: 1 }, { unique: true, partialFilterExpression: { status: 'in_progress' } });
appointmentSchema.index({ doctor: 1, date: 1, status: 1 });
appointmentSchema.index({ patient: 1, startAt: -1 });
appointmentSchema.index({ clinic: 1, startAt: 1 });
appointmentSchema.index({ status: 1, startAt: 1 });

appointmentSchema.set('toJSON', {
  transform: (_doc, ret) => {
    delete ret.slotKeys;
    delete ret.patientKeys;
    delete ret.walkInKey;
    delete ret.__v;
    return ret;
  },
});

module.exports = model('Appointment', appointmentSchema);
module.exports.STATUS = STATUS;
