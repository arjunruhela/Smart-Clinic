# SmartClinic Frontend

React 18 + Vite single-page app for the SmartClinic multi-organization clinic platform and patient portal. It talks to the Express API in `../backend` over `/api` and Socket.IO.

## Run

1. Start the backend on port 4000 (see `../backend/README.md`; run `npm run seed` there for demo data).
2. In this folder:

```powershell
npm install
npm run dev                    # http://localhost:5173
```

`npm run dev` loads `.env.development` automatically (`VITE_API_URL=http://localhost:4000` plus the demo-shortcut password) — no `.env` file is needed. To point development at another backend, copy `.env.example` to `.env.development` or `.env` and override `VITE_API_URL` there.

Scripts:

| Script | What it does |
|---|---|
| `npm run dev` | Vite dev server on port 5173 (strict port) |
| `npm run build` | Production build into `dist/` (lazy-loaded route chunks, `react`/`realtime` vendor chunks) |
| `npm run preview` | Serves `dist/` on port 4173 for a local preview |

`VITE_API_URL` is optional. When unset, the app uses same-origin relative URLs (`/api`, `/socket.io`), which is the expected production single-origin setup where the backend serves `dist/`. When set it must be an `http://` or `https://` origin (enforced at config load). After changing it (or the backend origin), restart Vite and update `CORS_ORIGINS` in `backend/.env` (that list also feeds the backend CSP `connect-src`). The production build does not read `.env.development`. No AI provider keys or server secrets exist in the frontend.

## Demo accounts

After seeding the backend, development builds show one-click role shortcuts on the login screen; production builds omit them and contain no demo password or demo emails. You can also sign in manually. In development the password comes from `VITE_DEMO_PASSWORD` in `.env.development` (the same value as `SEED_PASSWORD`), and emails are `@smartclinic.test`: 

| Role | Emails |
|---|---|
| Patient | `asha`, `rahul`, `meera`, `vikram`, `priya`, `karan`, `sneha`, `imran` |
| Doctor | `kabir`, `nisha`, `arjun`, `sana` (Sunrise); `ananya`, `dev`, `farhan` (Lakeside); `ritu`, `sameer` (City Care) |
| Receptionist | `reception` (Sunrise), `pooja` (Lakeside), `manish` (City Care) |
| Organization admin | `ayesha` (Sunrise, approved), `rohit` (Lakeside), `neha` (City Care), `kunal` (NewLife, pending), `suresh` (QuickCure, rejected) |
| Platform admin | `admin` |

New patients can self-register from the "Create account" tab, and organizations can apply from `/register-organization`.

## Routes

