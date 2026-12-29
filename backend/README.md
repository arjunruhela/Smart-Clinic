# SmartClinic Backend

Multi-organization clinic management and patient portal API: Node.js, Express 5, MongoDB/Mongoose 9, HttpOnly cookie sessions (or bearer tokens for non-browser clients), Socket.IO.
College demonstration project. **Use fictional data only; this is not a medical system.**

## Run

Needs Node.js 20.19+ and MongoDB (local or a free Atlas cluster).

    npm install
    cp .env.example .env     # set APP_URL, MONGO_URI, JWT_SECRET, SEED_PASSWORD, CORS_ORIGINS
    npm run seed             # wipes the database and loads demo data (relative to today)
    npm run dev              # http://localhost:4000/api/health

Optional single-origin mode: if `frontend/dist` exists (run `npm run build` in `frontend`), the API also serves the built SPA with history fallback, so `npm run start` on port 4000 hosts the whole app. During development Vite serves the app on `http://localhost:5173` instead, and `CORS_ORIGINS` must match it. `APP_URL` is the public web origin used in email links (`/verify-email`, `/reset-password`, `/verify-email-change`) and as a trusted same-origin for cookie CSRF checks.

### Environment variables (`backend/.env.example`)

| Group | Variables | Notes |
|---|---|---|
| Core | `NODE_ENV`, `PORT`, `APP_URL`, `MONGO_URI`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `BCRYPT_ROUNDS`, `CORS_ORIGINS`, `TRUST_PROXY`, `INSTANCE_COUNT`, `SHUTDOWN_TIMEOUT_MS` | `TRUST_PROXY=1` only behind a single reverse proxy. `INSTANCE_COUNT` must stay `1` (rate limits and Socket.IO rooms are in-process; >1 fails startup). `CORS_ORIGINS` also drives CORS and the CSP `connect-src`; disallowed origins receive no `Access-Control-Allow-Origin` header |
| Session cookie | `SESSION_COOKIE_NAME`, `COOKIE_SECURE` | HttpOnly, SameSite=Lax, Path=/; `Secure` is forced outside development/test. Cookie-authenticated mutating requests require an `Origin`/`Referer` matching the allowed origins |
| Seed | `SEED_PASSWORD` | Password of every demo account |
| Reminders | `REMINDER_LEAD_MINUTES` (default 60), `REMINDER_MAX_ATTEMPTS` (5), `REMINDER_BACKFILL_BATCH` (500) | One-hour reminder before the visit (`REMINDER_HOURS_BEFORE` legacy alias); retryable failures use exponential backoff up to the max attempts; backfill is paged |
| Email (optional) | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Leave `SMTP_HOST` empty to skip real email delivery (status stored as `skipped`); in-app, Socket.IO and Web Push reminders still work. Account verification/password-reset links need SMTP to reach users |
| Razorpay (optional) | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_API_BASE`, `PAYMENT_ORDER_TTL_MINUTES` (15) | Leave keys empty to disable online payments; cash / manual payments keep working. Secrets stay server-side; the frontend only receives the public `keyId` from `GET /api/payments/config` |
| Web Push (optional) | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Generate with `npx web-push generate-vapid-keys` |
| AI assistants (optional) | `AI_PROVIDER`, `AI_API_KEY`, `AI_EXTERNAL_OPT_IN` (default false), `AI_BASE_URL`, `AI_MODEL`, `AI_TIMEOUT_MS`, `AI_MAX_TOKENS`, `AI_CONTEXT_MESSAGES`, `AI_HISTORY_MESSAGES`, `AI_MAX_MESSAGE_CHARS`, `AI_RATE_LIMIT_WINDOW_MINUTES`, `AI_RATE_LIMIT_MAX`, `AI_VOICE_PROVIDER` | See [AI assistants](#ai-assistants) |
| Account emails | `EMAIL_VERIFY_TTL_MINUTES`, `PASSWORD_RESET_TTL_MINUTES`, `EMAIL_CHANGE_TTL_MINUTES` | Single-use hashed tokens; default 60/30/60 minutes |
| Retention | `AI_CONVERSATION_RETENTION_DAYS` (90), `AUDIT_RETENTION_DAYS` (1825), `NOTIFICATION_RETENTION_DAYS` (365), `AUTH_TOKEN_RETENTION_DAYS` (2) | TTL indexes rebuilt at startup; `0` disables that TTL and requires an external archival/erasure process |
| Privacy notice | `PRIVACY_NOTICE_VERSION`, `GRIEVANCE_OFFICER_NAME`, `GRIEVANCE_EMAIL`, `GRIEVANCE_PHONE`, `DPO_EMAIL`, `PRIVACY_RETENTION_SUMMARY` | Versioned notice served by `GET /api/privacy/notice`; changing the version re-prompts optional consents. Review all text with qualified Indian counsel before go-live |

The defaults (`AI_PROVIDER=rules`, empty key) need no external service: every AI feature works with the deterministic built-in engine.

### Demo logins

Password for every seeded account = `SEED_PASSWORD` (default in `.env.example`: `ChangeMe123!`). All emails are `@smartclinic.test`.

| Role | Emails |
|---|---|
| Platform admin | `admin` (Aarav Admin) |
| Organization admins | `ayesha` (Sunrise, approved), `rohit` (Lakeside, approved), `neha` (City Care, approved), `kunal` (NewLife, pending), `suresh` (QuickCure, rejected) |
| Receptionists | `reception` (Sunrise), `pooja` (Lakeside), `manish` (City Care) |
| Doctors | `kabir`, `nisha`, `arjun`, `sana` (Sunrise); `ananya`, `dev`, `farhan` (Lakeside); `ritu`, `sameer` (City Care) |
| Patients | `asha`, `rahul`, `meera`, `vikram`, `priya`, `karan`, `sneha`, `imran` |

`npm run seed` builds five fictional organizations (three approved, one pending, one rejected), doctors with weekly hours and leaves, patients with health profiles, several weeks of past visits with consultations and prescriptions, upcoming appointments, today's live queue, a waitlist entry, invoices and payments with mixed methods/statuses, and sends reminder tasks for upcoming visits. Dates are computed from the day the seed runs.

## Test

    npm test

111 integration tests (`node:test` + `supertest` + `mongodb-memory-server`). The first run downloads a MongoDB binary; set `MONGOMS_SYSTEM_BINARY=/path/to/mongod` to reuse an installed one. AI tests pin `AI_PROVIDER=rules` and an empty `AI_API_KEY`, so no external AI calls are made; the optional LLM phrasing pass and the external-provider opt-in/consent/redaction path are exercised with a stubbed provider. Razorpay refund/order/webhook flows are exercised with a mocked gateway client (`tests/refunds.test.js`, `tests/payments.test.js`); hardening, privacy and timezone tests live in `tests/hardening.test.js` and `tests/timezone.test.js`. Real external Razorpay, SMTP, VAPID and AI provider calls remain **NOT TESTED** without credentials.

## Structure

    src/config            environment and database
    src/models            Mongoose schemas and indexes (users, organizations/clinics, doctors, appointments, invoices, payments, AI conversations …)
    src/validators        Zod schemas (unknown fields are rejected)
    src/middleware        auth, validation, errors, rate limits (apiLimiter, authLimiter, aiLimiter)
    src/routes            URL -> role check -> controller
    src/controllers       request handling and ownership checks
    src/services          booking, queue, waitlist, billing, payments, notifications, audit, analytics, reminders, PDFs
    src/sockets           Socket.IO authentication and rooms
    src/seed              fictional demo data (idempotent wipe + insert, refuses production)
    src/ai                AI assistant module (see below)
    docs/API.md           endpoint reference

## Organizations and roles

An organization is stored in the `Clinic` model (`hospital`, `clinic`, `diagnostic_center`, `specialty_center`) with an `approvalStatus` of `pending`, `approved` or `rejected`, plus an optional IANA `timezone` (new organizations default to `Asia/Kolkata`; legacy documents fall back to `utcOffsetMinutes`). The platform `admin` approves or rejects registrations, manages all staff and can see all organizations' data. `org_admin`, `receptionist` and doctor accounts are linked to one organization (`user.clinic`) and every query is filtered to it. Approved/active organization status is enforced centrally for every organization-bound role and for staff creation/assignment, so a pending or rejected organization cannot perform operational actions. Patients are global accounts that can discover any approved organization, doctor and open slot (`/api/discover/*`), book across organizations and keep their own clinical history.

### Clinical record custody

- A doctor can read a patient's history only if the patient has an active care relationship at the doctor's own approved organization (`checked_in`, `in_progress`, `completed`, or a past `booked` appointment). Future-only bookings, unapproved organizations and other organizations' records are denied and the denied probe is audited.
- Prescription reads/PDFs require the same custody rule; an unauthorized prescription id returns 404. Patient self-access is always allowed for their own records.
- Completed consultations are amended with a required reason; every edit appends a versioned amendment entry (actor, time, changed fields, reason). At most one active (`issued`) prescription per appointment is enforced by a unique partial index.

## Billing and payments

Invoices belong to an organization and carry line items, discount, tax, total, amount paid and `balanceDue`. Payments are either manual (cash / card / UPI / netbanking / wallet / other recorded at the facility) or Razorpay (order → checkout → signature verification → webhook). Only `captured` payments (or manual `success` payments) count as collected; `authorized` is held as pending capture. Balances and invoice status are computed server-side; gateway orders always use the full server-computed balance and reuse at most one open order per invoice (TTL `PAYMENT_ORDER_TTL_MINUTES`); idempotency keys are scoped to `{clinic, invoice, key}`; signatures are verified before any replay response.

Refunds create `Refund` records per payment: `POST /api/invoices/:id/refund` takes `{ reason?, mode?: 'gateway' | 'manual', reference?, idempotencyKey? }`. Online payments refund through Razorpay (`refundPayment`, with our refund id in notes) and stay pending until the `refund.processed` webhook; `refund.failed` or a definite gateway rejection marks the refund failed; an unreachable gateway leaves it pending for webhook reconciliation. Manual/cash refunds require an external `reference`. While a refund is pending, the invoice is locked against new payments and orders. Webhook events handled: `payment.captured`, `payment.authorized` (no credit), `payment.failed`, `refund.processed`, `refund.failed`.

Invoice and prescription PDFs are generated server-side and streamed; no files are written to disk. Organisations may supply a bounded inline `data:image/(png|jpeg)` logo (decoded and magic-byte checked locally) or an `https://` logo URL for browser display only — the server never fetches remote logos. Website URLs must be valid `https://` URLs without credentials.

## AI assistants

All AI endpoints live under `/api/ai` (see `docs/API.md` for request/response shapes). Every endpoint is authenticated and rate limited by `aiLimiter`.

    src/ai/config        aiConfig (public + secret view), lexicon (intents, terms, Hindi/English hints)
    src/ai/validators    strict Zod request schemas
    src/ai/routes        /config, /chat, /appointment-assistant, /analytics, /conversations
    src/ai/controllers   response shaping
    src/ai/services      providerService, conversationService, dateRangeService, chatService, appointmentAssistantService, analyticsQueryService, analyticsAssistantService, voiceAssistantService
    src/ai/tools         analyticsTools (fixed aggregations), healthcareTools (doctor / organization / appointment lookups for the patient assistants)

| Assistant | Endpoint | Roles | What it does |
|---|---|---|---|
| Healthcare chat | `POST /ai/chat` | patient | General health & wellness Q&A, medical-term explanations, app navigation help, nearby organization discovery, real doctor search, the patient's real upcoming appointments and booking help; English + Hindi; no diagnosis or prescriptions, and emergencies are redirected to urgent care |
| Appointment assistant | `POST /ai/appointment-assistant` | patient | Natural-language booking against real doctors, real slots and real fees (with location-aware nearby search), upcoming appointments, cancel / reschedule, "earliest available slot" and "clinics near me". Every book / cancel / reschedule creates a 10-minute pending action that only executes after an explicit confirmation, and then goes through the existing appointment service |
| Analytics assistant | `POST /ai/analytics` | admin, org_admin | Natural-language questions over real organization data (appointments, doctors, patients, revenue, organization overview / branch comparison) answered with stat cards, charts, tables, definitions and the exact date range |
| Voice | `inputMode: "voice"` on chat / appointment | patient | Speech-to-text and text-to-speech use the browser's Web Speech API (`en-IN` / `hi-IN`). Depending on the browser/OS, the browser vendor may process microphone audio in its own cloud service; the UI requires an active `voice_input` consent for the current notice version before opening the microphone, places the recognised transcript in the composer for review before sending, and always offers typing as the equivalent alternative. Speech playback can be stopped at any time |
| History | `/ai/conversations` | owner | Private per-account conversation list, detail and delete (404 for anyone else); bounded by `AI_HISTORY_MESSAGES`; TTL via `AI_CONVERSATION_RETENTION_DAYS` |

Providers and fallback:
- `AI_PROVIDER=rules` (default) or no `AI_API_KEY`: everything is answered by the deterministic rules engine from real database data. `GET /api/ai/config` reports `provider: "rules"`, `llmEnabled: false`.
- External AI is opt-in: `AI_EXTERNAL_OPT_IN=true` **and** a provider **and** `AI_API_KEY` are all required before any external call is possible. In addition, chat and analytics require the signed-in user to hold an active `external_ai` consent for the current `PRIVACY_NOTICE_VERSION`; without it the deterministic answer is returned. `GET /api/ai/config` exposes `externalProcessing: { enabled, requiresUserConsent, dataMinimization }` and public `GET /api/privacy/notice` reflects `ai.externalProviderEnabled`.
- When enabled and consented, `AI_PROVIDER=openai` or `openai-compatible` calls the OpenAI-compatible Chat Completions endpoint through `fetch` with a timeout (`AI_TIMEOUT_MS`) and token cap (`AI_MAX_TOKENS`). Before sending, `providerService` redacts direct identifiers from the text (URLs, email addresses, 12-digit IDs, 10+ digit numbers and phone-like strings) and only minimal context is sent (the user's message, recent bounded turns, public catalog facts, or the already-computed analytics fact text). If the provider fails, times out, is not opted in or the key is missing, the deterministic answer is returned unchanged. This path is **NOT TESTED** against a real provider in this workspace and requires a DPA and legal review before production use.
- Analytics numbers are never produced by the LLM: the question maps to one allowlisted operation, the server validates it and the date range, resolves the caller's organization scope, runs fixed MongoDB aggregations filtered by organization, and writes the explanation deterministically. An LLM polish of an analytics reply is accepted only if every number in it appears in the deterministic fact text.
- Audit log actions: `ai.chat`, `ai.appointment_assistant`, `ai.analytics_query` (operation, intent, dates, scope, clinicId, clinicCount, restricted flag, denied code, language — never the question text), `ai.conversation_deleted`.

Analytics definitions (also returned with every answer): completed = status `completed`; cancelled = status `cancelled`; completion rate = completed ÷ all appointments in the period × 100; unique visited patients = distinct patients with ≥ 1 completed visit; booked patients = distinct patients with any appointment in the period; registered new = patient accounts created in the period; received revenue = `captured`/manual `success` payments with `paidAt` in range; net = received − refunded payments with `refundedAt` in range; pending = invoices `pending` / `partially_paid` / `failed` with `balanceDue > 0` (never counted as received). Date ranges are interpreted in the organization's IANA `timezone` when present (new/seeded organizations use `Asia/Kolkata`), falling back to the legacy `utcOffsetMinutes`; they default to this month (last 6 months for trends, last 12 months for peak month) and are capped at 1100 days. `org_admin` is always restricted to their own organization; only the platform `admin` can compare organizations.

## Account lifecycle, sessions, privacy and operations

- **Sessions:** `POST /api/auth/login`, `/register`, `/auth/password` and `POST /api/organizations/register` set an HttpOnly SameSite=Lax cookie (`smartclinic_session` by default; `Secure` outside development/test). Browser responses do not include the raw token. Non-browser clients that need a bearer token send `X-Auth-Mode: bearer`; `Authorization: Bearer` is always accepted. Cookie-authenticated non-safe methods require `Origin`/`Referer` to match `CORS_ORIGINS`/`APP_URL` (403 `CSRF_ORIGIN_MISSING` / `CSRF_ORIGIN_INVALID` / `CSRF_ORIGIN_MISMATCH`). Logout, password change/reset, email change and deactivation bump `tokenVersion`, disconnect sockets and clear the cookie.
- **Email verification, reset, email change:** `POST /api/auth/verify-email`, `/resend-verification`, `/forgot-password`, `/reset-password`, `PATCH /api/auth/email`, `POST /api/auth/verify-email-change`. Tokens are random, stored hashed, single-use and time-limited; responses stay generic to avoid account enumeration. Links point to `${APP_URL}/verify-email|/reset-password|/verify-email-change?token=…`. Delivery requires SMTP (not configured here, so delivery is **NOT TESTED**).
- **Privacy:** `GET /api/privacy/notice` (public), `POST /api/privacy/consent`, `POST /api/privacy/consent/withdraw`, `GET /api/privacy/export`, `GET/POST /api/privacy/requests`, admin `GET/PATCH /api/admin/privacy-requests`. Purposes: `account_and_care`, `ai_assistant`, `voice_input`, `external_ai`. Export creates a completed `export` request and returns the bundle; patient self-erasure runs immediately and cancels upcoming appointments, while staff erasure requests wait for platform-admin completion; corrections and consent withdrawals are reviewed by admins. Every step is audited.
- **Health and shutdown:** `GET /api/health` is liveness only; `GET /api/health/ready` returns 503 `NOT_READY` until startup completes and MongoDB responds, and during drain. SIGTERM/SIGINT stop jobs, fail readiness, close idle connections and Socket.IO, wait up to `SHUTDOWN_TIMEOUT_MS` for in-flight HTTP requests, then disconnect MongoDB.
- **CSP:** Helmet runs an explicit environment-aware policy: scripts only from self (no `unsafe-eval`/inline), images from self/data/blob/OpenStreetMap tile hosts and `https:` logos, `connect-src` limited to self plus `CORS_ORIGINS` (and websocket equivalents), `frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and `upgrade-insecure-requests` only in production. Browser rendering under this CSP in single-origin production mode was not exercised in a real browser here (**NOT TESTED**).

## Design decisions

- **No double booking:** each appointment stores 5-minute lock keys under a unique index, for both doctor and patient. This is atomic and needs no transactions or replica set.
- **Status flow:** booked -> checked_in -> in_progress -> completed; booked/checked_in -> cancelled or no_show.
- **Waitlist:** everyone waiting for that doctor and date is notified; the first claim wins.
- **Waiting time:** a range from queue position and the last 20 consultations.
- **Privacy:** clinical records are visible to the patient and doctors with an active care relationship at their own approved organization (see Clinical record custody). Admin, org_admin and reception cannot read them. Denied cross-organization/prescription probes are audited.
- **Sessions:** browser sign-in uses an HttpOnly cookie with origin-checked mutations; logout, password reset/change, email change and deactivation end all sessions. Deactivating a user or doctor disconnects their sockets.
- **Audit log** records who did what and when with identifiers and field names only, never clinical content or raw AI question text. Audit entries expire after `AUDIT_RETENTION_DAYS` (TTL).
- **Webhook security:** Razorpay webhooks verify the HMAC signature over the raw request body before any state change; verify signatures are also checked before returning a replay response.
- **Retention:** TTL indexes are configured for AI conversations, notifications, audit logs and auth tokens; set a variable to `0` to disable that TTL only if an equivalent external archival/erasure process exists.
- **Timezone:** each organization stores an optional IANA `timezone`; new organizations default to `Asia/Kolkata`. Legacy documents without it fall back to `utcOffsetMinutes`.
- **Waitlist expiry:** computed against each organization's local date.
- **Discovery with a date filter:** availability is computed in a fixed number of batched queries (`openSlotsForDoctors`) rather than sequential per-doctor queries; results are then sorted and paginated. No load benchmark was run.

## Known limits

- New organizations have an IANA timezone; legacy organizations without one still use a fixed UTC offset (no DST for those records). Changing an organization's timezone does not rewrite historical records.
- Changing weekly hours does not move existing appointments.
- Reminder jobs run inside the API process; retryable failures use exponential backoff up to `REMINDER_MAX_ATTEMPTS`, stale claims are released, backfill is paged and missed starts are expired. There is no external durable queue/worker process.
- Socket rooms and rate-limit counters are in memory; run a single instance. `INSTANCE_COUNT>1` fails startup until a shared rate-limit store and Socket.IO adapter are implemented.
- Not done for production use: field-level encryption, formal breach-notification runbook, backup/restore automation. The privacy notice, grievance/DPO contacts and retention schedule are defaults only and require qualified Indian counsel sign-off; this is not a compliance certification.
- AI: the live external provider path is untested without credentials and is disabled unless `AI_EXTERNAL_OPT_IN=true` plus key plus user consent; browser speech recognition/synthesis depend on the browser and may be cloud-processed by the browser vendor.
- External integrations (Razorpay, SMTP, Web Push, external AI) are implemented and unit/integration-tested with mocks or stubs only; they are **NOT TESTED** against live services in this workspace.

See [docs/API.md](docs/API.md) for endpoints.
