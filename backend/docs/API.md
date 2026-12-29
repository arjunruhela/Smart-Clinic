# SmartClinic API

Base URL `/api`.

**Authentication.** Browsers authenticate with the HttpOnly `SameSite=Lax` session cookie (`smartclinic_session` by default; `Secure` outside development/test) set by `POST /auth/login`, `POST /auth/register`, `PATCH /auth/password` and `POST /organizations/register`. Password reset, email change verification, logout, deactivation and erasure clear the cookie. Browser responses never include the raw token. Non-browser clients may send `Authorization: Bearer <token>` (always accepted), or obtain the token in the JSON response by sending `X-Auth-Mode: bearer` on the issuing request. Public endpoints: `/health*`, `/auth/*` except authenticated routes, `POST /organizations/register`, `/discover/*`, `GET /privacy/notice`, and the signature-verified Razorpay webhook.

**CSRF.** Cookie-authenticated requests with unsafe methods (`POST`, `PUT`, `PATCH`, `DELETE`) must carry an `Origin` (or `Referer`) matching `CORS_ORIGINS` or `APP_URL` (or the request host); otherwise 403 `CSRF_ORIGIN_MISSING`, `CSRF_ORIGIN_INVALID` or `CSRF_ORIGIN_MISMATCH`. Requests from disallowed origins receive no `Access-Control-Allow-Origin` header. Bearer-authenticated requests are not subject to the origin check.

Success: `{ "success": true, "data": ..., "meta": {page,limit,total} }`
Error: `{ "success": false, "error": { "code", "message", "details" } }`
Status codes: 200, 201, 202 (accepted/pending), 400 validation, 401, 403, 404 (also for records you may not see), 409 conflict, 413, 429, 500, 503 (`NOT_READY`, `PAYMENTS_NOT_CONFIGURED`).
Lists accept `page` and `limit` (max 100 unless noted). Dates are `YYYY-MM-DD` (organization-local); `startAt` is ISO 8601, e.g. `2026-12-28T10:00:00+05:30`.
Roles: P patient, D doctor, R receptionist, OA organization admin (`org_admin`), A platform admin (`admin`).
When `frontend/dist` exists, the same server also serves the built SPA and falls back to `index.html` for non-API `GET` requests (single-origin mode) under an explicit Helmet CSP (scripts self-only; images self/data/blob/OpenStreetMap tiles/https; `connect-src` self + `CORS_ORIGINS`; `frame-ancestors 'none'`).

An **organization** is a hospital, clinic, diagnostic centre or specialty centre (`Clinic` collection, `approvalStatus`: `pending | approved | rejected`, optional IANA `timezone`; new organizations default to `Asia/Kolkata`).
`org_admin`, `receptionist` and doctor accounts belong to one organization (`user.clinic`) and only see that organization's data. Approved/active organization status is enforced for every organization-bound role and for staff creation/assignment: a `pending` or `rejected` organization gets 403 `ORG_NOT_APPROVED` / "Your organization is awaiting approval" on operational endpoints, and platform admin cannot create staff for or assign staff to a non-approved organization. `admin` is the platform administrator and can work across all organizations.

## Health
| Method and path | Roles | Notes |
|---|---|---|
| GET /health | public | Liveness only: `{ status: "ok", uptimeSeconds }` — never touches dependencies |
| GET /health/ready | public | Readiness: `{ status: "ready" }` only when startup completed, MongoDB answers a ping within 1 s, and the process is not shutting down; otherwise 503 `{ code: "NOT_READY" }`. No internal details are returned |

## Auth
| Method and path | Roles | Body |
|---|---|---|
| POST /auth/register | public | name, email, password, phone?, `privacyAccepted: true` — creates a patient account, records `account_and_care` consent at the current notice version, sends a verification link, sets the session cookie; `{ user, verificationRequired: true }` |
| POST /auth/login | public | email, password — `{ user, emailVerificationRequired? }`; sets the cookie (or returns `token` with `X-Auth-Mode: bearer`) |
| POST /auth/logout | any | bumps token version (ends all sessions), disconnects sockets, clears the cookie |
| GET /auth/me | any | current user (role, clinic, health profile for patients, `emailVerifiedAt`, `pendingEmail`) |
| PATCH /auth/me | any | name?, phone?, patientProfile? (P) |
| PATCH /auth/password | any | currentPassword, newPassword — bumps token version, issues a fresh session cookie |
| POST /auth/verify-email | public | token — single-use, hashed, time-limited (`EMAIL_VERIFY_TTL_MINUTES`) |
| POST /auth/resend-verification | public | email — always the same generic response |
| POST /auth/forgot-password | public | email — always the same generic response; if the account exists a single-use reset link is emailed (needs SMTP) |
| POST /auth/reset-password | public | token, newPassword — bumps token version, clears the cookie; user signs in again |
| PATCH /auth/email | any | newEmail, password — stores `pendingEmail`, emails a confirmation link to the new address |
| POST /auth/verify-email-change | public | token — swaps the email, bumps token version, clears the cookie |