| Path | Access | Page |
|---|---|---|
| `/login` | public | Sign in / create account, privacy consent checkbox, forgot-password link, dev-only demo shortcuts, theme toggle |
| `/register-organization` | public | Register a hospital / clinic for platform approval |
| `/forgot-password`, `/reset-password` | public | Request a reset link and set a new password |
| `/verify-email`, `/verify-email-change` | public | Consume single-use verification links from account emails |
| `/privacy` | public | Versioned privacy notice, purposes, retention, rights, grievance/DPO contacts |
| `/app` | any signed-in user | Role dashboard (patient, doctor, receptionist, org_admin, admin) |
| `/book` | patient | Doctor → date → slot booking, waitlist offers and joining |
| `/nearby` | patient | Nearby approved hospitals / clinics with distance and open slots (uses browser location or a chosen city) |
| `/doctors`, `/doctors/:id` | patient | Search doctors across all approved organizations by specialization, city, fee; doctor profile with real open slots and booking |
| `/appointments` | any signed-in user | Upcoming/past board with role-aware actions, reschedule and cancel dialogs |
| `/records` | patient | Visit timeline, consultation details, prescriptions (with PDF download) |
| `/queue` | doctor, receptionist, admin | Live queue, waiting room, in-room timer; doctors open the consultation workspace |
| `/availability` | doctor | Weekly hours editor, slot length, leave requests with conflict options |
| `/front-desk` | receptionist | Patient search/registration, booking for patients, walk-ins |
| `/billing`, `/billing/:id` | patient, doctor, receptionist, org_admin, admin | Invoices, payments (cash / UPI / card / Razorpay when configured), refunds (org_admin/admin: gateway refund or manual refund with a reference), PDF, billing reports; patients see their own invoices and can pay online when Razorpay is configured |
| `/ai/assistant` | patient | AI Healthcare Assistant (chat with voice, cards, suggested prompts, private history) |
| `/ai/appointment` | patient | AI Appointment Assistant (natural-language booking / cancel / reschedule with explicit confirmation) |
| `/ai/analytics` | admin, org_admin | "Ask AI About Your Hospital" — natural-language analytics with stat cards, charts, tables, definitions and date ranges |
| `/org` | org_admin | Organization dashboard |
| `/org/profile` | org_admin | Organization profile |
| `/org/doctors` | org_admin (approved) | Own doctors and availability |
| `/org/staff` | org_admin (approved) | Own receptionists and org admins |
| `/org/patients` | org_admin (approved) | Own patients |
| `/org/audit` | org_admin (approved) | Own organization audit trail |
| `/admin/organizations` | admin | Approve / reject organization registrations |
| `/admin/privacy-requests` | admin | Review correction, erasure, export and consent-withdrawal requests; completing an erasure request runs the erasure |
| `/users` | admin | People directory, create staff/doctors, edit, activate/deactivate, organization assignment |
| `/clinics` | admin | Organization cards, create/edit, accepting-bookings switch |
| `/audit` | admin | Filterable audit trail with live updates |
| `/profile` | any signed-in user | Personal details (plus health profile for patients), password change, email change with re-verification, appearance, links to privacy rights |
| `/privacy-rights` | any signed-in user | Consent accept/withdraw, export download, correction/export/consent-withdrawal requests, patient self-erasure |

Unknown paths and unauthorized role guards redirect to `/app` (or `/login` when signed out). All authorization is still enforced by the backend.

## Features

- **Auth** — browser sign-in sets an HttpOnly `SameSite=Lax` session cookie (never stored in `localStorage`/`sessionStorage`); all fetches send `credentials: 'include'` and mutating requests carry the browser `Origin` for backend CSRF checks. The session is validated with `/auth/me` on boot; any `401` emits a global event that signs the user out. Account recovery (`/forgot-password`, `/reset-password`), email verification and email-change verification pages are included.
- **Privacy** — public `/privacy` notice and signed-in `/privacy-rights` page: consent accept/withdraw, data export download, correction/consent-withdrawal/erasure requests, grievance contact. Voice input asks for explicit `voice_input` consent before opening the microphone; external AI is only used when the user holds current `external_ai` consent and the deployment enables it. Patients must accept the privacy notice at registration (and on organization registration).
- **Code splitting** — `App.jsx` keeps only Login/RegisterOrganization eager; every signed-in page is loaded with `React.lazy` and a Suspense fallback, so Leaflet/map, charts and AI pages load on demand.
- **Real-time** — one Socket.IO client in `AppProviders` (cookie-authenticated, reconnects on login, disconnects on logout). Server events trigger resource refreshes plus in-app toasts for new notifications and queue/waitlist offers. The shell shows a live connection indicator.
- **Org approval gate** — `/org/doctors`, `/org/staff`, `/org/patients`, `/org/audit` render only after `/org/profile` confirms `approved`; while loading they show the splash, on fetch error they show a retryable error, and non-approved organizations are redirected to `/org`.
- **Data fetching** — `useResource(path, { tick })` handles loading, errors, reloads and refresh on realtime ticks; lists use pagination.
- **Design system** — hand-written CSS in `src/style.css` plus feature styles in `src/features.css`: tokens for light/dark themes, typography, cards, buttons, badges, forms, tables, modals, drawers, toasts, popovers, command palette, skeletons, charts and page-specific layouts. Includes responsive breakpoints down to small phones and `prefers-reduced-motion` handling.
- **Command palette** — `Ctrl + K` / `Cmd + K` or the top-bar search pill; jump to any page or toggle the theme.
- **Notifications** — bell popover with unread count, per-item and mark-all-read actions, live toasts.
- **Charts** — custom lightweight SVG components (`charts.jsx`) with no chart dependency.
- **Consultation workspace** — right-side drawer with patient snapshot (allergies, emergency contact, past history), autosave-style clinical notes (`Save notes`/`Update notes`), prescription builder (medicine rows with frequency hints, advice, issue/revoke) and "Complete visit" gated on saved notes.
- **Appointment actions** — reschedule opens a slot picker in a modal; cancellation collects an optional reason; check-in, start, join, no-show and queue tokens appear contextually by role and status.
- **Accessibility** — semantic landmarks, labelled controls, `aria-current`, focus-visible rings, Escape/backdrop dismissal for modals and drawers, live regions for toasts.

