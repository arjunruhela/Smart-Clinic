# SmartClinic — Multi-Organization Clinic Platform with AI Assistants

A full-stack healthcare workspace for a network of hospitals and clinics: patients discover nearby care and doctors across organizations and book visits, doctors run consultations and issue prescriptions, reception manages the front desk, organization admins run their own hospital, and platform administrators approve organizations and oversee the whole network. Three AI assistants add a patient healthcare chatbot, conversational appointment booking (with voice) and natural-language analytics for admins.

The backend is an Express 5 + MongoDB + Socket.IO API. The frontend is a React 18 + Vite single-page app built around a custom design system with light/dark themes, real-time queue updates, keyboard-driven navigation and a responsive layout.

> **Demo project — use fictional data only.** This is a college demonstration project, not a certified medical record system. The AI assistants do not diagnose or prescribe.

---

## Highlights

- **Patient portal** — book any doctor of any approved organization, discover nearby hospitals/clinics and search doctors across organizations, join a waitlist for fully booked days and claim released slots, follow a live queue token, read visit history, consultations and prescriptions (with PDF download), view invoices and pay online when Razorpay is configured, manage health profile and emergency contact.
- **AI Healthcare Assistant** — floating "Ask AI" chat on patient pages and a full page (`/ai/assistant`): general health and wellness Q&A, medical-term explanations, navigation help, nearby care discovery, real doctor search and the patient's real upcoming appointments — in English and Hindi, by text or voice, with private conversation history.
- **AI Appointment Assistant** (`/ai/appointment`) — natural-language booking: "Book a dermatologist in Pune tomorrow afternoon" → real doctors, real open slots, real fees → explicit confirmation before anything is booked, cancelled or rescheduled. Voice input and spoken replies included.
- **AI Analytics Assistant** (`/ai/analytics`) — "Ask AI About Your Hospital": admins ask questions in plain English/Hindi and get stat cards, charts, tables, the exact date range and metric definitions computed from real organization data through fixed, allowlisted database queries. `org_admin` is always limited to their own organization.
- **Doctor workspace** — daily overview, live queue with in-room timer and waiting estimates, consultation workspace (clinical notes, prescription builder with issuing/revoking, patient snapshot with allergies and history), weekly availability, slot length and leave management.
- **Reception desk** — patient search and registration, booking on behalf of patients, walk-ins that join today's queue instantly, check-in/no-show/reschedule from the appointments board, invoicing and manual payments, real-time queue view.
- **Organization admin** — organization dashboard, profile, own doctors and availability, own staff (receptionists), own patients, invoices and billing reports, own audit trail and AI analytics.
- **Platform admin** — approve/reject organization registrations, manage all people and organizations, cross-organization analytics (existing dashboard + AI analytics), global audit trail.
- **Billing & payments** — invoices with line items, discount, tax, PDF; manual payments (cash, card, UPI, netbanking, wallet, other); Razorpay orders, signature verification and webhook handling when keys are configured; one open gateway order per invoice and server-computed balances; refunds with gateway orchestration (Razorpay refund + `refund.processed` / `refund.failed` webhooks) or recorded manual refunds that require an external reference; billing reports.
- **Privacy & data rights** — versioned privacy notice, purpose-specific consent records and withdrawal, data export, correction requests, erasure workflows, grievance/DPO contacts, configurable retention (TTL) for AI conversations, notifications and audit logs.
- **Real-time** — Socket.IO pushes appointment changes, queue moves, waitlist offers and notifications; the UI refreshes lists, badges and toasts automatically.
- **Security** — role-based access with organization isolation (clinical history is limited to the treating doctor's own approved organization and an active care relationship), no double booking (atomic 5-minute slot locks), privacy of clinical records and invoices, HttpOnly session cookies with same-origin CSRF checks, AI endpoints authenticated + rate limited + validated, secrets backend-only, audit logging including AI actions, session invalidation on logout/deactivation.
- **Design** — Plus Jakarta Sans typography, deep teal/emerald palette with amber/violet/rose accents, glassy cards, dark mode, animated charts, toasts, modals, drawers, command palette (`Ctrl/Cmd + K`), reduced-motion support and responsive layouts down to phones.

---

## Requirements

- Node.js **20.19+** (required by the backend package)
- npm
- MongoDB running locally, or a MongoDB Atlas connection string

---

## Quick start

### 1. Backend

```powershell
cd backend
Copy-Item .env.example .env
# edit .env: set MONGO_URI and a long random JWT_SECRET (CORS_ORIGINS stays http://localhost:5173)
npm install
npm run seed      # optional: wipes the database and loads rich fictional demo data
npm run dev       # http://localhost:4000/api/health
```

`npm run seed` refreshes all demo data **relative to the day you run it**: five organizations (three approved, one pending, one rejected), doctors with weekly hours and leaves, eight patients, about three weeks of past visits with consultations and prescriptions, upcoming appointments, today's live queue, a waitlist sample, invoices and payments (cash / UPI / card / Razorpay seed records with mixed statuses) and reminder tasks for upcoming visits. It refuses to run when `NODE_ENV=production`. Set `SEED_PASSWORD` in `backend/.env` before seeding.

> If the demo data looks stale (for example after a few weeks), re-run `npm run seed`.

### 2. Frontend

In a second terminal:

```powershell
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

No `.env` file is needed for local development: `frontend/.env.development` (loaded by `npm run dev` only) sets `VITE_API_URL=http://localhost:4000` and the demo-shortcut password. If the backend runs somewhere else, copy `.env.example` to `.env` and set `VITE_API_URL` there, and update `CORS_ORIGINS` in `backend/.env` to the exact origins, then restart both. The demo login shortcuts are compiled only into development builds.

### 3. Optional: single-origin mode

The backend can serve the built frontend itself:

```powershell
cd frontend
npm run build     # production build; API base defaults to same-origin (no VITE_API_URL needed)
cd ..\backend
npm run start     # http://localhost:4000 serves both the API and the SPA
```

Any non-API `GET` request falls back to `frontend/dist/index.html`, so client-side routes such as `/ai/assistant`, `/billing/:id` or `/app` work on refresh. For a split deployment build the frontend with `VITE_API_URL` set to the API origin (it must be an `http(s)://` URL); the backend CSP also allows that origin for `connect-src`. Set `APP_URL` in `backend/.env` to the public frontend origin so email links and cookie CSRF checks use it, and add that origin to `CORS_ORIGINS`.

### 4. Optional integrations (everything works without external credentials)

| Integration | Variables (`backend/.env`) | Without credentials |
|---|---|---|
| AI provider (OpenAI-compatible) | `AI_PROVIDER=rules` (default) or `openai` / `openai-compatible`, `AI_API_KEY`, `AI_EXTERNAL_OPT_IN=true` (required even with a key), `AI_BASE_URL`, `AI_MODEL`, `AI_TIMEOUT_MS`, `AI_MAX_TOKENS`, `AI_CONTEXT_MESSAGES`, `AI_HISTORY_MESSAGES`, `AI_MAX_MESSAGE_CHARS`, `AI_RATE_LIMIT_WINDOW_MINUTES`, `AI_RATE_LIMIT_MAX` | Deterministic built-in rules engine answers every assistant request from real database data; the UI shows "Built-in rules engine"; the LLM polish pass is skipped. External AI is opt-in only, additionally requires the signed-in user's current `external_ai` consent, and redacts URLs, emails, long numeric IDs/numbers and phone-like strings before text leaves the server |
| Voice | `AI_VOICE_PROVIDER=browser` (default) | Speech recognition/synthesis use the browser's Web Speech API (`en-IN` / `hi-IN`). Depending on the browser/OS, the browser vendor may process the audio in its own cloud service; the page asks for explicit `voice_input` consent before opening the microphone, the transcript is only placed in the composer for review, and typing always works as the alternative |
| Razorpay payments & refunds | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, optional `RAZORPAY_API_BASE`, `PAYMENT_ORDER_TTL_MINUTES` | Cash and manual payments keep working; online payment endpoints return `PAYMENTS_NOT_CONFIGURED`; online payments cannot be refunded automatically, but staff can record a manual refund with an external reference. Refund webhooks: `refund.processed`, `refund.failed` |
| Email reminders & account emails | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | Reminder tasks still run and create in-app / Socket.IO / Web Push notifications; email delivery is recorded as `skipped`. Email verification and password-reset tokens are still created and audited, but the link cannot be delivered until SMTP is configured |
| Browser push | `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Push subscribe endpoints report push as unavailable; other notifications still work |

No keys or secrets are ever present in the frontend — only the optional `VITE_API_URL`. Browser sessions use an HttpOnly cookie, never Web Storage tokens.

---

## Demo accounts

All seeded accounts use the password from `SEED_PASSWORD` in `backend/.env` (`ChangeMe123!` in `.env.example`). All emails end in `@smartclinic.test`.

| Role | Email | Name | Organization |
|---|---|---|---|
| Platform admin | `admin` | Aarav Admin | — (all organizations) |
| Organization admin | `ayesha` | Ayesha Khan | Sunrise Multispeciality Clinic, Mumbai (approved) |
| Organization admin | `rohit` | Rohit Deshmukh | Lakeside Multispeciality Hospital, Pune (approved) |
| Organization admin | `neha` | Neha Kulkarni | City Care Clinic, Thane (approved) |
| Organization admin | `kunal` | — | NewLife Wellness Centre (pending approval) |
| Organization admin | `suresh` | — | QuickCure Diagnostics (rejected) |
| Receptionist | `reception` | Riya Reception | Sunrise |
| Receptionist | `pooja` / `manish` | Pooja Patil / Manish Gupta | Lakeside / City Care |
| Doctor — General Medicine / Dermatology / Cardiology / Pediatrics | `kabir`, `nisha`, `arjun`, `sana` | Dr. Kabir Rao, Dr. Nisha Verma, Dr. Arjun Mehta, Dr. Sana Khan | Sunrise |
| Doctor — Cardiology / Neurology / Orthopaedics | `ananya`, `dev`, `farhan` | Dr. Ananya Iyer, Dr. Dev Malhotra, Dr. Farhan Qureshi | Lakeside |
| Doctor — General Medicine / Dermatology | `ritu`, `sameer` | Dr. Ritu Shah, Dr. Sameer Joshi | City Care |
| Patient | `asha`, `rahul`, `meera`, `vikram`, `priya`, `karan`, `sneha`, `imran` | Asha Sample, … | global accounts |

In development builds the login screen has one-click demo shortcuts for each role. Production builds omit the shortcut UI and the demo password entirely.

---

## What each role can do

| Area | Patient | Doctor | Receptionist | Org admin | Platform admin |
|---|---|---|---|---|---|
| Overview | Next visits, queue status, health snapshot, AI assistant button | Today's schedule, live queue counts, consultation timer | Front desk snapshot, today's arrivals, queue preview | Organization dashboard | Network overview, 14-day analytics |
| Booking | Search doctors across organizations, nearby care, book / waitlist / claim, reschedule, cancel | — | Book or walk in patients of own organization | — | — |
| Appointments | Upcoming/past | Today's list, start, complete, no-show | Check in, no-show, reschedule, cancel | Own organization board | Network-wide board |
| Clinical records | Visit timeline, consultations, prescriptions + PDF | Consultation workspace, prescriptions, PDF | — | — | — |
| Live queue | Token/position | Start next patient, in-room timer | Watch/check in own organization, walk-ins | Watch own organization | Watch all |
| Availability | — | Weekly hours, slot length, leave requests | — | Own doctors' availability | All doctors |
| Billing | Own invoices, pay online (Razorpay when configured) | Own billing view | Invoices, payments | Invoices, payments, refunds (gateway or manual with reference), reports | All organizations |
| AI | Healthcare chat + appointment assistant + voice, private history | — | — | AI analytics for own organization only | AI analytics across organizations + branch comparison |
| Administration | — | — | — | Own profile, doctors, staff, patients, audit trail, privacy requests for own staff | Approve organizations, people, organizations, network analytics, audit trail, privacy requests |
| Profile | Personal + health profile, password, email change, privacy & data rights (consent, export, correction, erasure), theme | Personal profile, privacy & data rights | Personal profile, privacy & data rights | Personal + organization, privacy & data rights | Personal + password, privacy & data rights, theme |

---

## AI assistants in detail

All AI features live under `/api/ai` in the backend (`backend/src/ai/`) and work **without any external key** thanks to the deterministic rules engine. The same endpoints switch to an OpenAI-compatible LLM for conversational phrasing only when `AI_PROVIDER`, `AI_API_KEY` and `AI_EXTERNAL_OPT_IN=true` are all configured **and** the signed-in user has an active `external_ai` consent for the current privacy notice version; otherwise the deterministic answer is returned. When content is sent, direct identifiers are redacted first. External processing is still **NOT TESTED** against a real provider in this workspace and requires a DPA/legal review before production use.

| Assistant | Where | Backend | Notes |
|---|---|---|---|
| Healthcare chat | Patient floating "Ask AI" widget + `/ai/assistant` | `POST /api/ai/chat` | Safety order: emergency redirect → refusal to diagnose/prescribe → help → medical-term explanation → doctor search → nearby organizations → my appointments → wellness → navigation help → general answer. Real listings and the patient's own appointments only; English + Hindi |
| Appointment assistant | `/ai/appointment` (also opened from chat) | `POST /api/ai/appointment-assistant` | Parses natural-language preferences (specialization, doctor, city, date, time of day, coordinates), shows real doctors / slots / fees, keeps a 10-minute pending action and executes only after explicit confirmation (`Confirm` / `Cancel` or yes/no). Cancel and reschedule use the same preview + confirmation flow. Executes through the existing appointment service, so double-booking guards and permissions still apply |
| Voice | Mic + "Read aloud" controls in the chat composer | `inputMode: "voice"` on the same endpoints | Browser Web Speech API: explicit `voice_input` consent prompt before the microphone opens → speech → editable transcript in the composer → same AI backend → spoken reply. Depending on the browser/OS, the browser vendor may process audio in its own cloud service. Hindi/English locales, stop playback, microphone permission errors with friendly guidance, text fallback, auto fallback to the deterministic backend when no LLM is available |
| Analytics | `/ai/analytics` for `admin` and `org_admin` | `POST /api/ai/analytics` | Question → allowlisted operation (appointments, doctors, patients, revenue, organization overview / branch comparison) → validated date range → organization scope from the authenticated user → fixed MongoDB aggregations with organization filter → deterministic answer with stat cards, chart, table, period chip and metric definitions. No LLM-invented numbers, no arbitrary queries |
| History | Sidebar on both AI pages | `GET/DELETE /api/ai/conversations`, `GET /api/ai/conversations/:id` | Owner-only (404 to anyone else); bounded by `AI_HISTORY_MESSAGES` |

**Analytics metric definitions** (always shown with the answer):

- **Completed** — appointments with status `completed` in the selected period (each appointment's clinic-local date).
- **Cancelled** — appointments with status `cancelled` in the period.
- **Completion rate** — completed ÷ all appointments in the period × 100.
- **Unique visited patients** — distinct patients with at least one completed visit in the period.
- **Booked patients** — distinct patients with any appointment in the period.
- **Registered new patients** — patient accounts created in the period.
- **Received (collected) revenue** — payments with status `success` whose `paidAt` falls in the range.
- **Net revenue** — collected minus `refunded` payments whose `refundedAt` falls in the range.
- **Pending** — invoices `pending` / `partially_paid` / `failed` with `balanceDue > 0`; never counted as received (it is an outstanding balance).
- **Active doctors** — doctor profile active and login account active.

Date ranges: preset (`today`, `yesterday`, `tomorrow`, `this_week`, `last_week`, `this_month`, `last_month`, `last_7_days`, `last_30_days`, `last_6_months`, `last_12_months`, `this_year`, `last_year`, `all_time`), custom `from`/`to`, or Auto (dates mentioned in the question, e.g. "last month", "in December 2026"). Defaults: this month (trends: last 6 months; peak month: last 12 months); maximum 1100 days; interpreted in each organization's IANA `timezone` when set (legacy organizations fall back to `utcOffsetMinutes`; seeded organizations use `Asia/Kolkata`). Every answer shows the exact dates used and whether the default period was applied.

Organization isolation for analytics: `admin` sees all approved active organizations (or one named organization); `org_admin` is always restricted to their own organization — choosing another organization is rejected (403), naming another organization returns an explanation with no data, and "compare organizations" returns own-organization figures with a "Restricted view" badge and explanation. Only the platform admin gets real branch comparisons.

**Credential caveat:** in this workspace no `AI_API_KEY` is configured, so the assistants run on the deterministic rules provider. The live OpenAI-compatible call path (timeout, token limits, number-guarding polish) is covered by tests with a stubbed provider, but has not been exercised against a real LLM endpoint.

---

## Project structure

```
SmartClinic-Integrated/
├─ backend/
│  ├─ src/
│  │  ├─ config/        env + Mongo connection
│  │  ├─ models/        Mongoose schemas and indexes (incl. AiConversation, Invoice, Payment, Refund, PrivacyRequest, Consent)
│  │  ├─ validators/    Zod request schemas
│  │  ├─ middleware/    auth, validation, errors, rate limits (API, auth, AI)
│  │  ├─ routes/        URL → role guard → controller
│  │  ├─ controllers/   request handling and ownership checks
│  │  ├─ services/      booking, queue, waitlist, billing, payments, notifications, audit, analytics, reminders, PDFs, Razorpay, email, push
│  │  ├─ ai/            AI module: config, validators, routes, controllers, services, tools
│  │  ├─ sockets/       Socket.IO authentication and rooms
│  │  ├─ seed/          fictional demo data (relative to the run date)
│  │  └─ app.js         Express app (also serves frontend/dist when built)
│  ├─ tests/            node:test + supertest integration tests (mongodb-memory-server), incl. aiChat / aiAppointment / aiAnalytics / refunds / hardening
│  ├─ docs/API.md       endpoint reference
│  └─ .env.example      all environment variables
└─ frontend/
   ├─ src/
   │  ├─ pages/         Login, Dashboard, Book, Nearby, FindDoctors, DoctorProfile, Appointments,
   │  │                 Records, Queue, Availability, FrontDesk, Billing, InvoiceDetail,
   │  │                 AiAssistant, AiAnalytics, Org*, Admin*, AdminPrivacy, ForgotPassword,
   │  │                 ResetPassword, VerifyEmail, VerifyEmailChange, PrivacyNotice, PrivacyRights, Profile …
   │  ├─ components/    AppShell (incl. floating AI widget), AiChat, ui primitives, charts, SlotPicker,
   │  │                 AppointmentBits, ConsultationWorkspace, RazorpayPayButton, BillingBits
   │  ├─ context/       AppProviders (cookie auth, theme, toasts, realtime)
   │  ├─ hooks/         useResource, useNow, useVoice (speech recognition / synthesis)
   │  ├─ lib/           formatting, status helpers
   │  ├─ api.js         fetch wrapper (cookie credentials, same-origin by default)
   │  ├─ App.jsx        lazy-loaded routes and role guards
   │  ├─ style.css      design system
   │  └─ features.css   feature + AI styles
   └─ vite.config.js
```

---

## Frontend notes

- **Routes**: public `/login`, `/register-organization`, `/forgot-password`, `/reset-password`, `/verify-email`, `/verify-email-change`, `/privacy`; signed-in `/app`, `/book`, `/nearby`, `/doctors`, `/doctors/:id`, `/appointments`, `/records`, `/queue`, `/availability`, `/front-desk`, `/billing`, `/billing/:id`, `/ai/assistant`, `/ai/appointment`, `/ai/analytics`, `/org`, `/org/profile`, `/org/doctors`, `/org/staff`, `/org/patients`, `/org/audit`, `/admin/organizations`, `/admin/privacy-requests`, `/users`, `/clinics`, `/audit`, `/profile`, `/privacy-rights`. Unauthorized routes redirect to `/login` or `/app`; every API call is still enforced server-side. Pages are lazy-loaded per route.
- **Session**: browser sign-in sets an HttpOnly, SameSite=Lax session cookie (Secure outside development/test); no token is kept in Web Storage. Every mutating cookie-authenticated request sends an `Origin` header that the backend checks against `CORS_ORIGINS`/`APP_URL`. Any `401` raises a global event that signs the user out cleanly. Non-browser API clients can opt into a JSON token with `X-Auth-Mode: bearer`.
- **Real-time**: a single Socket.IO connection authenticates with the session cookie (or bearer token for API clients) and triggers a refresh tick on `appointment:updated`, `queue:updated`, `queue:position`, `waitlist:slot` and `notification:new`; notifications also appear as in-app toasts.
- **Org approval gate**: `/org/*` management routes render only after `/org/profile` confirms `approvalStatus: 'approved'`; loading shows the splash and a failed request shows a retryable error instead of the protected page.
- **Theme**: light/dark toggle in the top bar and in Profile → Appearance, remembered per device; respects `prefers-reduced-motion`.
- **Command palette**: `Ctrl + K` / `Cmd + K` (or the search pill) jumps between pages and actions.
- **Accessibility**: labelled controls, focus-visible outlines, semantic landmarks, keyboard-dismissable dialogs/drawers, live regions.
- **CSS**: hand-written design system in `src/style.css` and `src/features.css`; no CSS framework.

---

## Testing

```powershell
cd backend
npm test
```

The suite uses `node --test` with an in-memory MongoDB (`mongodb-memory-server`, which downloads a binary on first run; set `MONGOMS_SYSTEM_BINARY` to reuse an installed `mongod`). 111 integration tests cover registration/login/logout, cookie sessions and CSRF origin checks, email verification/password reset/email change, role restrictions and organization approval, same-organization clinical history and prescription isolation, cross-organization discovery and booking, double-booking protection, reschedules, waitlist offers and claiming, walk-ins, queue flow, consultation amendments and prescription uniqueness, PDFs, reminder retries, analytics, billing/payments/refunds (including mocked Razorpay refund orchestration), readiness/health, privacy notice/consent/export/erasure, retention TTLs, logo/website validation, socket authentication, and the AI assistants:

- `tests/aiChat.test.js` — chat safety, real doctor / organization / appointment data, Hindi replies, navigation, conversation privacy, rate limit, audit.
- `tests/aiAppointment.test.js` — doctor/slot selection, explicit confirmation, booking through the appointment service, cancel/reschedule flows, decline/expiry handling, RBAC and auditing.
- `tests/aiAnalytics.test.js` — metric correctness against seeded numbers, date presets and custom ranges, organization scope and `org_admin` restrictions, branch comparison for admin only, LLM number-guard (stubbed provider), conversation history.
- `tests/refunds.test.js` — refund state machine, one-open-order rule, capture-only crediting, pending refund lock, gateway rejection vs unreachable handling, webhook events, tenant-scoped idempotency and signature-before-replay checks (Razorpay mocked).
- `tests/hardening.test.js` — organization approval matrix, logo/website validation, CSP/CORS headers, readiness, privacy workflows and retention indexes.
- `tests/timezone.test.js` — IANA/DST time helpers, clinic timezone with legacy UTC-offset fallback, and clinic-local waitlist expiry.
- `tests/auth.test.js`, `tests/organizations.test.js`, `tests/authorization.test.js`, `tests/prescriptions.test.js` — cookie/CSRF contracts, account lifecycle, org isolation, clinical-record custody, consultation amendments and prescription uniqueness.

The AI tests pin `AI_PROVIDER=rules` and an empty `AI_API_KEY`, so no external network calls are made. Razorpay, SMTP, VAPID and real external AI calls are **NOT TESTED** end to end because no credentials are configured; their code paths are exercised with stubs/mocks only. The frontend has no automated browser test suite yet.

```powershell
cd frontend
npm audit --omit=dev      # 0 vulnerabilities
npx vite build --outDir C:\Temp\smartclinic-dist --emptyOutDir   # lazy routes, no chunk-size warning
```

Check the built bundle before release: it must not contain `ChangeMe123!`, `localhost:4000`, `smartclinic.test` or server secrets. The production build reads no `.env` by default (same-origin API); `frontend/.env.development` is used only by `npm run dev`.

```powershell
cd frontend
npm run build     # production build (also used for single-origin mode)
```

---

## Backend design notes

- **No double booking** — each appointment stores 5-minute lock keys under a unique index for both doctor and patient; atomic without transactions.
- **Status flow** — `booked → checked_in → in_progress → completed`, with `booked/checked_in → cancelled | no_show`.
- **Organizations** — `Clinic` documents are organizations (`hospital`, `clinic`, `diagnostic_center`, `specialty_center`) with `approvalStatus` and an optional IANA `timezone` (legacy `utcOffsetMinutes` fallback). `org_admin` and `receptionist` are tied to `user.clinic`; every query is scoped server-side. Approved/active status is enforced centrally for every organization-bound role and for staff creation/assignment. Pending/rejected organizations are never listed by discovery and cannot run operational endpoints.
- **Waitlist** — when a cancellation frees a slot on a fully booked day, everyone waiting for that doctor and date is notified; the first claim wins. Expiry uses each organization's local date (IANA `timezone`, or legacy offset).
- **Wait estimates** — ranges based on queue position and the last 20 consultations, always labelled as estimates.
- **Privacy** — clinical records are visible to the patient and doctors with an active care relationship (`checked_in`/`in_progress`/`completed`, or a past `booked` appointment) at the doctor's own approved organization. Prescription organisation must match; admin/reception cannot read them. Cross-organization and unauthorized prescription probes are denied and audited. Invoices are visible to the patient concerned and organization staff.
- **Billing** — totals, `amountPaid` and `balanceDue` are computed server-side; gateway orders use the server-computed full balance, one open order per invoice with a TTL, and an idempotency key scoped to `{clinic, invoice, key}`. Only `captured` Razorpay payments credit an invoice (`authorized` stays pending). Refunds create `Refund` records: gateway refunds call Razorpay and complete on `refund.processed` (or fail on `refund.failed`/rejection), manual refunds require an external `reference`; while a refund is pending, new payments/orders are blocked. Webhooks verify the HMAC signature over the raw body before any state change.
- **Privacy workflows** — `GET /api/privacy/notice`, versioned consent capture/withdrawal, data export, correction requests, immediate patient self-erasure (staff erasure requires admin completion), and admin review of privacy requests. Retention TTL indexes are configured from `AI_CONVERSATION_RETENTION_DAYS` (90), `NOTIFICATION_RETENTION_DAYS` (365), `AUDIT_RETENTION_DAYS` (1825) and auth-token expiry; `0` disables a TTL and requires an external archival process.
- **Audit** — sensitive actions (including AI queries, bookings, refunds, privacy requests and denied cross-tenant probes) are logged with actor, role, action, entity, and field names/metadata only (never clinical content, raw AI question text or secrets).
- **Sessions** — browser sessions are HttpOnly SameSite=Lax cookies; cookie-authenticated mutating requests require a matching `Origin`/`Referer`. Logout, password reset/change and email change bump the user's token version, disconnect sockets and clear the cookie; deactivating a user does the same.
- **Operations** — `GET /api/health` is liveness only; `GET /api/health/ready` returns 503 `NOT_READY` until MongoDB is reachable, startup completes and during graceful shutdown. SIGTERM/SIGINT stop jobs, fail readiness, drain in-flight HTTP requests up to `SHUTDOWN_TIMEOUT_MS`, then close MongoDB. `INSTANCE_COUNT` must be `1`; setting it above 1 fails startup because rate limits and Socket.IO rooms are in-process.

### Known limits and credential caveats

- **External credentials not available in this workspace** — no live AI provider key, Razorpay keys, SMTP credentials or VAPID keys were configured. Those code paths are implemented and covered by tests with mocks/stubs, but have not been exercised against the real external services. Without them the app still fully works: rules-based AI, browser voice, manual/cash payments and in-app notifications, and manual refunds with a reference. SMTP is also required to deliver email verification and password-reset links.
- **AI provider** — live LLM phrasing/polish has not been tested against a real OpenAI-compatible endpoint; the deterministic rules engine is the default and always-available path. External processing requires `AI_EXTERNAL_OPT_IN=true`, a key and the user's current `external_ai` consent.
- **Voice** — speech recognition and synthesis depend on the browser's Web Speech API and the user's microphone/voice permissions; many browsers process speech via the vendor's cloud service, which the app cannot control. Real microphone transcription cannot be verified in a headless browser. Text input is the fallback.
- **Time** — new organizations use the IANA timezone `Asia/Kolkata` by default; legacy organizations without an IANA zone fall back to their fixed `utcOffsetMinutes` (no DST for those legacy records).
- Changing weekly hours does not move existing appointments.
- Reminder jobs run inside the API process; retryable delivery failures are retried with exponential backoff up to `REMINDER_MAX_ATTEMPTS` (5), stale claims are released, backfill is paged (`REMINDER_BACKFILL_BATCH`) and missed starts are marked `expired`. Durable queuing across separate worker processes is not implemented.
- Socket rooms and rate-limit counters are in memory, so run a single API instance (enforced via `INSTANCE_COUNT=1`); multi-instance needs a shared limiter store and Socket.IO adapter.
- **Legal/compliance:** the privacy workflows are engineering controls, not a compliance certification. The privacy notice, grievance/DPO contacts, retention schedule and DPAs require review and sign-off by qualified Indian counsel before handling real patient data. Field-level encryption and a formal breach-notification runbook are not implemented. The venue is a demo, not a medical device.

See [`backend/README.md`](backend/README.md), [`backend/docs/API.md`](backend/docs/API.md) and [`frontend/README.md`](frontend/README.md) for details.

---

## Troubleshooting

- **Cannot connect / Network error** — confirm MongoDB and the backend are running; open http://localhost:4000/api/health.
- **CORS error** — `CORS_ORIGINS` must exactly match the frontend origin (scheme, host, port); restart the backend after editing `.env`.
- **Signed out unexpectedly** — tokens are invalidated by logout, password change or account deactivation; sign in again.
- **Empty demo pages** — run `cd backend && npm run seed` (this clears the database).
- **Port already in use** — Vite is pinned to `5173` (strict port); the backend uses `PORT` from `.env` (default `4000`).
- **Database connection error** — verify `MONGO_URI` and that MongoDB is reachable.
- **AI says "rules engine" instead of using an LLM** — set `AI_PROVIDER=openai` (or `openai-compatible`), `AI_API_KEY`, `AI_EXTERNAL_OPT_IN=true` and optionally `AI_BASE_URL`/`AI_MODEL` in `backend/.env`, then restart the backend and accept `external_ai` consent in Privacy & data rights. Without all three settings, or without consent, the deterministic engine is used by design.
- **Voice button disabled or "not supported"** — the browser lacks the Web Speech API or microphone permission was denied; use HTTPS/`localhost` or type instead.
- **"Too many requests" on AI pages** — raise `AI_RATE_LIMIT_MAX` (default 240 per 15 minutes) in `backend/.env` and restart, or wait for the window to reset.
- **Online payment not offered** — Razorpay keys are not configured; cash/manual payments still work.