Passwords need 8+ characters with upper case, lower case and a number. Login / register / password change / token endpoints are rate limited (20 per 15 minutes per IP; in-memory). Email links point to `${APP_URL}/verify-email`, `/reset-password` and `/verify-email-change` with `?token=`.

## Privacy and data rights
| Method and path | Roles | Body / notes |
|---|---|---|
| GET /privacy/notice | public | Versioned notice: `version`, `title`, `summary`, `purposes` (`account_and_care`, `ai_assistant`, `voice_input`, `external_ai`), `retention`, `rights`, grievance/DPO contacts, `ai: { defaultProvider: "rules", externalProviderEnabled, ... }`, `legalReviewStatus: "pending_qualified_counsel"`, `updatedAt` |
| POST /privacy/consent | any | `{ purpose, version?, context? }` — records consent for the current notice version; 201 `{ consent, consents }`; audited `privacy.consent_recorded` |
| POST /privacy/consent/withdraw | any | `{ purpose, note? }` — appends a withdrawal record; audited `privacy.consent_withdrawn` |
| GET /privacy/export | any | Creates a `PrivacyRequest` (`type: "export"`, `processing`), builds the account bundle (profile, appointments, consultations, prescriptions, invoices, payments, consents, privacy requests, AI conversations), marks it `completed` (or `rejected` with a note on failure), audits `privacy.data_exported`, returns `{ request, bundle }` |
| GET /privacy/requests | any | own privacy requests (paged) |
| POST /privacy/requests | any | `{ type: erasure\|export\|correction\|consent_withdrawal, reason?, purpose?, details? }` (`purpose` required for `consent_withdrawal`). Patient self-erasure executes immediately: returns 200 `{ request, cancelledUpcomingAppointments, retained }`, clears the cookie and cancels upcoming appointments, while required clinical/financial records are retained. Export returns 201 with the bundle. Staff (non-patient) erasure requests are accepted as 202 `pending` for platform-admin completion. Correction / consent-withdrawal / export requests return 201 `pending` |
| GET /admin/privacy-requests | A | `?status (pending\|processing\|completed\|rejected), type, page, limit` |
| PATCH /admin/privacy-requests/:id | A | `{ status, decisionNote? }` — completing an `erasure` request for a staff account runs the erasure and disconnects sockets; audited `privacy.erasure_completed`. Rejected requests may be reopened with a new status |

Consent is versioned against `PRIVACY_NOTICE_VERSION`. External AI additionally requires an active `external_ai` consent for the current version (see AI assistants).

## Organizations, discovery and nearby care

### Public discovery (no authentication; approved, active organizations only)
| Method and path | Query / body |
|---|---|
| GET /discover/organizations | `q, city, type (hospital\|clinic\|diagnostic_center\|specialty_center), specialization, doctor, minFee, maxFee, lat, lng, radiusKm, page, limit (max 50)` — `lat`+`lng` sort by distance and filter by `radiusKm` (default 10 km) |
| GET /discover/organizations/:id | one approved organization with its active doctors (public profile fields only) |
| GET /discover/doctors | `q, specialization, orgId, clinicId, city, minFee, maxFee, date, sort (relevance\|fee_low\|fee_high\|experience), page, limit` — doctors of approved organizations with fee, experience and next opening |
| GET /discover/doctors/:id | doctor profile, organization, weekly availability, leaves and fee |
| GET /discover/meta | filter suggestions: cities, specializations, organization types |

`GET /doctors` (authenticated) remains available for in-organization use and accepts `clinicId, specialization, q, city, minFee, maxFee, orgId, date, page, limit`.