### AI features

- **Floating "Ask AI" widget (patients)** — available on patient pages from the bottom-right button; opens a compact chat panel with "Book" (→ `/ai/appointment`), "Full page" (→ `/ai/assistant?c=<conversationId>`) and close. Hidden on `/ai/*` pages.
- **AI Healthcare Assistant (`/ai/assistant`)** — hero, Health / Appointment segmented switch, welcome prompts, chat thread with rich cards (doctor, organization, appointment, term), suggested follow-ups, navigation actions, Listen (text-to-speech), private history sidebar (open / New / delete).
- **AI Appointment Assistant (`/ai/appointment`)** — conversational booking with real doctors, slots and fees. Shows action buttons (doctor choices, slot chips, appointment choices, Confirm / Cancel) and a "Waiting for your confirmation" bar with the exact summary and hold expiry before anything changes.
- **AI Analytics (`/ai/analytics`)** — "Ask AI About Your Hospital": question box, date range selector (Auto, presets, custom from/to), suggested questions, answers with metric cards (deltas vs previous period where relevant), multi-series SVG or bar charts, tables, period chip, definitions and notes; restricted-view and default-period badges; private history of past analyses. For `org_admin` the page states "Your organization only" and cross-organization questions return an explanation instead of other organizations' data.
- **Voice (`hooks/useVoice.js`)** — browser Web Speech API. Microphone dictation in English (`en-IN`) and Hindi (`hi-IN`) opens only after the user allows the consent prompt (which records `voice_input` consent for the current notice version) and explains that the browser may process audio in its vendor's cloud service. The recognised transcript fills the composer for review before sending; nothing is auto-sent to SmartClinic. "Read aloud" speaks the assistant's reply (chunked, stops when toggled off or when leaving); unsupported browsers get a clear message and keep text input. `GET /api/ai/config` reports voice availability. Real microphone/browser behavior is not covered by automated tests.
- **States** — loading/typing indicators, friendly error banners, retry, and disabled states; the provider badge only advertises an external model when the deployment has one enabled and the user has consented, and the composer note states whether replies come from the built-in rules engine or consented external processing (no keys are ever sent to the browser).

## Project structure

