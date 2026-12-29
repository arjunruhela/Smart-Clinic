const { z } = require('zod');
const { aiConfig } = require('../config/aiConfig');

const id = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid id');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .refine((d) => !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().startsWith(d), 'Invalid date');
const object = (shape) => z.object(shape).strict();
const maxChars = Math.max(200, aiConfig.maxMessageChars || 1500);
const messageText = z.string().trim().min(1).max(Math.max(2000, maxChars));

const PRESETS = [
  'today', 'yesterday', 'tomorrow', 'this_week', 'last_week', 'this_month', 'last_month',
  'this_year', 'last_year', 'last_7_days', 'last_30_days', 'last_6_months', 'last_12_months',
  'all_time', 'custom',
];

const language = z.enum(['en', 'hi']).optional();
const inputMode = z.enum(['text', 'voice']).optional();
const location = object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
}).optional();

const selection = z.discriminatedUnion('kind', [
  object({ kind: z.literal('doctor'), doctorId: id }),
  object({ kind: z.literal('slot'), doctorId: id, startAt: z.string().datetime({ offset: true }) }),
  object({
    kind: z.literal('appointment'),
    appointmentId: id,
    action: z.enum(['cancel', 'reschedule']),
  }),
  object({ kind: z.literal('confirm') }),
  object({ kind: z.literal('decline') }),
]);

const range = object({
  preset: z.enum(PRESETS).optional(),
  from: date.optional(),
  to: date.optional(),
}).refine(
  (value) => Boolean(value.preset) || Boolean(value.from) || Boolean(value.to),
  'Choose a date preset or provide a start/end date',
).optional();

const chatBody = object({
  message: messageText,
  language,
  conversationId: id.optional(),
  inputMode,
  location,
  transcriptConfirmed: z.boolean().optional(),
});

const appointmentBody = object({
  message: z.string().trim().min(1).max(Math.max(2000, maxChars)).optional(),
  conversationId: id.optional(),
  language,
  inputMode,
  location,
  selection: selection.optional(),
  confirm: z.boolean().optional(),
  transcriptConfirmed: z.boolean().optional(),
}).refine(
  (value) => Boolean(value.message) || Boolean(value.selection) || value.confirm === true,
  'Send a message or choose an option',
);

const analyticsBody = object({
  question: messageText,
  conversationId: id.optional(),
  language,
  range,
  clinicId: id.optional(),
});

const conversationList = object({
  scope: z.enum(['chat', 'appointment', 'analytics']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

module.exports = {
  chatBody,
  appointmentBody,
  analyticsBody,
  conversationList,
  idParam: object({ id }),
  PRESETS,
};