### Organization onboarding and profile
| Method and path | Roles | Body / query |
|---|---|---|
| POST /organizations/register | public (auth limiter) | Organization fields (name, type?, address, city, state?, pincode?, phone, email?, description?, specializations?, services?, timings?, emergencyPhone?, `timezone?` (IANA; defaults `Asia/Kolkata`), `utcOffsetMinutes?`, lat/lng, website? (https only), logoUrl? (bounded https or inline PNG/JPEG data URL)) + ownerName, ownerEmail, ownerPassword, ownerPhone?, `privacyAccepted: true` — creates the organization (`pending`) and its `org_admin` owner, records consent, sets the session cookie |
| GET /organizations | A | `?status (pending\|approved\|rejected), type, q, page, limit` |
| GET /organizations/:id | A | organization with owner and reviewer |
| PATCH /organizations/:id/review | A | `decision: approved\|rejected`, `reason` (required when rejecting), optional field overrides — auditing `organization.approved` / `organization.rejected` |
| GET /org/profile | OA | own organization |
| PATCH /org/profile | OA | name?, type?, description?, address?, city?, state?, pincode?, phone?, email?, website? (valid `https://` URL, no credentials, max 600), logoUrl? (https URL max 600 for browser display only, or `data:image/(png\|jpeg);base64` up to 400,000 chars; `http:` rejected), registrationNumber?, specializations?, services?, timings?, emergencyPhone?, `timezone?` (IANA), utcOffsetMinutes?, lat/lng? |
| GET /org/dashboard, /org/staff, POST /org/staff, PATCH /org/staff/:id | OA (approved only) | 403 `ORG_NOT_APPROVED` while pending/rejected — including staff creation/assignment; platform admin staff creation/assignment also requires an approved active organization |

## Clinics (legacy admin resource) and doctors
| Method and path | Roles | Body / query |
|---|---|---|
| GET /clinics, /clinics/:id | any | `?page, limit` |
| POST /clinics | A | name, address, phone, utcOffsetMinutes? (extended organization fields accepted) |
| PATCH /clinics/:id | A | any of the above, isActive, approvalStatus, rejectionReason |
| GET /doctors | any | `?clinicId, specialization, q, city, orgId, minFee, maxFee, date, page, limit` |
| GET /doctors/:id | any | |
| POST /doctors | A, OA | name, email, password, phone?, clinicId, specialization, qualifications?, room?, bio?, consultationFee?, experienceYears?, registrationNo?, languages? (OA: own organization only) |
| PATCH /doctors/:id | A, own OA, own D | specialization, qualifications, room, bio, consultationFee, experienceYears, registrationNo, languages, isActive (A / OA) |
| GET /doctors/:id/availability | visibility policy | Doctors of approved active organizations for public/authenticated callers; own organization staff see their own doctors; platform admin sees all. No leave reasons are returned |
| PUT /doctors/:id/availability | A, own OA, own D | windows: [{dayOfWeek 0-6 (0=Sun), startTime, endTime, slotMinutes}] (replaces all) |
| POST /doctors/:id/leaves | A, own OA, own D | startDate, endDate, reason?, cancelAffected? |
| DELETE /doctors/:id/availability/:availabilityId | A, own OA, own D | |
| GET /doctors/:id/slots | any | ?date |
| GET /doctors/:id/queue | A, OA, R, own D | today's queue: `{ doctorId, clinicId, date, current, waiting[] }`; entries carry `appointmentId, patient{id,name}, type, startAt, checkedInAt, queueOrderAt, startedAt`; waiting entries add `position` and `estimatedWait{minMinutes,maxMinutes,label,disclaimer}` |

## Appointments and clinical records
| Method and path | Roles | Body / query |
|---|---|---|
| GET /appointments | any (scoped) | ?status, scope=upcoming or past, date, doctorId, patientId, clinicId (A only), page, limit |
| GET /appointments/:id | owner or staff | |
| POST /appointments | P, R, OA, A | doctorId, startAt, patientId (R, OA, A), reason? |
| POST /appointments/walk-in | R, OA, A | doctorId, patientId, reason? |
| PATCH /appointments/:id/reschedule | P, R, OA, A | startAt |
| POST /appointments/:id/cancel | owner or staff | reason? |
| POST /appointments/:id/check-in | R, OA, A | |
| POST /appointments/:id/no-show | R, OA, A, D | |
| POST /appointments/:id/start | D | |
| POST /appointments/:id/complete | D | needs consultation notes |
| GET /appointments/:id/queue-position | owner or staff | |
| PUT /appointments/:id/consultation | D | notes, symptoms?, diagnosis?, followUpDate?, `amendmentReason?` (required when editing a completed consultation) — every edit increments `version` and appends an immutable `amendments[]` entry (version, amendedBy, amendedAt, changedFields, reason) and audits `consultation.amended` |
| GET /appointments/:id/consultation | D, P | doctor only with care relationship at own approved organization |
| POST /appointments/:id/prescriptions | D | medicines: [{name, dosage, frequency, durationDays, instructions?}], advice?, diagnosis?, symptoms?, followUpDate?, ageYears?, gender? — at most one active (`issued`) prescription per appointment/encounter (unique partial index) |
| GET /prescriptions/:id | D, P | doctor only under the same organization + care-relationship rule; unauthorized ids return 404 and are audited (`access.prescription_denied`) |
| PUT /prescriptions/:id | issuing D | edit prescription fields + note? — saves version/edit history |
| POST /prescriptions/:id/revoke | issuing D | reason — supersedes the active prescription so a replacement can be issued |
| GET /prescriptions/:id/pdf | D, P | downloadable prescription PDF (generated server-side; inline logos only, no remote fetch) |