```
src/
├─ main.jsx                 AppProviders > BrowserRouter > App
├─ App.jsx                  lazy routes, RequireAuth, RequireRole, fail-closed RequireApprovedOrg, boot splash
├─ api.js                   cookie fetch wrapper, ApiError, URL config, download helper, 401 event
├─ style.css                design system
├─ features.css             feature styles (multi-org pages, billing, AI assistants)
├─ context/
│  └─ AppProviders.jsx      AuthProvider, ThemeProvider, ToastProvider, RealtimeProvider
├─ hooks/
│  ├─ useResource.js        data loading hook + useNow clock
│  └─ useVoice.js           speech recognition / speech synthesis hooks and helpers
├─ lib/
│  └─ format.js             date/time, currency, percentage, status & tone maps
├─ components/
│  ├─ AppShell.jsx          sidebar, topbar, command palette, notifications, user menu, floating AI widget
│  ├─ ui.jsx                Button, Badge, Avatar, Field, Input, Textarea, Select, Segmented, Modal, Drawer, ConfirmDialog, Toasts, Skeletons, StatCard...
│  ├─ charts.jsx            trend chart, donut, bars, BarChart, Legend
│  ├─ AiChat.jsx            AI chat / appointment panel, cards, actions, voice bar, history list
│  ├─ SlotPicker.jsx        date chips + morning/afternoon/evening slot grid
│  ├─ AppointmentBits.jsx   StatusBadge, AppointmentCard, CancelModal, RescheduleModal, DoctorSelect, QueueToken
│  └─ ConsultationWorkspace.jsx
└─ pages/
   ├─ Login.jsx             sign in / register, privacy consent, dev-only demo shortcuts
   ├─ RegisterOrganization.jsx
   ├─ AuthShell.jsx, ForgotPassword.jsx, ResetPassword.jsx, VerifyEmail.jsx, VerifyEmailChange.jsx
   ├─ PrivacyNotice.jsx     public /privacy
   ├─ PrivacyRights.jsx     consent, export, requests, erasure
   ├─ AdminPrivacy.jsx      /admin/privacy-requests
   ├─ Dashboard.jsx         PatientOverview, DoctorOverview, ReceptionOverview, AdminOverview
   ├─ Book.jsx              booking flow + waitlist
   ├─ Nearby.jsx            nearby hospitals / clinics
   ├─ FindDoctors.jsx       cross-organization doctor search
   ├─ DoctorProfile.jsx     doctor profile + booking
   ├─ Appointments.jsx      appointment board
   ├─ Records.jsx           health records + prescription PDFs
   ├─ Queue.jsx             live queue
   ├─ Availability.jsx      weekly hours + leaves
   ├─ FrontDesk.jsx         patient lookup, booking, walk-ins
   ├─ Billing.jsx, InvoiceDetail.jsx
   ├─ AiAssistant.jsx       /ai/assistant + /ai/appointment
   ├─ AiAnalytics.jsx       /ai/analytics
   ├─ OrgDashboard.jsx, OrgProfile.jsx, OrgDoctors.jsx, OrgStaff.jsx, OrgPatients.jsx
   ├─ AdminOrganizations.jsx, AdminPeople.jsx, AdminClinics.jsx, AdminAudit.jsx
   └─ Profile.jsx           profile, health details, password, email change, appearance, privacy links
```

## Connecting to a different backend

For a split deployment, set `VITE_API_URL` in `.env` (for example `https://api.example.com`; must be an `http(s)://` URL) and make sure the backend's `CORS_ORIGINS` includes the exact origin you open the frontend from (it is also used for the CSP `connect-src` and cookie `Origin` checks). Set `APP_URL` in `backend/.env` to the frontend origin so email links point there. Socket.IO uses the same `VITE_API_URL`. For same-origin single-origin mode leave `VITE_API_URL` unset.

## Build

```powershell
npm run build
```

Output goes to `dist/`. To run the whole app from the backend origin, start the backend after building; it serves `dist/` and falls back to `index.html` for client routes. The production build uses no `.env` by default; `frontend/.env.development` is ignored by `vite build`. Before release, verify the built assets contain no demo password, `localhost`, demo test emails or server secrets, and run `npm audit --omit=dev` (currently 0 vulnerabilities with `react-router-dom` 7.18.8).

React Router is on 7.18.8 (`react-router-dom`); the app uses only declarative client APIs (`Routes`, `Route`, `Outlet`, `Navigate`, `Link`, `useLocation`, `useNavigate`, `useSearchParams`). There is no automated frontend test suite yet; route smoke tests in a browser and a production-CSP check are still required before deployment.

## Browser notes

- Speech recognition and synthesis use the browser's Web Speech API; available voices/recognition quality depend on the browser and OS, and microphone access requires HTTPS or `localhost`.
- Geolocation for `/nearby` requires permission; the page also lets you pick a city manually when location is denied.