No double booking is enforced with atomic 5-minute lock keys. Patients book only doctors of approved organizations; the organization is derived from the doctor.

**Doctor access to history:** a doctor may read a patient's history only if the patient has an active care relationship at the doctor's own approved organization — an appointment with status `checked_in`, `in_progress` or `completed`, or a past `booked` appointment. Future-only `booked` appointments, other organizations' records and non-approved organizations are denied; denied attempts are audited (`access.history_denied`). Patients can always read their own history.

## Patients
| Method and path | Roles | Body / query |
|---|---|---|
| POST /patients | R, OA, A | name, phone, email?, password?, patientProfile? (patient is attached to the staff member's organization) |
| GET /patients | R, OA, A | ?q (name or phone), page, limit — scoped to own organization for R/OA |
| GET /patients/me/history | P | |
| GET /patients/me/consultations, /me/prescriptions | P | `?page, limit` |
| GET /patients/:id/history | D with active care relationship at own approved org, own P | Doctor access is limited to the requesting doctor's own approved organization as described above; admin/reception are not allowed |

History returns the latest 50 of each record type.

## Waitlist and notifications
| Method and path | Roles | Body |
|---|---|---|
| POST /waitlist | P | doctorId, date (only when fully booked) |
| GET /waitlist | P | own entries; `doctor` populated with `specialization, room, clinic{name,address}, user{name}` |
| DELETE /waitlist/:id | P | |
| POST /waitlist/:id/claim | P | startAt (from offeredSlots) |
| GET /notifications | any | `?page, limit, type` |
| PATCH /notifications/read-all, /notifications/:id/read | any | |
| GET /notifications/push/config | any | Web Push config (only `VAPID_PUBLIC_KEY` when push is configured) |
| POST /notifications/push/subscribe | any | endpoint (https), keys{p256dh, auth}, userAgent? |
| POST /notifications/push/unsubscribe | any | endpoint |

Waitlist statuses: `waiting → notified → claiming → fulfilled`, or `cancelled` / `expired`. When a slot frees up on a fully booked day, waiting patients receive `offeredSlots` and a `waitlist:slot` socket event; the first successful claim books the appointment. Expiry is evaluated against each organization's local date (IANA `timezone`, else legacy `utcOffsetMinutes`), not a fixed offset.

Appointment reminders are sent `REMINDER_LEAD_MINUTES` (default 60) before the visit, through in-app notifications, Socket.IO, Web Push (when VAPID keys are configured) and email (when SMTP is configured; otherwise delivery status is stored as `skipped`). Reminder tasks are claimed atomically; retryable delivery failures are retried with exponential backoff up to `REMINDER_MAX_ATTEMPTS` (default 5), abandoned processing claims are released after 5 minutes, backfill runs in pages of `REMINDER_BACKFILL_BATCH` and appointments whose start time passed are marked `expired`.

## Billing and payments
Invoices belong to one organization; staff (`receptionist`, `org_admin`, `admin`) and the invoice's patient can view them. Amounts are in INR stored as numbers; totals are computed server-side.

| Method and path | Roles | Body / query |
|---|---|---|
| GET /invoices | P, R, OA, A | `?status (pending\|partially_paid\|paid\|failed\|refunded), scope=pending, patientId, doctorId, clinicId, q, from, to, page, limit` — patients see only their own invoices |
| POST /invoices | R, OA, A | patientId, doctorId, appointmentId?, items[{kind, description, quantity, unitPrice}]?, discountType?, discountValue?, taxRate?, notes?, dueDate?, finalize? |
| GET /invoices/:id | P (own), R, OA, A | invoice with line items, totals and its payments |
| PATCH /invoices/:id | R, OA, A | items?, discountType?, discountValue?, taxRate?, notes?, dueDate? (draft / unpaid revisions) |
| POST /invoices/:id/finalize | R, OA, A | issues the invoice number |
| POST /invoices/:id/payments | R, OA, A | amount, method (cash\|card\|upi\|netbanking\|wallet\|other), notes?, idempotencyKey? — manual payment recorded at the facility |
| POST /invoices/:id/refund | A, OA | `{ reason, mode?: "gateway" \| "manual", reference?, idempotencyKey? }` — creates one `Refund` record per captured/manual payment. Online payments default to `gateway` mode (calls Razorpay `refundPayment`, stays pending until `refund.processed`; 503 `PAYMENTS_NOT_CONFIGURED` if keys are missing); cash/offline payments must use `manual` with an external `reference`. A pending refund locks the invoice against new payments/orders; 409 while another refund is pending. Gateway rejection fails that refund; unreachable gateway (`GATEWAY_UNREACHABLE`) leaves it pending with `refundPendingAt` set for webhook reconciliation. The response reports per-refund status; only processed refunds mark the payment/invoice refunded |
| GET /invoices/:id/pdf | P (own), R, OA, A | downloadable invoice PDF with payment history |
| GET /billing/reports | R, OA, A | `?clinicId (A only), from, to` — collected, refunded, net, pending balance, method split, daily series (default zone `Asia/Kolkata` when an organization has no timezone) |
| GET /payments | P (own), R, OA, A | `?invoiceId, patientId, clinicId (A only), status (pending\|authorized\|success\|failed\|refunded), method, from, to, page, limit` |
| GET /payments/config | any | `{ provider: "razorpay", enabled, keyId?, currency }` — `keyId` only when Razorpay is configured server-side |
| POST /payments/razorpay/order | P, R, OA, A | `{ invoiceId, amount?, idempotencyKey? }` — the server charges the full `balanceDue` (if `amount` is supplied it must equal the balance or 400). At most one open order per invoice is reused until it expires (`PAYMENT_ORDER_TTL_MINUTES`); idempotency keys are scoped to `{ clinic, invoice, key }`. 503 `PAYMENTS_NOT_CONFIGURED` when keys are missing; 409 when a refund is pending |
| POST /payments/razorpay/verify | P, R, OA, A | `{ razorpay_order_id, razorpay_payment_id, razorpay_signature }` — the HMAC signature is verified **before** any duplicate/replay response. A `captured` payment credits the invoice (`verified: true`); an `authorized` (not captured) payment is kept pending and returns 202 `{ verified: false, pendingCapture: true }` — it never marks the invoice paid |
| POST /payments/razorpay/webhook | public (signature-verified) | Razorpay webhook (`X-Razorpay-Signature`, raw body): `payment.captured` (credits), `payment.authorized` (records authorized/pending, no credit), `payment.failed`, `refund.processed` (completes the matching `Refund` by notes `refundId`), `refund.failed` (marks it failed). Replayed events are idempotent |

Payment statuses: `pending`, `authorized`, `success` (manual or captured), `failed`, `refunded`. Only `success` payments with `paidAt` count as collected; a captured payment is never accepted on a refunded/closed invoice and the sum of collected payments can never exceed the invoice total. Refunds are tracked as `pending → processed | failed` (`Refund` collection) and become `refunded` payments with `refundedAt` only after processing. Pending invoice balance is never counted as received revenue. Refund audit actions: `refund.gateway_requested`, `refund.processed`, `refund.failed` (when gateway processing fails), `invoice.refund_recorded` (manual refund), `invoice.refunded` (when no captured payments remain).

## Admin
| Method and path | Roles | Body / query |
|---|---|---|
| POST /admin/staff | A | name, email, password, role (receptionist \| org_admin \| admin), clinicId (required for receptionist / org_admin; must be an approved, active organization) |
| GET /admin/users | A | ?role, page, limit (returns `name email phone role clinic isActive createdAt`) |
| PATCH /admin/users/:id | A | isActive?, clinicId? (receptionists / org_admins only; target organization must be approved and active; cannot target yourself) |
| GET /admin/analytics | A, OA | ?clinicId (A only; OA is always forced to own organization), from, to |
| GET /admin/audit-logs | A, OA | ?patientId, actorId, action, page, limit (OA restricted to own organization) |

### Analytics response

`GET /admin/analytics` returns:

```json
{
  "totalAppointments": 0,
  "byStatus": { "booked": 0, "checked_in": 0, "in_progress": 0, "completed": 0, "cancelled": 0, "no_show": 0 },
  "averageConsultationMinutes": null,
  "averageWaitingMinutes": null,
  "peakHours": [{ "hour": 10, "appointments": 0 }],
  "uniquePatients": 0,
  "dailyTrend": [{ "date": "2026-12-11", "total": 0, "completed": 0 }],
  "doctorWorkload": [{ "doctorId": "...", "name": "Dr. ...", "specialization": "...", "total": 0, "completed": 0 }]
}
```

`dailyTrend` is zero-filled and continuous: it covers the requested `from`/`to`, defaults to the last 14 days, and is capped at 90 days. `doctorWorkload` lists the six busiest doctors. `peakHours` lists the top five local start hours.
For `admin`, results cover approved organizations (optionally narrowed by `clinicId`); for `org_admin` they always cover the caller's own organization.

### Audit log entries

Each entry has `actor`, `actorRole`, `action`, `entityType`, `entityId`, `patient`, `metadata`, `ip`, `createdAt`. Actions are exact strings; audit entries expire after `AUDIT_RETENTION_DAYS`. Current actions include `auth.registered`, `auth.email_verified`, `auth.email_change_requested`, `auth.email_changed`, `auth.password_changed`, `auth.password_reset_requested`, `auth.password_reset_completed`, `appointment.*` (booked, rescheduled, cancelled, checked_in, started, completed, no_show, walk_in, claimed_from_waitlist), `consultation.created`, `consultation.amended`, `consultation.viewed`, `prescription.issued`, `prescription.edited`, `prescription.revoked`, `prescription.viewed`, `prescription.pdf_downloaded`, `access.history_denied`, `access.prescription_denied`, `patient.registered`, `patient.profile_updated`, `patient.history_viewed`, `availability.updated`, `availability.removed`, `leave.created`, `permission.staff_created`, `permission.doctor_created`, `permission.user_updated`, `clinic.created`, `clinic.updated`, `doctor.updated`, `organization.registered`, `organization.approved`, `organization.rejected`, `organization.profile_updated`, `invoice.created`, `invoice.auto_created`, `invoice.updated`, `invoice.finalized`, `invoice.pdf_downloaded`, `invoice.refunded`, `invoice.refund_recorded`, `billing.cash_recorded`, `payment.recorded`, `payment.order_created`, `payment.verified`, `payment.webhook_failed`, `payment.signature_invalid`, `payment.refunded`, `refund.gateway_requested`, `refund.processed`, `privacy.consent_recorded`, `privacy.consent_withdrawn`, `privacy.data_exported`, `privacy.correction_requested`, `privacy.erasure_requested`, `privacy.erasure_completed`, `privacy.request_completed`, `ai.chat`, `ai.appointment_assistant`, `ai.analytics_query`, `ai.conversation_deleted`. Filtering by `action` is an exact match; `from`/`to` date filters are not supported.

## AI assistants

Every `/ai/*` endpoint is authenticated and rate limited by `aiLimiter` (`AI_RATE_LIMIT_MAX` per `AI_RATE_LIMIT_WINDOW_MINUTES` per IP; default 240 per 15 minutes). Request bodies are strict Zod schemas. Provider API keys live only in server env and are never returned to clients or written to audit logs.

**External provider gating.** External AI is active only when `AI_EXTERNAL_OPT_IN=true`, `AI_PROVIDER` is an external provider, and `AI_API_KEY` is configured. Even then, `POST /ai/chat` and `POST /ai/analytics` use the external provider only if the signed-in user has active `external_ai` consent for the current `PRIVACY_NOTICE_VERSION`; otherwise the deterministic rules engine answers. Before any outbound call, URLs, emails, 12-digit IDs, 10+ digit numbers and phone-like strings are redacted. This path is NOT TESTED against a real provider in this workspace.

| Method and path | Roles | Body / query |
|---|---|---|
| GET /ai/config | any authenticated | – (public AI configuration: provider, `llmEnabled`, model, voice capability, languages, `maxMessageChars`, disclaimer, suggested prompts, and `externalProcessing: { enabled, requiresUserConsent, dataMinimization }`) |
| POST /ai/chat | P | `{ message, language?: "en"\|"hi", conversationId?, inputMode?: "text"\|"voice", location?: {lat,lng}, transcriptConfirmed? }` |
| POST /ai/appointment-assistant | P | `{ message?, conversationId?, language?, inputMode?, location?, selection?, confirm?, transcriptConfirmed? }` — at least one of `message`, `selection`, `confirm:true` |
| POST /ai/analytics | A, OA | `{ question, conversationId?, language?, range?: { preset? , from?, to? }, clinicId? }` |
| GET /ai/conversations | any authenticated | `?scope (chat\|appointment\|analytics), page, limit (max 50)` — own conversations only |
| GET /ai/conversations/:id | owner only | full conversation with messages (404 for anyone else) |
| DELETE /ai/conversations/:id | owner only | deletes one conversation (404 for anyone else) |

### Chat response (`POST /ai/chat`)
```json
{
  "conversationId": "…", "scope": "chat", "intent": "term_explanation", "language": "en",
  "reply": "…",
  "cards": [{ "type": "term", "term": "HbA1c", "title": "HbA1c", "plain": "…", "category": "…", "source": "SmartClinic health library" }],
  "actions": [{ "label": "Find a doctor", "to": "/doctors" }],
  "suggestions": [""],
  "disclaimer": "…", "provider": "rules", "llmUsed": false
}
```
Card types: `doctor`, `organization`, `appointment`, `term`. Actions are `{ label, to }` navigation links or `{ label, kind: "open_appointment", prompt }` hand-offs to the appointment assistant. Voice requests (`inputMode: "voice"`) also return `voice: { enabled, language, locale, recognition: "browser", synthesis: "browser", requiresTranscriptConfirmation: true, textFallback: true, … }` and `transcript: { confirmed }`.

Chat covers: emergency redirection, refusal to diagnose or prescribe, general health/wellness information, medical-term explanations, navigation help, nearby organization discovery, doctor search (real listings only), the patient's real upcoming appointments and appointments page help, in English and Hindi. Unknown cities return zero matches instead of silently widening the search.

### Appointment assistant (`POST /ai/appointment-assistant`)
```json
{
  "conversationId": "…", "scope": "appointment", "intent": "book_confirm", "language": "en",
  "reply": "…",
  "cards": [],
  "actions": [
    { "label": "Confirm", "kind": "confirm" },
    { "label": "Cancel", "kind": "decline" }
  ],
  "suggestions": [],
  "pending": {
    "type": "book", "token": "…", "summary": "Book Dr. … on …", "expiresAt": "…",
    "params": { "doctorId": "…", "startAt": "…" }
  },
  "results": [],
  "disclaimer": "…", "provider": "rules", "llmUsed": false
}
```
`selection` kinds:
- `{ "kind": "doctor", "doctorId": "<id>" }` — show that doctor's real open slots and fee
- `{ "kind": "slot", "doctorId": "<id>", "startAt": "<ISO with offset>" }` — choose a slot (creates a pending booking, never books yet)
- `{ "kind": "appointment", "appointmentId": "<id>", "action": "cancel"\|"reschedule" }` — start cancelling / rescheduling one of the patient's own upcoming appointments
- `{ "kind": "confirm" }` or `{ "kind": "decline" }` — confirm or drop the pending action (the same works by typing yes/no in `message`, or `confirm: true`)

Nothing is booked, cancelled or rescheduled until the patient explicitly confirms a pending action (valid for 10 minutes). Execution calls the same appointment service as `POST /appointments`, `PATCH /appointments/:id/reschedule` and `POST /appointments/:id/cancel`, so slot locks, conflict checks and permissions are identical. Intents include `doctor_choices`, `book_slots`, `book_confirm`, `book_confirmed`, `book_failed`, `book_no_doctors`, `book_no_slots`, `doctor_unavailable`, `slot_invalid`, `declined`, `no_pending`, `upcoming`, `cancel_choices`, `cancel_confirm`, `cancel_confirmed`, `cancel_failed`, `cancel_unavailable`, `reschedule_need_time`, `reschedule_choices`, `reschedule_slots`, `reschedule_confirm`, `reschedule_confirmed`, `reschedule_failed`, `reschedule_unavailable`, `reschedule_no_slots`, `nearby_orgs`, `earliest_slots`.

### Analytics assistant (`POST /ai/analytics`)
The question is mapped to one allowlisted operation; the server then validates the operation and date range, resolves the caller's organization scope, and runs fixed MongoDB aggregations with an organization filter. Numbers come only from those aggregations; an optional LLM pass may only rephrase text and is rejected if it introduces any number not present in the verified facts.

```json
{
  "conversationId": "…", "scope": "analytics", "intent": "revenue_summary", "operation": "revenue_summary",
  "reply": "…", "language": "en",
  "range": { "from": "2026-12-01", "to": "2026-12-31", "label": "This month", "preset": "this_month", "timezone": "UTC+05:30" },
  "comparisonRange": null, "rangeComparison": null,
  "metrics": [{ "key": "netReceived", "label": "Net revenue received", "value": 755, "format": "currency", "hint": "…" }],
  "table": { "columns": [{ "key": "doctor", "label": "Doctor", "format": "text" }], "rows": [], "caption": "…" },
  "chart": { "type": "bar", "title": "…", "labels": ["…"], "series": [{ "name": "…", "data": [0] }] },
  "definitions": [{ "key": "revenueNet", "text": "…" }],
  "notes": ["…"], "restricted": false, "defaultedRange": true, "denied": null,
  "suggestions": ["…"], "provider": "rules", "llmUsed": false
}
```
- `metrics[].format`: `number` (Indian grouping), `currency` (₹), `percent` (value + `%`, `null` → `—`) or `text`.
- `chart.type`: `bar` or `line`; `table.columns[].format`: `text`, `number`, `currency`, `percent`, `date`.
- `range` is `null` for unsupported questions and denied requests (nothing is queried); `defaultedRange` is `true` when no dates were specified and the operation's default period was used.
- Default range is `this_month`; trend operations (`appointments_monthly_trend`, `revenue_monthly_trend`, `patients_monthly_growth`) default to `last_6_months`; `appointments_peak_month` defaults to `last_12_months`. Presets: `today, yesterday, tomorrow, this_week, last_week, this_month, last_month, last_7_days, last_30_days, last_6_months, last_12_months, this_year, last_year, all_time, custom` (custom requires both `from` and `to`). The maximum range is 1100 days; dates are interpreted in the organization's IANA `timezone` when set (new/seeded organizations use `Asia/Kolkata`), falling back to `utcOffsetMinutes` for legacy records; the `range.timezone` field reports the zone/offset used. Auto (no `range`) lets the server parse dates from the question text.
- Scope: `admin` queries all approved active organizations, or one organization when `clinicId` or an organization name is given in the question. `org_admin` is always limited to their own organization; passing another organization's `clinicId` is rejected with 403, and asking about another organization by name or for a cross-organization comparison returns `restricted: true` with the explanation in `notes`/`reply` (for branch comparison, own-organization figures are shown with `restricted: true`; a named other organization returns no data).
- Allowlisted operations: `appointments_summary`, `appointments_today`, `appointments_tomorrow`, `appointments_comparison`, `appointments_monthly_trend`, `appointments_peak_day`, `appointments_peak_month`, `appointments_by_specialization`, `doctors_performance` (most completed, per-doctor and workload), `doctors_most_cancelled`, `doctors_active_count`, `patients_summary`, `patients_demand_days`, `patients_by_department`, `patients_monthly_growth`, `revenue_summary`, `revenue_comparison`, `revenue_by_doctor`, `revenue_by_specialization`, `revenue_monthly_trend`, `branches_comparison`, `organization_overview`.
- Definition keys returned across operations: `completed`, `cancelled`, `completionRate`, `cancellationRate`, `noShowRate`, `revenueNet`, `revenueCollected`, `revenueRefunded`, `pendingPayments`, `activeDoctor`, `uniqueVisitedPatients`, `bookedPatients`, `registeredNew`, `returningPatients`, `appointmentsByClinicDate`.

Metric definitions:
- **completed** — appointments with status `completed` in the period (appointment counts use each appointment's clinic-local date `YYYY-MM-DD`).
- **cancelled** — appointments with status `cancelled` in the period.
- **completion rate** — completed ÷ all appointments in the period × 100.
- **cancellation rate** — cancelled ÷ all appointments in the period × 100.
- **unique visited patients** — distinct patients with at least one completed appointment in the period.
- **booked patients** — distinct patients with any appointment in the period.
- **registered new patients** — patient accounts created in the period.
- **returning patients** — completed-visit patients in the period whose first completed visit in scope was before the period started.
- **received (collected) revenue** — `success` payments (manual or captured; `authorized` never counts) whose `paidAt` falls in the period.
- **refunded** — payments with status `refunded` whose `refundedAt` falls in the period (only after the refund is processed).
- **net revenue** — collected minus refunded; pending/failed payments are never counted as received.
- **pending** — invoices with status `pending`, `partially_paid` or `failed` and `balanceDue > 0` (outstanding balance, not revenue).
- **active doctor** — doctor profile active and login account active.

Audit actions: `ai.chat`, `ai.appointment_assistant`, `ai.analytics_query` (metadata: operation, intent, dateFrom, dateTo, scope `single_organization`/`all_organizations`, clinicId, clinicCount, restricted, denied code, language — never the raw question text), `ai.conversation_deleted`.

### Conversations
`GET /ai/conversations` → `{ items: [{ id, scope, title, language, messageCount, lastMessage, createdAt, updatedAt }], meta }`.
`GET /ai/conversations/:id` → `{ id, scope, title, language, messageCount, lastMessage, createdAt, updatedAt, messages: [{ role: "user"|"assistant", text, intent?, data?, createdAt }] }`.
History is bounded by `AI_HISTORY_MESSAGES` (default 40) and each request sends at most `AI_CONTEXT_MESSAGES` (default 12) recent turns to the provider.

## Socket.IO
Browser clients connect with the session cookie (`io(URL, { withCredentials: true })`); non-browser clients may pass `{ auth: { token } }`. Rooms are assigned from the account. Sockets are disconnected on logout, password reset/change, email change, erasure and deactivation.

| Server event | Sent to |
|---|---|
| ready | the connecting client |
| appointment:updated | patient, doctor, organization reception, organization admin |
| queue:updated | doctor, organization reception, organization admin |
| queue:position | each waiting patient |
| waitlist:slot | waitlisted patients |
| notification:new | recipient |

Admins may emit `clinic:join` with a clinic id to watch that clinic.
