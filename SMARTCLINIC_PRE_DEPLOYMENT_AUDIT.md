# SmartClinic Integrated — Pre-Deployment Audit

**Audit date:** 27 December 2026  
**Remediation and re-verification date:** 28 December 2026  
**Audit type:** Pre-deployment security, privacy, correctness, reliability, performance and release-readiness audit, followed by authorized remediation of all findings and re-verification  
**Project root:** `C:\Users\Lenovo\Documents\Default Project\SmartClinic-Integrated`  
**Decision:** **REMEDIATED FOR CONTROLLED STAGING ONLY — NOT READY FOR PRODUCTION WITH REAL PATIENT DATA** — all 30 findings were addressed in code, tests or documentation and re-verified where stated below, but real external integrations (Razorpay, external AI, SMTP, Web Push), real-browser/voice behavior, frontend automation, load/penetration/backup evidence and qualified Indian legal/privacy sign-off are still outstanding. See Section H.

> **Scope and integrity note (original audit):** No application source, configuration, dependency, database or build artifact was intentionally modified during the original read-only audit of 27 December 2026. The only file added inside the project at that time was this report. Temporary test inputs were written under `C:\Users\Lenovo\AppData\Local\Temp\opencode`, and the frontend production build was sent to a temporary directory outside the project. No destructive database operation, deployment, secret rotation or dependency upgrade was performed during the audit. This document is an engineering audit, not a legal opinion, penetration test or compliance certification.
>
> **Remediation note (28 December 2026):** After the audit the user authorized fixing all 30 issues. Pre-change backups were stored outside the project (`C:\Users\Lenovo\AppData\Local\Temp\opencode\smartclinic-backup-*`); the workspace is not a git repository. Source, tests, configuration examples and documentation were updated, the stale Lighthouse report and `frontend/dist` were removed, and `react-router-dom` was migrated to 7.18.8. Verification outputs are under `C:\Users\Lenovo\AppData\Local\Temp\opencode` (`backend-final-tap.txt`, `smartclinic-audit-dist`, `frontend-build.txt`). No real credentials were configured, no real money movement or external provider calls were made, no real patient data was used, and no deployment was performed. Each issue entry below now records **Whether fixed** and **How fix was tested**; the original finding text is retained for traceability.

---

## A. Executive Summary

### A.1 Overall result

**Original audit (27 December 2026):** SmartClinic Integrated built and its backend automated test suite passed, and several security controls were implemented well (bcrypt password hashing, a server-side authorization layer, Zod request validation, Helmet headers, rate limiting, no `dangerouslySetInnerHTML`, server-side AI pending-action state, and receipt of raw webhook bodies for signature verification). However, the application had **one critical cross-tenant patient-data exposure**, **multiple high-severity payment/refund integrity defects**, a **high-severity production dependency advisory**, and production deployment defects that made the current build unsuitable for real patient or payment data. The most serious finding was confirmed live: a demo doctor account with 49 appointments across eight patients could retrieve a patient's complete history spanning three separate organizations, including visits, consultations and prescriptions, while the test suite passed. The payment workflow had a second cluster of defects: refunds were recorded only in MongoDB and never sent to Razorpay, refunded or already-paid invoices could be paid again, multiple open gateway orders could be created for the same balance, and `authorized` payments were treated as settled. External integrations (Razorpay, external AI, SMTP, Web Push) were not exercised because no credentials are configured.

**Remediation (28 December 2026):** All 30 findings were addressed in source, tests and documentation. Highlights, each with code references and test evidence in the issue entries and Section D:

- **SC-001:** History and prescription access is now scoped to the requesting doctor's own approved organization and an active care relationship; unauthorized prescriptions return 404; denied probes are audited. Negative tests cover future-only bookings, cross-organization reads, same-organization non-treating doctors and prescription IDs.
- **SC-002 to SC-005, SC-022:** A `Refund` workflow (gateway + manual with reference), refund webhooks, server-computed full-balance orders, one open order per invoice with TTL, `{clinic, invoice, key}` idempotency, capture-before-credit (`authorized` never settles), over-total/refunded-invoice capture rejection, and signature revalidation before verify replay. Tested against a mocked Razorpay gateway; **live Razorpay sandbox testing remains NOT TESTED**.
- **SC-006:** `react-router-dom` migrated to 7.18.8; `npm audit --omit=dev` now exits 0 in both projects; build succeeds.
- **SC-007, SC-008, SC-014, SC-016, SC-021:** Organization approval enforced for every organization-bound role and staff creation/assignment; PDF logos decoded only from bounded inline PNG/JPEG data with magic-byte checks (no server-side URL fetch); explicit Helmet CSP permitting OSM tiles/Google Fonts/https logos while keeping `script-src 'self'`; https-only validated website links; doctor availability follows the approval/visibility policy.
- **SC-009, SC-010, SC-015, SC-026:** External AI is opt-in (`AI_EXTERNAL_OPT_IN`) and additionally requires per-user `external_ai` consent; identifiers are redacted before outbound calls; configurable TTL indexes added; privacy notice, versioned consents/withdrawals, export, correction/erasure requests, admin completion workflow, self-erasure and privacy UI added; voice UI now discloses browser/vendor cloud processing and requires `voice_input` consent before microphone use.
- **SC-011, SC-012, SC-013, SC-019, SC-030:** Reminder retries with backoff/claim leasing and paged backfill; timezone-aware waitlist expiry and IANA clinic timezones (DST-aware helpers) with legacy offset fallback; graceful shutdown draining with liveness/readiness split and enforced single-instance operation.
- **SC-017, SC-018, SC-023, SC-024, SC-025, SC-027, SC-028, SC-029:** HttpOnly cookie sessions with Origin-checked mutations (no Web Storage tokens); email verification, password reset and email-change flows plus frontend pages; production build has no demo password/localhost/test-domain strings; fail-closed `RequireApprovedOrg`; lazy-loaded routes eliminated the 500 kB warning (entry 129.84 kB); stray Lighthouse report and stale `frontend/dist` removed; batched doctor availability; documentation reconciled.

**What is still missing before production with real patient data:** live sandbox verification of Razorpay, an external AI provider under a DPA, SMTP and Web Push; real-browser testing of production CSP, cookie/CSRF flows, routes and speech recognition; an automated frontend test suite; load/penetration/concurrency testing, backup/restore and monitoring evidence; and qualified Indian legal/privacy review of notices, consents, retention and vendor contracts. No real credentials, patient data or money movement were used, and no deployment was performed.

### A.2 Issue count by severity and remediation status

| Severity | Count | Issue IDs | Remediation status (28 Dec 2026) |
|---|---:|---|---|
| CRITICAL | 1 | SC-001 | Fixed — negative authorization tests pass |
| HIGH | 5 | SC-002, SC-003, SC-004, SC-005, SC-006 | Fixed in code/tests/build — mocked gateway only; live Razorpay and browser route smoke not tested |
| MEDIUM | 9 | SC-007 through SC-015 | Fixed in code/tests/docs — legal sign-off, real provider/SMTP and real-browser checks outstanding (SC-009, SC-014, SC-015) |
| LOW | 13 | SC-016 through SC-028 | Fixed in code/tests/build/docs — frontend automation, real browser/microphone and benchmarks outstanding (SC-017, SC-018, SC-024, SC-025, SC-026, SC-028) |
| INFORMATIONAL | 2 | SC-029, SC-030 | Fixed — docs reconciled; timezone helpers tested including DST |
| **Total** | **30** | | **30 addressed; residual verification gaps listed per issue and in D.4** |

### A.3 Validated positives (re-verified after remediation)

- Backend test suite: **111 tests, 111 pass, 0 fail, 0 skipped, 0 cancelled, 0 todo** (`node --test --test-force-exit --test-reporter=tap`, exit code 0; final TAP output in `C:\Users\Lenovo\AppData\Local\Temp\opencode\backend-final-tap.txt`).
- Frontend production build (temporary output directory outside the project): **passed** in 3.14 s, 66 output files, **no chunk-size warning**; entry `index-BnmHBDb7.js` 129.84 kB (gzip 38.78 kB), `react-*.js` 181.32 kB (gzip 59.83 kB).
- Backend production dependency audit: **0 vulnerabilities** (`npm audit --omit=dev`, and full `npm audit`).
- Frontend production dependency audit: **0 vulnerabilities** (`npm audit --omit=dev` and full `npm audit`) after the React Router 7.18.8 upgrade.
- Built production bundle scan: 0 hits for `ChangeMe123!`, `localhost:4000`, `smartclinic.test`, `VITE_DEMO_PASSWORD`, `JWT_SECRET`, `mongodb://`, `razorpay_secret` and `api.openai.com`.
- Frontend source contains no `dangerouslySetInnerHTML`, `.innerHTML`, `eval(`, `new Function`, `document.write`, `window.open`, `location.href =` assignment or empty `catch` blocks among the patterns searched; no frontend `console.*` calls were found.
- Browser sessions use HttpOnly `SameSite=Lax` cookies (no Web Storage token), with Origin/Referer CSRF checks on unsafe cookie-authenticated methods.
- The deterministic `AI_PROVIDER=rules` default remains; external provider keys stay server-side and are not in the frontend bundle; external AI requires opt-in plus per-user consent.
- Backend `seed.js` refuses to run when `NODE_ENV=production`, requires a `SEED_PASSWORD` of at least eight characters, and contains fictional demo data only.
- `.gitignore` excludes `node_modules`, `.env`, `dist` and `coverage`; the stale Lighthouse report and `frontend/dist` were removed.
- Open API headers include an explicit Helmet `Content-Security-Policy`, `X-Content-Type-Options: nosniff`, and `Cache-Control: no-store` on `/api` responses.

### A.4 Remaining blockers and themes after remediation

1. **Credential-dependent external integrations (NOT TESTED live):** Razorpay order/capture/refund/webhooks, external AI provider under a DPA, SMTP delivery of verification/reset/change emails, Web Push delivery.
2. **Frontend/browser evidence:** no automated frontend test suite; production CSP rendering of the map/logos, cookie/CSRF flows, lazy routes, `RequireApprovedOrg` error/retry, and browser speech recognition were verified only by build, static review and API tests.
3. **Operational evidence:** no load/stress/soak benchmark (SC-028 batching unmeasured), no real SIGTERM drain test under load, no multi-instance support (single instance is enforced and documented), no backup/restore drill, monitoring/alerting, log-redaction review or TLS/reverse-proxy verification.
4. **Legal/privacy readiness for India:** engineering workflows for notice, consent, export, correction, erasure, retention and grievance/DPO contacts now exist, but the notice text, grievance/DPO details, retention schedule, breach-response runbook and vendor DPAs require qualified Indian counsel sign-off (Section E.7). No compliance certification is claimed.

---

## B. Critical and High-Risk Issues

### SC-001 — Cross-organization patient history and prescriptions are readable by any doctor with any appointment

- **Issue ID:** SC-001
- **Title:** Cross-organization patient history and prescriptions are exposed to any doctor with any appointment
- **Affected file + exact location:**
  - `backend/src/services/accessService.js:58-69` — `assertCanReadHistory`
  - `backend/src/controllers/patientController.js:57-71` — `GET /patients/:id/history`
  - `backend/src/controllers/consultationController.js:148-187` — prescription read/download/PDF path
  - `backend/src/routes/prescriptionRoutes.js:8-9` — patient/doctor route access
- **Category:** Privacy / broken object-level authorization / tenant isolation
- **Severity:** CRITICAL
- **Description:** A doctor is allowed to read a patient's complete history if that doctor has **any** appointment with the patient whose status is `booked`, `checked_in`, `in_progress` or `completed`. The check is not scoped to the doctor's organization, the appointment's organization, a current episode of care, or the requesting clinic. The history response includes the patient profile (including date of birth, phone and email where populated), all visits across all organizations, all consultations and all prescriptions. The prescription endpoint and PDF generator then permit that doctor to read/download those prescriptions; generated PDFs include patient identity and contact details. A doctor with only a future or otherwise upcoming booking also passes the history check.
- **Why it matters:** This is unauthorized cross-tenant disclosure of sensitive health information. A doctor associated with one clinic can see another clinic's diagnoses, consultation notes and prescriptions for the same patient. It undermines the multi-organization isolation model, doctor-patient confidentiality, and data-protection obligations for health data. It can also expose a patient's visits to unrelated organizations without consent.
- **Steps to reproduce/verify:**
  1. Start the backend against the demo database and log in as the demo doctor `kabir@smartclinic.test` (demo-only account; password not reproduced here).
  2. `GET /api/appointments?limit=50` returned 49 appointments covering 8 distinct patients.
  3. For a returned patient ID, call `GET /api/patients/:id/history`. In the live check, this returned e.g. 19 visits across three organizations for one patient and 11 visits across two organizations for another. The organization IDs resolved through public discovery to Sunrise Multispeciality Clinic, Lakeside Multispeciality Hospital and City Care Clinic.
  4. Code trace: `assertCanReadHistory` checks only for an appointment between doctor and patient; it does not filter by `clinic`. The route loads full history and all prescriptions; the consultation controller's prescription/PDF read path relies on the same access rule.
  5. The live demo check did not download PDFs or mutate data; the prescription/PDF exposure is confirmed by static code review.
- **Recommended correction:** Replace the broad history check with an authorization model scoped to the requesting clinician's organization and an active care relationship. Default doctor history access to patients with an appointment at the doctor's own approved organization; expose cross-organization history only through an explicit patient-consented sharing mechanism or a separately authorized break-glass workflow with audit. Scope prescription reads/PDF downloads to the same rules. Do not treat a future booking alone as consent to full lifetime history unless explicitly justified and approved as policy. Add negative tests for cross-organization doctor access, future-only appointments, pending/rejected organizations, and prescription/PDF IDs. Log and alert on denied cross-tenant attempts.
- **Whether fixed:** Yes — doctor history and prescription/PDF reads now require an active care relationship at the doctor's own approved organization (visit `checked_in`/`in_progress`/`completed`, or a past `booked` appointment); cross-organization, future-only and non-approved access is denied, prescriptions issued by another organization return 404, and denied probes are audited (`access.history_denied`, `access.prescription_denied`).
- **How fix was tested:** `backend/tests/authorization.test.js` — "patient history needs a treating relationship, not just a future booking" (403 before care starts, 200 after completion, same-org non-treating doctor 403, patient self 200) and "cross-organization doctors cannot read another organization patient records or prescriptions" (403 history, 404 prescription for same-org and other-org doctors, audit entry asserted); `workflow.test.js` "patients can read their own history, consultations and prescriptions" passes (6/6 authorization tests pass).


### SC-002 — Refund endpoint only changes MongoDB and never calls Razorpay or cancels open orders

- **Issue ID:** SC-002
- **Title:** Refund is a database-only status change; gateway refund and order cancellation are not performed
- **Affected file + exact location:**
  - `backend/src/controllers/billingController.js:296-332` — `exports.refund`
  - `backend/src/services/razorpayService.js:61` (definition) and `:106` (export) — `refundPayment`, with no callers found
  - `frontend/src/components/BillingBits.jsx:569-620` — Refund modal
  - `frontend/src/pages/AdminAudit.jsx:52` — audit label `invoice.refunded`
  - `README.md:21` — refund feature claim
- **Category:** Financial integrity / payment correctness
- **Severity:** HIGH
- **Description:** `POST /api/invoices/:id/refund` marks successful payments as `status: 'refunded'`, changes pending payments to `failed` with `"Invoice refunded"`, sets the invoice to `refunded`, zeroes `balanceDue`, writes an audit entry and sends a "Refund recorded" notification. It never calls the Razorpay refund API. The `refundPayment` helper exists in `razorpayService.js` but has no callers. Pending Razorpay orders are not cancelled through the gateway. The frontend modal explicitly tells staff that online refunds to the original payment method must be done separately in the Razorpay dashboard.
- **Why it matters:** The application can show a patient's invoice and payment as refunded when no money has been returned. Staff may rely on the application state and fail to issue the actual refund, creating consumer-protection, accounting, chargeback and reconciliation problems. Conversely, a manual dashboard refund is not reflected back into the application. The endpoint's response and notification can be read as representing a completed refund even though only internal bookkeeping occurred.
- **Steps to reproduce/verify:**
  1. Static verification: open `billingController.js:296-332`; no call to Razorpay or `refundPayment` occurs.
  2. Search the backend for `refundPayment`: only its definition and export exist; there are no call sites.
  3. A paid invoice with a Razorpay payment can be refunded through the UI/API in a test environment, after which Razorpay's payment remains captured because no external call is made.
  4. This audit did not execute a refund against shared demo/financial data because it would mutate records; no Razorpay credentials exist in this environment, so gateway behavior is also unverified live (**NOT TESTED**).
- **Recommended correction:** Decide product behavior explicitly. If online refunds are supported, implement an idempotent refund orchestration: validate invoice/payment ownership and refundable balance, call Razorpay's refund API with gateway payment ID, amount and idempotency key, cancel/void open orders, and only mark the local refund completed after gateway acceptance (with `pending`/processing state until webhook confirmation). Add a refund webhook handler (`refund.processed`/`refund.failed`), reconciliation jobs, immutable refund records and audit logging. If the product is instead "manual refund recording", rename the action and states to make clear no money moved, require an external reference/evidence, and never report "refunded" as a completed financial state without it.
- **Whether fixed:** Yes (mocked gateway only; live Razorpay NOT TESTED) — `POST /api/invoices/:id/refund` now creates one `Refund` record per payment; gateway refunds call `razorpayService.refundPayment` with notes `refundId/invoiceId/paymentId`, stay `pending` (blocking new payments/orders on the invoice) until the `refund.processed` webhook, fail on `refund.failed` or definite gateway rejection, and stay pending on `GATEWAY_UNREACHABLE`; manual refunds require an external `reference`; the webhook handles `refund.processed` and `refund.failed`.
- **How fix was tested:** `backend/tests/refunds.test.js` — "SC-002: gateway refund calls Razorpay once, settles the invoice and blocks resurrection", "pending gateway refund locks the invoice, and refund webhooks settle or release it", "unknown gateway outcomes stay pending for reconciliation; definite errors fail cleanly", "mixed cash + online invoice refunds each payment by its own mode"; `billing.test.js` covers manual refunds. The gateway is mocked; no Razorpay credentials exist here (see D.4).


### SC-003 — A refunded invoice can be resurrected as paid, and overpayments are accepted

- **Issue ID:** SC-003
- **Title:** Payment confirmation can mark payments successful on refunded/paid invoices and can exceed the invoice total
- **Affected file + exact location:**
  - `backend/src/services/billingService.js:215-280` — `confirmRazorpayPayment`
  - `backend/src/services/billingService.js:151-173` — `recalcInvoice`
  - `backend/src/controllers/billingController.js:309-312` — pending payments set to `failed` during refund
- **Category:** Financial integrity / state-machine correctness
- **Severity:** HIGH
- **Description:** `confirmRazorpayPayment` transitions `pending` or `failed` payments to `success` and recalculates the invoice without first rejecting invoices that are `refunded` or already `paid`, and without checking that the new successful total stays within the invoice total. The refund controller changes pending payments to `failed`, which places them in a state that can later be confirmed. `recalcInvoice` leaves a refunded invoice's status as `refunded` while still updating `amountPaid`/`balanceDue`, producing contradictory state.
- **Why it matters:** A late gateway webhook or verify request after a refund can make a previously refunded payment appear successful again, while the invoice remains "refunded" with altered balances. Multiple captured payments can exceed the amount due, creating overcharging and accounting inconsistencies. Staff and patients cannot trust invoice/payment status.
- **Steps to reproduce/verify:**
  1. Static trace: create a pending/failed Razorpay payment for an invoice, refund the invoice (controller sets pending payment to `failed` and invoice to `refunded`), then deliver/verify a captured/authorized payment event for that order.
  2. `confirmRazorpayPayment` accepts `pending`/`failed`, sets `success`, and calls `recalcInvoice`, which does not reject a refunded invoice and does not enforce `sum(successful payments) <= invoice.total`.
  3. Alternative path: confirm one successful payment for the full amount, then create/confirm another distinct order for the same invoice; the second confirmation is not blocked by a paid-status or total check.
  4. Not executed live because it requires gateway credentials and mutating payment records.
- **Recommended correction:** Implement an explicit, atomically enforced payment/invoice state machine with terminal states. Reject confirmation when the invoice is `refunded`, `cancelled` or otherwise closed, and reject any confirmation that would make successful payments exceed the invoice total (using an atomic guarded update/transaction or ledger). Reconcile late/duplicate gateway events (including post-refund captures) into reversal/refund workflows rather than resurrecting payments. Add invariant tests for refund-then-webhook, paid-then-second-capture, concurrent confirmations, currency and amount mismatch.
- **Whether fixed:** Yes — only `captured` (or manual `success`) payments credit an invoice; confirmation on a `refunded`/closed invoice and any capture that would exceed the invoice total are rejected; `recalcInvoice` no longer leaves contradictory refunded/paid state; verify validates the signature before any replay response.
- **How fix was tested:** `refunds.test.js` "SC-003/SC-022: over-total captures and captures against refunded invoices are rejected, and verify revalidates signatures"; `payments.test.js` checkout verification test (credits once, amount/status checks, audits failures). Mocked gateway only. State-machine invariants: `refunds.test.js` (5/5 pass).


### SC-004 — Multiple open Razorpay orders can be created for the same balance and all confirmed

- **Issue ID:** SC-004
- **Title:** No balance reservation or open-order limit allows duplicate payable orders and overcharging
- **Affected file + exact location:**
  - `backend/src/controllers/paymentController.js:93-192` — `exports.createOrder` (order reuse logic at `:121-135`)
  - `backend/src/services/billingService.js:215-280` — `confirmRazorpayPayment`
- **Category:** Financial integrity / concurrency
- **Severity:** HIGH
- **Description:** `createOrder` checks that the invoice has a positive balance, but does not reserve that balance or count existing open pending orders. It reuses an existing pending order only when the same invoice and amount are requested within 15 minutes, and idempotency lookup is global rather than tenant-scoped. Different amounts or different idempotency keys create additional open orders for the same remaining balance. All resulting orders can later be confirmed because confirmation does not enforce that the sum of successful payments stays within the invoice total.
- **Why it matters:** A patient can be presented with or complete multiple payments for one invoice, resulting in duplicate charges. In a browser retry or double-submit scenario, repeated orders can accumulate quickly. The client controls the requested amount within validation limits, so partial/mismatched orders increase reconciliation complexity.
- **Steps to reproduce/verify:**
  1. As an authorized patient/staff user, call `POST /api/payments/order` for an unpaid invoice with one idempotency key and the balance amount.
  2. Call it again with a different idempotency key, or with a different amount, within 15 minutes. A second pending order is created.
  3. Confirm both payments through verify/webhook. No check prevents both becoming `success` or total paid exceeding invoice total.
  4. Static verification only; no live gateway orders were created.
- **Recommended correction:** Make the server compute the payable amount from the invoice's current balance; do not trust a client-supplied amount for less/more than balance. Enforce at most one active order per invoice (or one per invoice/amount window) with expiry, and count/expire open pending payments. Use atomic conditional updates or transactions to reserve/consume the balance, and scope idempotency keys to tenant/user/invoice. Reject or refund any excess capture automatically. Add concurrency tests with simultaneous order creation and confirmation.
- **Whether fixed:** Yes — gateway orders always charge the server-computed full `balanceDue` (a client `amount` that differs returns 400), at most one open order per invoice is allowed with a TTL (`PAYMENT_ORDER_TTL_MINUTES`; expired orders are closed), and idempotency keys are scoped to `{clinic, invoice, key}`.
- **How fix was tested:** `payments.test.js` "payment config exposes only the public key, and orders are created idempotently after access checks" — partial/mismatched/zero/negative amounts 400, a second idempotency key while an order is open 409, same key across two invoices does not collide, expired open order is closed and a fresh order can be created; `refunds.test.js` cross-tenant idempotency assertion.


### SC-005 — Uncaptured `authorized` Razorpay payments are accepted as paid

- **Issue ID:** SC-005
- **Title:** Verify and webhook paths treat `authorized` as a successful payment without capture
- **Affected file + exact location:**
  - `backend/src/controllers/paymentController.js:232` — verify accepts `['captured', 'authorized']`
  - `backend/src/controllers/paymentController.js:265-317`, specifically `:277-289` — webhook handles `payment.authorized` alongside `payment.captured`
- **Category:** Financial integrity
- **Severity:** HIGH
- **Description:** Both the client verification endpoint and the webhook handler accept a Razorpay payment status of `authorized` as if the payment were complete. An authorized payment is only an authorization hold; it must still be captured (or auto-captured), and it may expire or fail before settlement. The code does not call a capture API before marking the local payment successful.
- **Why it matters:** An invoice can be marked paid and services/records released before funds are captured. The authorization may later lapse or be voided, leaving an unpaid invoice that appears paid. Accounting and reconciliation will diverge from the gateway.
- **Steps to reproduce/verify:**
  1. Static verification: `paymentController.js:232` includes `'authorized'` in the accepted statuses for verify, and `:277` handles `payment.authorized` with the same success path as captured.
  2. With Razorpay test credentials, configure manual capture or deliver a `payment.authorized` webhook before capture and observe the invoice marked paid. This was not executed here (**NOT TESTED** — no Razorpay credentials).
- **Recommended correction:** Consider only `captured` as paid, or explicitly call Razorpay's capture API for authorized payments and mark success only after capture is confirmed. Record `authorized` as a pending/authorized intermediate state, and handle `payment.failed`, expiry and authentication failures. Add webhook replay/ordering tests.
- **Whether fixed:** Yes — only `captured` credits an invoice; an `authorized` payment (from verify or webhook) is stored as an `authorized` hold without crediting, verify returns 202 `{ verified: false, pendingCapture: true }`, and `payment.failed` is recorded without credit.
- **How fix was tested:** `payments.test.js` verify test asserts `authorized` returns `{ verified: false, pendingCapture: true }` with payment `status: 'authorized'` and the invoice left unpaid; webhook test asserts `payment.authorized` returns `pendingCapture: true`, payment `status: 'authorized'`, and capture is still required to settle. Mocked gateway only.


### SC-006 — Production frontend dependency has a high-severity React Router advisory

- **Issue ID:** SC-006
- **Title:** `react-router` 6.30.6 has published high and moderate advisories; production dependency audit fails
- **Affected file + exact location:**
  - `frontend/package.json` — `react-router-dom`
  - `frontend/package-lock.json` — resolved `react-router`/`react-router-dom` 6.30.6
- **Category:** Dependency security / supply chain
- **Severity:** HIGH (as reported by `npm audit`; exploitability in this SPA is not confirmed)
- **Description:** `npm audit --omit=dev --json` in `frontend/` exits non-zero with metadata `{critical: 0, high: 1, moderate: 1}`. `react-router` is reported **high** because of a polynomial-time ReDoS in `matchPath`/`matchRoutes` trailing-slash handling (GHSA-x8j4-g9rr-8j87, range `>=6.0.0 <7.18.3`). `react-router-dom` is reported moderate via `react-router`, and the advisory set also includes open redirect via backslash (GHSA-wrjc-x8rr-h8h6), constructor injection in SSR hydration (GHSA-337j-9hxr-rhxg), and open redirect via tab in `redirect()` (GHSA-7m2v-44vx-v55w). The suggested fix is `react-router-dom` 7.18.8, a semver-major upgrade from the installed 6.30.6. This application is a client-side Vite SPA and the SSR-hydration/`redirect()` server APIs may not be used, but the high advisory still fails a production supply-chain gate.
- **Why it matters:** Shipping a dependency with a known high-severity denial-of-service advisory is a release risk and fails common security gates. A future code path using affected APIs could become exploitable. Open-redirect advisories can become phishing vectors if navigation targets become user-influenced.
- **Steps to reproduce/verify:**
  1. Run `cd frontend; npm audit --omit=dev --json` (or `npm audit --omit=dev`).
  2. Observe exit code 1 and the two vulnerability entries above; installed versions from lockfile are 6.30.6.
- **Recommended correction:** Upgrade to a patched React Router release (7.18.8 or later stable per audit) through a planned major-version migration, or apply the vendor's patched 6.x if one becomes available. Do not blind-bump: update imports/APIs, run the production build, add route/navigation smoke tests, then rerun `npm audit --omit=dev` and verify zero high/critical advisories. Also keep the full lockfile in CI and monitor advisories.
- **Whether fixed:** Yes (dependency + build); browser route smoke tests not yet run — `react-router-dom` / `react-router` upgraded from 6.30.6 to 7.18.8; the app uses only declarative client APIs (`Routes`, `Route`, `Outlet`, `Navigate`, `Link`, `useLocation`, `useNavigate`, `useSearchParams`).
- **How fix was tested:** `frontend`: `npm audit --omit=dev` and full `npm audit` exit 0 (0 vulnerabilities); production build (`npx vite build --outDir <temp> --emptyOutDir`) succeeds. No browser automation or frontend test suite exists to smoke-test navigation (D.4).


---

## C. Medium, Low and Informational Issues

### SC-007 — Organization approval is not enforced for receptionists and staff assignment

- **Issue ID:** SC-007
- **Title:** Receptionist accounts can exist and operate for pending/rejected organizations; approval check applies only to `org_admin`
- **Affected file + exact location:**
  - `backend/src/services/accessService.js:35-45` — `requireApprovedOrg` (approval enforced only for role `org_admin` at `:40`)
  - `backend/src/controllers/adminController.js:14-25` and `:40-43` — staff creation/assignment checks clinic active state, not `approvalStatus`
  - `backend/src/controllers/paymentController.js:30-53` — payment access helpers use `assertClinicStaff` without approved-organization enforcement
  - Other receptionist-accessible clinic controllers using staff guards (appointments, queue, billing)
- **Category:** Authorization / organization approval bypass
- **Severity:** MEDIUM
- **Description:** `requireApprovedOrg` returns without an approval check for roles other than `org_admin`. Platform admins can create or assign receptionists to an organization that is merely `isActive: true` even when `approvalStatus` is `pending` or `rejected`. Receptionist-facing payment, billing, appointment and queue endpoints that use staff membership checks do not consistently re-check organization approval. Organization-profile reads are available without approval (possibly intentional for onboarding), while the organization's own management endpoints do enforce approval for `org_admin`.
- **Why it matters:** A pending or rejected clinic can be staffed and may be able to perform operational actions before platform approval, undermining the onboarding review gate. The behavior is inconsistent depending on role and endpoint, which is prone to further authorization gaps.
- **Steps to reproduce/verify:**
  1. As platform `admin`, create a receptionist on an active but pending/rejected organization (code path `adminController.js:14-25`, `:40-43`).
  2. Log in as that receptionist and call staff-accessible clinic/payment endpoints whose guard is `assertClinicStaff`/role membership rather than `requireApprovedOrg`.
  3. Static inspection of `requireApprovedOrg` shows the approval branch is limited to `org_admin`.
- **Recommended correction:** Apply approved-organization enforcement centrally to every organization-bound role and endpoint (org_admin, receptionist, doctor) and to staff creation/assignment. Either disallow staff creation for non-approved organizations or explicitly separate a limited onboarding permission set. Add matrix tests for pending/rejected/approved organizations across all roles.
- **Whether fixed:** Yes — organization approval is enforced centrally for every organization-bound role (`org_admin`, `receptionist`, doctor) and staff guards; staff creation/assignment requires an approved, active organization; pending/rejected organizations receive 403 `ORG_NOT_APPROVED` on operational endpoints.
- **How fix was tested:** `hardening.test.js` "SC-007: organization approval is enforced for every organization-bound role and for staff assignment" (pending and rejected organizations: org-admin profile read allowed, management 403, receptionist/doctor operational endpoints 403, direct staff creation blocked, platform-admin staff creation/assignment to a non-approved organization rejected, pending doctor visibility denied); `aiAnalytics.test.js` "analytics endpoint enforces roles, organization approval and input validation"; `organizations.test.js` (6/6 pass).


### SC-008 — Server-side request forgery risk through organization logo URL in PDF generation

- **Issue ID:** SC-008
- **Title:** `loadLogo` fetches arbitrary HTTP(S) URLs server-side with no private-address or redirect protection
- **Affected file + exact location:**
  - `backend/src/services/pdfService.js:97-123` — `loadLogo`
  - `backend/src/validators/schemas.js:34-35` — `logoUrl` regex permits any `http://` or `https://` host
  - PDF header rendering (`drawOrgHeader`) used by invoice and prescription PDFs
- **Category:** SSRF / input validation / server-side network access
- **Severity:** MEDIUM
- **Description:** An organization administrator controls `logoUrl`. When a PDF containing the organization header is generated, the backend fetches an `http(s)` URL. The fetch has a 1.5-second abort timeout but does not resolve/validate the destination IP, block localhost/private/link-local/cloud-metadata ranges, restrict ports, forbid redirects, or require HTTPS. It reads the entire `arrayBuffer()` before enforcing the 1.5 MB limit. Content type is trusted, with URL-extension fallback. The validation message says "https" while the regex accepts `http`.
- **Why it matters:** A malicious or compromised org_admin could make the server issue requests to internal services (including cloud metadata endpoints or internal admin interfaces), potentially exfiltrating responses through generated PDFs or probing internal networks. It can also be used for resource exhaustion.
- **Steps to reproduce/verify:**
  1. Static review of `loadLogo` and the `logoUrl` validator.
  2. Set an organization's `logoUrl` to an internal or attacker-controlled URL, then trigger invoice/prescription PDF generation. (Not executed here, to avoid internal network probing.)
- **Recommended correction:** Prefer user-uploaded logo assets stored in controlled object storage and served from a safe public hostname; do not server-fetch arbitrary URLs. If URL fetching is required, require HTTPS, resolve DNS and reject private/loopback/link-local/metadata/reserved addresses (including after every redirect), disable redirects, allowlist ports, enforce connect/read timeouts and byte limits while streaming, validate magic bytes and content type, and re-encode images. Add SSRF-focused tests and update the validation message.
- **Whether fixed:** Yes — PDF generation never fetches remote URLs; `decodeInlineLogo` accepts only bounded inline `data:image/(png|jpeg);base64` with PNG/JPEG magic-byte validation. Organizations may store an `https://` logo link (browser display only) or a bounded inline PNG/JPEG data URL; `http://` is rejected and the logo is never fetched server-side.
- **How fix was tested:** `hardening.test.js` "SC-008: PDF logos accept only bounded inline PNG/JPEG data and never fetch remote URLs" — valid PNG/JPEG (including whitespace-wrapped base64) decode, while remote `https://`, `data:image/svg+xml`, mismatched magic bytes, HTML-as-PNG, empty and oversized payloads are rejected; organization schema test rejects `http://` logo URLs while accepting `https://` and bounded inline images; `prescriptions.test.js` PDF test renders with an inline logo.


### SC-009 — External LLM provider can receive chat and analytics content without disclosed consent or data-processing safeguards

- **Issue ID:** SC-009
- **Title:** When an external OpenAI-compatible provider is enabled, user messages and analytics context containing organization data are sent off-system without consent/DPA evidence
- **Affected file + exact location:**
  - `backend/src/ai/services/chatService.js:292` — `generalReply` (LLM path), called from `:366`
  - `backend/src/ai/services/analyticsAssistantService.js:1328-1355` — `polishReply`
  - `backend/src/ai/services/providerService.js` — OpenAI-compatible fetch
  - `backend/src/ai/aiConfig.js` / `backend/src/config/env.js` — `AI_PROVIDER` defaults to `rules`
- **Category:** Privacy / third-party data transfer
- **Severity:** MEDIUM
- **Description:** With the default `AI_PROVIDER=rules`, the deterministic rules engine works locally and no AI traffic leaves the server. If an external provider is configured, `generalReply` sends the current user message plus previous conversation messages to the provider. `polishReply` sends the user's analytics question and the deterministic analytics reply, which can include organization names and figures. Only the polished analytics text is validated with a numeric-token allowlist (20–1,500 characters, numbers constrained to the deterministic result set). No privacy notice, explicit consent, data-processing agreement, data-residency review, redaction/minimization layer or provider opt-in was found in the code.
- **Why it matters:** Health questions, chat history and organization performance data may be disclosed to a third-party subprocessor, potentially outside India, without a lawful basis or transparency. Provider-side retention/training policies are unknown. This is a legal/privacy risk even though the default rules mode avoids it.
- **Steps to reproduce/verify:**
  1. Static review of the listed functions and provider fetch implementation.
  2. Set an AI provider/key in a non-production staging environment and inspect outbound request bodies (or use a mock provider) to observe message/analytics payloads. Real provider calls were not executed (**NOT TESTED** — no AI key configured).
- **Recommended correction:** Keep `rules` as the safe default. If external AI is enabled, treat it as a separate, explicitly approved feature: add clear notice and consent where required, send only minimized/de-identified data (no direct identifiers, no organization names where not needed), document the provider/subprocessor and location, execute a DPA, configure zero-retention/no-training where available, enforce per-tenant opt-in, and log/monitor provider usage. Reassess cross-border transfer rules under applicable law before enabling.
- **Whether fixed:** Yes for engineering controls; provider contract/DPA and legal review remain open — external AI requires `AI_EXTERNAL_OPT_IN=true` + external provider + API key, and chat/analytics additionally require an active `external_ai` consent for the current privacy notice version; before any outbound call, `providerService` redacts URLs, emails, 12-digit IDs, 10+ digit numbers and phone-like strings; `GET /api/ai/config` exposes `externalProcessing`, the privacy notice reflects live external-provider state, and `rules` stays the default.
- **How fix was tested:** `aiAnalytics.test.js` "external AI requires server opt-in + user consent, and identifiers are redacted before any request" (no external call without opt-in, none without consent, outbound message redacted); `aiChat.test.js` "config exposes safe AI settings and never the API key"; `hardening.test.js` privacy notice test. Real provider calls NOT TESTED; no DPA/cross-border review performed.


### SC-010 — AI conversations and audit logs have no retention/TTL controls

- **Issue ID:** SC-010
- **Title:** Sensitive chat/analytics content and audit trails are retained indefinitely without TTL or minimization policy
- **Affected file + exact location:**
  - `backend/src/models/AiConversation.js:36-52` — message schema (text up to 6,000 characters, `data` Mixed, `pendingAction`, drafts, usage)
  - `backend/src/models/AuditLog.js:1-20` — audit schema, no TTL/expiry index
- **Category:** Privacy / data retention
- **Severity:** MEDIUM
- **Description:** `AiConversation` stores full chat, appointment-assistant and analytics messages, including free text and structured `data` payloads, pending action drafts/tokens and usage data. `AuditLog` stores actor/action/metadata. Neither model declares a TTL index, archival expiry or documented retention schedule. User-initiated conversation deletion exists in the frontend, but there is no automated lifecycle, anonymization or legal-hold-aware retention process. Other clinical records (appointments, consultations, prescriptions, payments, notifications) likewise have no visible configurable retention/erasure policy.
- **Why it matters:** Health-related free text may be retained indefinitely and accumulate beyond its purpose, increasing breach impact and non-compliance risk. Without a defensible retention schedule, data cannot be systematically disposed of or responded to for erasure requests.
- **Steps to reproduce/verify:** Inspect the two models and search backend models/routes for TTL indexes, retention jobs or erasure workflows. No automatic expiration is present for these collections.
- **Recommended correction:** Define a documented retention schedule with clinical/legal input; implement TTL indexes or scheduled archival/purge jobs for non-clinical stores (AI messages, analytics logs, notifications, transient drafts) while preserving required medical/accounting records under a separate policy; minimize stored content (avoid storing full prompts, redact identifiers, encrypt at rest), support patient data export/erasure workflows with audit, and add backup retention handling.
- **Whether fixed:** Yes — configurable TTL indexes on `AiConversation` (`AI_CONVERSATION_RETENTION_DAYS`, 90), `AuditLog` (`AUDIT_RETENTION_DAYS`, 1825), `Notification` (`NOTIFICATION_RETENTION_DAYS`, 365) and `AuthToken` (`AUTH_TOKEN_RETENTION_DAYS`, 2); setting a variable to 0 disables that TTL. Export and erasure workflows plus a documented retention summary were added; the formal retention schedule still requires counsel sign-off.
- **How fix was tested:** `hardening.test.js` "SC-010: sensitive collections carry configurable TTL indexes" verifies the TTL index definitions and expiry settings; privacy export/erasure are exercised in the SC-015 tests in the same file (7/7 hardening tests pass).


### SC-011 — Reminder job retries are incomplete and can miss appointments

- **Issue ID:** SC-011
- **Title:** Reminder delivery failures are never retried; backfill is bounded and startup-only; downtime creates permanent gaps
- **Affected file + exact location:**
  - `backend/src/services/reminderJob.js:133-139` — `backfillReminders`, `.limit(500)`
  - `backend/src/services/reminderJob.js:154` onward — `sendDueReminders`
- **Category:** Reliability / notifications
- **Severity:** MEDIUM
- **Description:** `backfillReminders` runs once per process, looks only for missing active `booked` appointments with `startAt > now`, and caps the query at 500 with no subsequent paging mechanism shown. `sendDueReminders` processes only due reminders with `status: 'scheduled'`; delivery failures set reminders to `failed`, which are never retried. Appointments whose start time passes while the worker is down do not receive a reminder and are later marked `expired`; some thrown exceptions return reminders to scheduled, but there is no persistent retry/backoff/lease mechanism. No delivery-stall alerting was found.
- **Why it matters:** Patients can miss reminders silently, increasing no-shows and reducing trust. A worker restart, transient SMTP/push outage or a backlog over 500 appointments can cause lasting data gaps. Without retry/observability, operators cannot distinguish skipped from delivered reminders.
- **Steps to reproduce/verify:** Static review of `reminderJob.js`. In a test environment, simulate an email/push failure and observe the reminder become `failed` with no retry; create more than 500 future bookings or stop the worker over an appointment start time to observe missing reminders.
- **Recommended correction:** Move delivery into a durable retryable queue/outbox with attempt counts, backoff, max-attempt handling, leasing/claiming to avoid duplicate sends, paginated backfill, and a rescheduling/recovery pass for missed reminders. Add monitoring/metrics for due vs sent vs failed and tests for transient failure, downtime, duplicate worker runs and large backlogs.
- **Whether fixed:** Yes (in-process worker, single-instance) — reminder tasks are claimed atomically, retryable failures use exponential backoff up to `REMINDER_MAX_ATTEMPTS` (5), stale claims are released, backfill is paged by `REMINDER_BACKFILL_BATCH` (500), appointments whose start time passed are marked expired. Not added: an external durable queue/worker or alerting dashboard (documented limit).
- **How fix was tested:** `reminders.test.js` "transient delivery failures are retried with exponential backoff and give up after max attempts", "backfill pages through large upcoming backlogs instead of stopping at the first batch", "restart safety: backfill enrolls upcoming appointments and stale in-flight claims are retried", "reminder lead time follows configuration and scheduled reminders expire if the visit passes" (8/8 pass).


### SC-012 — Waitlist expiry uses a fixed 12-hour offset instead of clinic-local time

- **Issue ID:** SC-012
- **Title:** `sweepWaitlist` expires entries using `localDate(now, -720)` rather than each clinic's timezone
- **Affected file + exact location:**
  - `backend/src/services/waitlistService.js:26-35` — `sweepWaitlist`
  - Invoked from `startJobs()` on a 60-second interval
- **Category:** Correctness / timezone handling
- **Severity:** MEDIUM
- **Description:** The waitlist expiry condition compares entry date with a date computed at a fixed -720-minute shift, not the clinic's configured UTC offset/timezone. This can leave past-date entries active for hours after clinic-local midnight (notably for IST) and produces different, incorrect boundaries for organizations with other offsets.
- **Why it matters:** Stale waitlist entries may be offered slots or block/confuse waitlist processing after their intended expiry; organizations in different time zones see inconsistent behavior. It also complicates support and audit explanations.
- **Steps to reproduce/verify:** Static inspection of `sweepWaitlist` and the scheduling call. In a test, create waitlist entries around clinic-local midnight for an IST clinic and another offset; observe expiry timing differs from local date boundaries.
- **Recommended correction:** Compute each organization's local date using its stored timezone/UTC offset (or IANA timezone) consistently, and use the same helper for all date-boundary logic. Add unit tests for IST, negative/positive offsets, DST-observing zones if supported, and midnight boundaries.
- **Whether fixed:** Yes — `sweepWaitlist` resolves each entry's doctor → clinic and compares against that clinic's local date from its IANA `timezone` (legacy `utcOffsetMinutes` fallback), instead of the fixed -720-minute shift.
- **How fix was tested:** `backend/tests/timezone.test.js` "waitlist expiry compares each entry with its own clinic local date, not a fixed offset" (UTC+14 vs UTC−12 clinics: the same date string stays active in the western clinic and expires in the eastern clinic); `booking.test.js` and `workflow.test.js` waitlist flows still pass.


### SC-013 — Shutdown does not drain HTTP traffic; runtime state is single-instance only

- **Issue ID:** SC-013
- **Title:** Graceful shutdown exits immediately after closing DB/sockets; rate limits and Socket.IO state require a single instance
- **Affected file + exact location:**
  - `backend/src/server.js:16-23` — `shutdown` (calls `stopJobs()`, closes sockets, disconnects DB, then `process.exit(0)`)
  - `backend/src/middleware/rateLimit.js` — default in-memory store
  - `backend/src/sockets/index.js` — no shared adapter configured
- **Category:** Reliability / scalability / deployment
- **Severity:** MEDIUM
- **Description:** On SIGINT/SIGTERM, the process stops jobs, closes sockets, disconnects Mongoose and exits without closing the HTTP server or waiting for in-flight requests/PDF generation/DB writes. Rate limits are stored in process memory, and Socket.IO has no shared adapter. This works only for a single process; behind multiple replicas, rate limits multiply and realtime events are not broadcast across instances.
- **Why it matters:** Deploys/restarts can terminate requests mid-flight, causing inconsistent billing/payment/clinical writes or truncated PDFs. Horizontal scaling silently weakens rate limits and breaks realtime notifications.
- **Steps to reproduce/verify:** Static review of `server.js`, `middleware/rateLimit.js` and sockets setup. During a slow request, send SIGTERM and observe no drain wait. Run multiple instances and observe independent rate-limit counters and missing cross-instance socket broadcasts.
- **Recommended correction:** Implement true graceful shutdown: mark unhealthy, stop accepting connections, close idle keep-alive sockets, wait for in-flight HTTP requests and background work up to a timeout, close Socket.IO and Mongo, then exit. For multi-instance deployments, use a shared rate-limit store and Socket.IO adapter (e.g., Redis) with appropriate sticky-session/proxy configuration; otherwise document and enforce single-instance operation. Add deployment tests.
- **Whether fixed:** Yes (single-instance enforced) — `utils/lifecycle.js` + `server.js` stop jobs, fail readiness, close idle keep-alive connections, wait up to `SHUTDOWN_TIMEOUT_MS` for in-flight HTTP requests, then close Socket.IO and MongoDB; `INSTANCE_COUNT > 1` fails startup because rate limits and Socket.IO rooms are in-process, and the single-instance requirement is documented.
- **How fix was tested:** `hardening.test.js` "SC-019: liveness stays up while readiness checks MongoDB and shutdown state" exercises lifecycle readiness transitions and the 503 drain response; code review of `server.js` and `utils/lifecycle.js`. A real SIGTERM drain under slow HTTP traffic and a multi-instance deployment were not executed (D.4).


### SC-014 — Default production CSP blocks OpenStreetMap tiles and external organization logos

- **Issue ID:** SC-014
- **Title:** Helmet's default `img-src 'self' data:` breaks the map and remote logo images in single-origin production mode
- **Affected file + exact location:**
  - `backend/src/app.js:13` — `app.use(helmet())` with default CSP
  - `backend/src/app.js:26-32` — serves `frontend/dist` when built
  - `frontend/src/components/DiscoverMap.jsx:24` — Leaflet tile URL `https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`
  - External logo `<img>` usage at `frontend/src/pages/Nearby.jsx:25`, `frontend/src/pages/AdminOrganizations.jsx:26`, `frontend/src/pages/InvoiceDetail.jsx:208-209`
- **Category:** Deployment correctness / security configuration
- **Severity:** MEDIUM
- **Description:** A live request to `/` on the backend returned Helmet's default CSP, including `img-src 'self' data:`. In production single-origin mode, the SPA is served by Express under this CSP. Leaflet loads OpenStreetMap tiles as external images from `https://*.tile.openstreetmap.org`, which the browser will block, so the map will not render. External organization logo URLs (permitted by schema for http/https) are also blocked; only `data:` logos would display. In Vite development mode there is no such backend CSP, so this fails only after deployment. The frontend also loads Google Fonts externally, which is permitted by the current `font-src`/`style-src`, but should be reviewed for privacy and availability.
- **Why it matters:** Core discovery features (map and logos) break in the production packaging path, while QA against Vite dev may appear fine. Broadening CSP carelessly can also weaken XSS protection; the fix needs explicit, minimal sources.
- **Steps to reproduce/verify:**
  1. Live check: `GET http://localhost:4000/` returned `Content-Security-Policy: ... img-src 'self' data: ...`.
  2. Build/serve the frontend through Express and open the Nearby/Discover map in a browser with devtools; tile requests to openstreetmap.org are blocked by CSP.
  3. Set an external HTTPS `logoUrl` on an approved organization and view it; the image is blocked.
- **Recommended correction:** Define an environment-aware CSP with explicit, minimal image sources needed by the map (e.g., the OSM tile host) and either proxy/allowlist approved logo hosts or store logos as controlled data/object-storage assets. Prefer proxying map tiles through your own domain if privacy/IP leakage to OSM is a concern. Test CSP in production single-origin mode with browser automation, not only in Vite dev.
- **Whether fixed:** Yes (header verified; real browser NOT TESTED) — explicit environment-aware Helmet CSP: `script-src 'self'` (no `unsafe-eval`/inline), `img-src` self/data/blob/OpenStreetMap tiles/https logos, `style-src`/`font-src` allow Google Fonts, `connect-src` self + `CORS_ORIGINS` (+ ws/wss), `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests` only in production; `crossOriginEmbedderPolicy: false`; CORS uses the explicit `CORS_ORIGINS` allowlist.
- **How fix was tested:** `hardening.test.js` "SC-014: CSP allows OSM tiles and https logos while keeping scripts self-only" parses the served `Content-Security-Policy` header (tile host, Google Fonts, `script-src` self-only). The Express-served build was not opened in a real browser (D.4); frontend logo rendering is restricted to https/data-image URLs.


### SC-015 — No privacy notice, consent capture, export/erasure workflow or grievance/DPO process was found

- **Issue ID:** SC-015
- **Title:** Patient-facing privacy/consent and data-subject-rights workflows are absent from the application
- **Affected file + exact location:**
  - Static search across `frontend/src` and `backend/src` for privacy, terms, consent, data-protection, grievance, erasure/export/delete-account flows
  - Closest UI text: `frontend/src/pages/RegisterOrganization.jsx:522` ("you agree to keep patient data accurate and use SmartClinic only for lawful care delivery")
- **Category:** Compliance / privacy governance
- **Severity:** MEDIUM (engineering gap; legal applicability must be confirmed by qualified counsel)
- **Description:** No patient privacy notice or terms acceptance, purpose-specific consent capture, consent withdrawal, data export/download, account/patient erasure, retention disclosure, grievance redressal contact, DPO/contact details, or breach-notification workflow was found. Registration collects personal data without an observable notice/consent record. AI conversations and optional external AI providers have no related disclosure in the UI. These gaps matter for Indian digital-health deployments and may also matter under other regimes if serving non-India patients.
- **Why it matters:** Health data processing requires lawful basis, notice, purpose limitation and rights handling under applicable law (see Section E.7). Missing operational workflows make compliance unverifiable and may block enterprise/government partnerships or expose the operator to regulatory action.
- **Steps to reproduce/verify:** Search/UI walkthrough for privacy notice, consent checkbox/log, account deletion, data export, grievance officer contact and retention policy. None were found beyond the generic registration sentence.
- **Recommended correction:** Work with qualified Indian data-protection/healthcare counsel to determine obligations (DPDP Act 2023, SPDI Rules 2011, medical-record rules, telemedicine/clinical-establishment rules as applicable). Implement versioned privacy notice and consent records, purpose-specific consent and withdrawal, patient access/export/correction/erasure workflows, retention policy enforcement, grievance/DPO contact and breach-response runbook. Do not claim compliance or certification without documented evidence.
- **Whether fixed:** Yes (engineering workflows; qualified-counsel sign-off pending, not a compliance certification) — versioned privacy notice (`GET /api/privacy/notice`), purpose-specific consents and withdrawals, export, correction/erasure/consent-withdrawal requests, admin completion workflow, patient self-erasure (anonymises the account, cancels upcoming appointments, retains required clinical/financial records pseudonymously), staff erasure via platform admin, privacy consent required at patient and organization registration, UI pages `/privacy`, `/privacy-rights`, `/admin/privacy-requests`, grievance/DPO environment configuration.
- **How fix was tested:** `hardening.test.js` "SC-015: privacy notice, versioned consent and withdrawal, export and correction workflow" and "SC-015: patient self-service erasure anonymises the account and keeps legally retained clinical records pseudonymously" (patient erasure 200 + anonymisation, staff erasure 202 pending admin); `auth.test.js` registration consent tests including "rejects missing privacy consent". Notice text, grievance/DPO contacts and retention schedule are defaults requiring qualified Indian counsel (E.7).


### SC-016 — Organization website is not URL-validated; logo validation message conflicts with accepted schemes

- **Issue ID:** SC-016
- **Title:** `website` accepts arbitrary text and renders as an external link; logo validator accepts `http` while messaging says `https`
- **Affected file + exact location:**
  - `backend/src/validators/schemas.js:57` — `website: optText(200)`
  - `frontend/src/pages/Nearby.jsx:109` and `frontend/src/pages/AdminOrganizations.jsx:122` — external `<a>` rendering
  - `backend/src/validators/schemas.js:34-35` — logo regex allows `http://` or `https://`
  - `frontend/src/pages/OrgProfile.jsx:162, 186` — prompt and validation text say `https`
- **Category:** Input validation / UX security
- **Severity:** LOW
- **Description:** The organization website field is free text without URL validation. React 18 escapes attributes and currently warns on `javascript:` URLs rather than blocking all unsafe schemes in production, so this is primarily a data-integrity and link-safety issue: malformed links, unexpected schemes (e.g., `data:`/`javascript:` depending on React behavior), or misleading destinations can be stored and rendered as external anchors. The logo UI asks for an `https` link but the backend accepts `http`.
- **Why it matters:** Untrusted/incorrect website values reduce user safety (phishing-style navigation) and cause broken links. The scheme mismatch allows insecure logo fetches and contradicts user guidance.
- **Steps to reproduce/verify:** Submit a malformed or non-http(s) `website` through org update validation; inspect the frontend link rendering. Submit an `http://` logo URL; it is accepted despite the UI message.
- **Recommended correction:** Validate and normalize website URLs server-side using `new URL`, allow only `https:` (or explicitly `http`/`https` with policy), reject credentials and unexpected protocols, and store canonical values. Align the logo validator and UI copy, and enforce HTTPS (see SC-008). Consider displaying website text without auto-linking or adding an interstitial.
- **Whether fixed:** Yes — `website` must be a valid `https://` URL without credentials; `logoUrl` accepts only a bounded `https://` link or bounded inline PNG/JPEG data URL (`http:` rejected, matching UI copy). Frontend renders website anchors only for `^https://` and logos only for safe https/data-image URLs.
- **How fix was tested:** `hardening.test.js` SC-008 test section rejects `javascript:alert(1)`, non-URL text, `https://user:pass@example.com` and `http://example.com`, and accepts `https://example.com`; frontend `safeWebsite`/`LOGO_RE` reviewed and included in the successful production build.


### SC-017 — JWT is stored in localStorage/sessionStorage

- **Issue ID:** SC-017
- **Title:** Bearer tokens are kept in Web Storage, increasing impact of any future XSS
- **Affected file + exact location:**
  - `frontend/src/api.js:1-16` — token read/write via `localStorage` (remember) or `sessionStorage` under `smartclinic.token`
- **Category:** Session management / client-side security
- **Severity:** LOW
- **Description:** The auth token is returned in the JSON login response and persisted by the SPA in `localStorage` or `sessionStorage`. Any script executing in the origin (supply-chain compromise, future XSS, malicious browser extension) can read and exfiltrate it. No httpOnly cookie option exists; logout/`tokenVersion` and socket disconnect behavior were observed in the backend.
- **Why it matters:** Web Storage tokens are long-lived if "remember me" is used and cannot be revoked client-side except by server-side tokenVersion changes. This is a defense-in-depth weakness rather than a confirmed exploit; no current XSS sink was identified.
- **Steps to reproduce/verify:** Log in with "remember" enabled/disabled and inspect `localStorage`/`sessionStorage` for `smartclinic.token`; verify `Authorization: Bearer` is attached from that value.
- **Recommended correction:** Prefer short-lived access tokens with refresh tokens in Secure/HttpOnly/SameSite cookies (and CSRF protection), or otherwise minimize token lifetime and storage. Strengthen CSP against script injection and keep dependencies patched. Ensure logout/revocation clears sockets and tokens.
- **Whether fixed:** Yes — browser auth uses an HttpOnly `SameSite=Lax` session cookie (`smartclinic_session` by default, `Secure` outside development/test), never stored in localStorage/sessionStorage; frontend fetches send `credentials: 'include'`; cookie-authenticated mutations require a matching `Origin`/`Referer` (403 `CSRF_ORIGIN_MISSING`/`CSRF_ORIGIN_INVALID`/`CSRF_ORIGIN_MISMATCH`); non-browser clients opt in to a returned token with `X-Auth-Mode: bearer`; logout, password reset/change, email change, erasure and deactivation bump `tokenVersion`, disconnect sockets and clear the cookie.
- **How fix was tested:** `auth.test.js` — "registration stores versioned consent, sends a hashed verification token and sets an HttpOnly cookie", "logout invalidates the session cookie and changing password rotates the session", "cookie-authenticated mutations enforce same-origin and Bearer clients can opt in explicitly" (forged/missing Origin 403, Bearer unaffected); frontend source/build scan shows no token storage. Cookie/CSRF behavior was not exercised in a real browser.


### SC-018 — No email verification, password reset or email-change flow

- **Issue ID:** SC-018
- **Title:** Account lifecycle lacks email verification, forgot/reset password and secure email change
- **Affected file + exact location:**
  - `backend/src/controllers/authController.js` — register/login/change-password handlers
  - `backend/src/routes/authRoutes.js` — no forgot/reset/verify routes found
  - `frontend/src/pages/Login.jsx` — no forgot-password flow observed
- **Category:** Authentication / account recovery
- **Severity:** LOW
- **Description:** Public registration creates patient accounts without verifying email ownership. There is no forgot-password/reset flow and no email-change workflow. Staff accounts are created by admins/platform admins. Login uses a dummy bcrypt hash for unknown emails and a generic error message, which is good for user enumeration resistance.
- **Why it matters:** Users who forget passwords cannot self-recover, increasing support burden and risky workarounds. Unverified emails permit typos/impersonation and complicate notifications/account recovery. Email-change gaps can force account recreation.
- **Steps to reproduce/verify:** Inspect auth routes/controllers and login UI; request a password reset endpoint (not present).
- **Recommended correction:** Add time-limited, single-use, hashed reset tokens delivered by email; email verification at registration; authenticated email-change with re-verification; rate limiting on all token endpoints; session/token revocation on password reset; audit logs. Continue generic responses to avoid account enumeration.
- **Whether fixed:** Yes (code + tests; real SMTP delivery NOT TESTED) — added `POST /auth/verify-email`, `/auth/resend-verification`, `/auth/forgot-password`, `/auth/reset-password`, `PATCH /auth/email` and `POST /auth/verify-email-change`; tokens are random, stored hashed, single-use and time-limited (`EMAIL_VERIFY_TTL_MINUTES`, `PASSWORD_RESET_TTL_MINUTES`, `EMAIL_CHANGE_TTL_MINUTES`); generic responses avoid enumeration; reset/change/verification bump `tokenVersion` and clear the cookie; links point to `${APP_URL}`; frontend adds `/forgot-password`, `/reset-password`, `/verify-email`, `/verify-email-change` and a profile email-change form.
- **How fix was tested:** `auth.test.js` — "forgot/reset password uses a single-use hashed token, revokes sessions and allows a new login", "email change requires the password and confirmation from the new address", plus registration verification-token assertions (7/7 pass). Real email delivery requires SMTP and is NOT TESTED (D.4).


### SC-019 — Health endpoint is liveness-only and does not check MongoDB readiness

- **Issue ID:** SC-019
- **Title:** `/api/health` always returns ok and does not verify database dependency
- **Affected file + exact location:**
  - `backend/src/routes/index.js:3` — `GET /health` returns static `{success:true,data:{status:'ok'}}`
- **Category:** Deployment / observability
- **Severity:** LOW
- **Description:** The health endpoint does not check MongoDB connectivity or job state. Live check returned `{"success":true,"data":{"status":"ok"}}` while only MongoDB was running and before the API was started? (The endpoint was reachable only after API start; the point is it performs no dependency check.) Load balancers/Kubernetes would consider an instance healthy even if it cannot serve database-backed requests.
- **Why it matters:** Traffic can be routed to an unready instance, producing avoidable errors during database outages or startup. Liveness and readiness should be distinct.
- **Steps to reproduce/verify:** Call `GET /api/health`; inspect route handler. Stop MongoDB (in an isolated test) and observe the endpoint still returns ok.
- **Recommended correction:** Add separate liveness and readiness endpoints; readiness should ping MongoDB with a short timeout and check critical startup state. Return 503 when not ready; do not leak internals. Configure orchestrator probes accordingly.
- **Whether fixed:** Yes — `/api/health` is liveness only (process up); `/api/health/ready` returns 200 only after startup completed, while not shutting down, and when MongoDB answers a 1 s ping; otherwise 503 `{ code: "NOT_READY" }` with no internal details.
- **How fix was tested:** `hardening.test.js` "SC-019: liveness stays up while readiness checks MongoDB and shutdown state" — ready 200, 503 during `beginShutdown()` while liveness stays 200, 503 when the database ping fails, 200 after recovery.


### SC-020 — Clinical record edit/versioning gaps: consultations overwrite, prescriptions lack encounter uniqueness

- **Issue ID:** SC-020
- **Title:** Completed consultation content can be overwritten in place and prescriptions are not unique per appointment/consultation
- **Affected file + exact location:**
  - `backend/src/models/Consultation.js:3-4` — `appointment` unique index, no edit-history field
  - `backend/src/controllers/consultationController.js:27-37` — find-or-update consultation with `findOneAndUpdate`
  - `backend/src/models/Prescription.js:22-24, 53, 61` — appointment/consultation references, version/edit history for prescriptions, non-unique appointment index
- **Category:** Clinical data integrity / auditability
- **Severity:** LOW
- **Description:** Consultations are keyed uniquely by appointment, and the controller uses `findOneAndUpdate` for writes without a separate immutable edit-history/version trail. Prescriptions have version/edit history, but their appointment index is not unique and prescriptions are updated in place via `findOneAndUpdate` with history entries. The model/controller relationship should prevent duplicate active prescriptions for one encounter, and consultation amendments should be auditable rather than destructive.
- **Why it matters:** Medical records need attributable, time-stamped amendments for clinical/legal defense. Silent overwrites can destroy evidence of prior advice or diagnoses. Duplicate prescriptions complicate dispensing and audit.
- **Steps to reproduce/verify:** Inspect consultation update path and try creating two prescriptions for the same appointment/consultation under a test database; uniqueness is not enforced by the schema. Inspect model history fields.
- **Recommended correction:** Define whether consultations are immutable/amendable and implement an append-only amendment history with actor/time/reason; restrict edits to appropriate roles and status/time windows. Enforce one active prescription per encounter (or explicit version chain with supersede linkage) via unique/partial index and transaction. Add audit tests.
- **Whether fixed:** Yes — completed consultations are amended, not overwritten: edits require `amendmentReason`, increment `version`, append an immutable `amendments[]` entry (actor, time, changedFields, previous values, reason) and audit `consultation.amended`; unchanged saves do nothing. At most one active (`issued`) prescription per appointment is enforced in the controller and by a unique partial index, with revoke-and-replace preserved.
- **How fix was tested:** `prescriptions.test.js` — "completed consultations are amended with a reason and keep versioned history" (400 without a reason, 200 with version 2 + history trail, patient read, no-op save unchanged, audit metadata) and "issuing a prescription snapshots ..." asserts a second active prescription on the same consultation returns 409 (6/6 pass); "revoked prescriptions stay readable but can no longer be edited or revoked again" covers replacement.


### SC-021 — Doctor availability is readable for any doctor without organization approval check

- **Issue ID:** SC-021
- **Title:** Any authenticated user can query any doctor's availability regardless of organization approval
- **Affected file + exact location:**
  - `backend/src/controllers/doctorController.js:154` — `exports.availability`
  - Related `exports.slots` at `backend/src/controllers/doctorController.js:206`
- **Category:** Authorization / information exposure
- **Severity:** LOW
- **Description:** The doctor availability endpoint does not scope access to the requesting user's organization or public discovery rules and does not verify the doctor's organization is approved. Leave reasons are stripped, so sensitive free-text is not exposed, but schedule/leave metadata for doctors at pending/rejected organizations may be enumerable by any authenticated account. The public discovery path separately filters approved/active organizations (good).
- **Why it matters:** Inconsistent visibility rules can leak internal schedule/leave patterns for unapproved organizations and may conflict with the approval model. Risk is lower because schedules are semi-public in discovery and reasons are removed.
- **Steps to reproduce/verify:** As any authenticated role, request a doctor's availability by ID for a doctor in a pending/rejected organization; static review shows no approval/org scoping.
- **Recommended correction:** Apply consistent policy: public/discovery callers see availability only for approved active organizations; organization staff see their own doctors; platform admin can view all. Ensure doctor IDs are authorization-scoped where user-specific data is returned.
- **Whether fixed:** Yes — `GET /doctors/:id/availability` and slots apply one visibility policy: outsiders (patients and other organizations) see only active doctors of approved, active organizations (others 404); staff of the doctor's own organization need it approved (403 otherwise); platform admin can view all. Leave reasons are still stripped.
- **How fix was tested:** `hardening.test.js` SC-007 test: pending-organization doctor gets 403 on availability, pending org_admin 403, patient 404, platform admin 200; `discovery.test.js` "doctor profile includes availability, next open slot and stays private for pending organizations"; `workflow.test.js` approved-organization doctor availability 200. `discovery.test.js` 7/7 pass.


### SC-022 — Payment idempotency key namespace is global; verify returns early for already-success payments

- **Issue ID:** SC-022
- **Title:** Payment idempotency lookup is not tenant-scoped; duplicate verify can return success before signature revalidation for settled/refunded payments
- **Affected file + exact location:**
  - `backend/src/controllers/paymentController.js:109-110, 149-153` — global `Payment.findOne({ idempotencyKey })`
  - `backend/src/controllers/paymentController.js:196-261`, specifically `:209` — duplicate success/refund early path in `exports.verify`
- **Category:** API correctness / isolation
- **Severity:** LOW
- **Description:** Idempotency keys are looked up globally, so a key collision across users/organizations can conflict with or reveal existence of another tenant's payment behavior (depending on path). In `verify`, an already-success/refunded payment returns a success response before verifying the new Razorpay signature; the caller must already own the payment through access checks, so direct cross-user replay is constrained, but the behavior is not ideal for tampered/replayed requests and can mask mismatch between claimed gateway IDs and stored payment.
- **Why it matters:** Cross-tenant key collisions create avoidable conflicts and potential information leakage; skipping signature revalidation weakens webhook/verify consistency and makes audit harder.
- **Steps to reproduce/verify:** Static inspection of the lookup and verify branch. In an isolated test, create two payments with the same idempotency key in different tenants and observe the global lookup conflict; call verify on a settled payment with altered payload and observe early success path.
- **Recommended correction:** Scope idempotency uniqueness to tenant/user and operation (compound key/index). Always validate request ownership and gateway signature/order-payment mapping before short-circuiting idempotent replay; return stored result only after authenticating the request. Add replay/mismatch tests.
- **Whether fixed:** Yes — payment idempotency keys are scoped to `{clinic, invoice, idempotencyKey}` (compound unique index, no global collisions) and `/payments/razorpay/verify` always revalidates the HMAC signature before any duplicate/replay response.
- **How fix was tested:** `payments.test.js` "payment config ... orders are created idempotently after access checks" (same key on a second invoice creates an independent order; wrong amount with a shared key is rejected); `refunds.test.js` "SC-003/SC-022: over-total captures and captures against refunded invoices are rejected, and verify revalidates signatures" (tampered signature on a settled payment is rejected).


### SC-023 — Frontend bundle embeds demo fallback password, localhost API URL and test emails

- **Issue ID:** SC-023
- **Title:** Hardcoded demo credentials/fallback values remain in production bundle and source
- **Affected file + exact location:**
  - `frontend/src/api.js:1-2` — `VITE_API_URL || 'http://localhost:4000'`, `VITE_DEMO_PASSWORD || 'ChangeMe123!'`
  - `frontend/src/pages/Login.jsx` — demo login helper (emails/credentials)
  - Temp production build (`...\Temp\opencode\smartclinic-audit-dist`) and existing `frontend/dist/assets/index-8GACQIhd.js` — contain literal `ChangeMe123!`, `localhost:4000`, `smartclinic.test`
- **Category:** Secret hygiene / release hygiene
- **Severity:** LOW
- **Description:** The demo password fallback and default localhost API URL are compiled into the frontend. The checked build output contains `ChangeMe123!`, `localhost:4000` and demo email domains. No server-side secret or AI API key was found in the bundle. If a production frontend is built without `VITE_API_URL` set, it would try to call the visitor's own localhost; if demo credentials/accounts exist, the literal password is public. Backend `seed.js` refuses production, which limits real-world credential risk, but the pattern is unsafe.
- **Why it matters:** Demo credentials in a production artifact can be misused if seed data reaches a shared/staging environment; missing build env is a silent deployment failure. Hardcoded fallbacks make builds environment-fragile and can mislead operators.
- **Steps to reproduce/verify:** Build the frontend to a temporary directory; search emitted assets for `ChangeMe123!`, `localhost:4000`, `smartclinic.test`; inspect `api.js`.
- **Recommended correction:** Remove demo password fallback and demo login UI from production builds (gate behind `import.meta.env.DEV` or remove), require `VITE_API_URL` at build time with a fail-fast check, and use relative same-origin API paths in single-origin deployment. Rebuild clean artifacts in CI, never reuse local `dist`. Ensure no demo accounts/data exist in staging/production.
- **Whether fixed:** Yes — production frontend defaults to same-origin relative API URLs (no localhost fallback) and optional `VITE_API_URL` must match `^https?://`; the demo password fallback and demo shortcuts are gated behind `import.meta.env.DEV` and contain no literal password in source; dev values live only in `.env.development`, which `vite build` does not load.
- **How fix was tested:** Fresh production build in a temp directory (`npx vite build --outDir C:\Users\Lenovo\AppData\Local\Temp\opencode\smartclinic-audit-dist --emptyOutDir`) succeeded; grep of all emitted assets for `ChangeMe123!`, `localhost:4000`, `smartclinic.test`, `VITE_DEMO_PASSWORD`, `JWT_SECRET`, `mongodb://`, `razorpay_secret` and `api.openai.com` returned 0 hits.


### SC-024 — `RequireApprovedOrg` UI guard fails open on profile fetch error

- **Issue ID:** SC-024
- **Title:** Frontend approval guard renders management pages when `/org/profile` errors or returns no data
- **Affected file + exact location:**
  - `frontend/src/App.jsx:69-77` — `RequireApprovedOrg`
- **Category:** Frontend authorization UX
- **Severity:** LOW
- **Description:** The guard shows a splash while loading without data, redirects only when `profile.data` exists and `approvalStatus !== 'approved'`, and otherwise returns `children`. On a profile fetch error or empty data, management UI is rendered. The corresponding backend routes do enforce approved status for `org_admin`, so this is a UI-only fail-open and not a direct backend bypass, but it can expose screens/forms that then fail with confusing errors and may mislead users.
- **Why it matters:** Defense in depth and UX: an already-revoked or unapproved organization might briefly see management screens during API errors, and error handling is inconsistent.
- **Steps to reproduce/verify:** Force `/org/profile` to return an error while navigating to `/org/doctors`; the route content renders instead of redirecting to overview. Backend requests still fail if approval is missing.
- **Recommended correction:** Treat load error as non-approved/unknown: show an error state with retry and do not render protected content until approval is confirmed. Keep backend enforcement authoritative.
- **Whether fixed:** Yes (code + build) — `RequireApprovedOrg` now shows a splash while loading, a retryable error state when `/org/profile` fails, redirects non-approved organizations to `/org`, and renders protected children only when `approvalStatus === 'approved'` (fail-closed).
- **How fix was tested:** Code review of `frontend/src/App.jsx`; production build passes. No automated or browser frontend test exists to exercise the error/retry and redirect paths (D.4).


### SC-025 — Main frontend JavaScript bundle exceeds 500 kB with no route-level code splitting

- **Issue ID:** SC-025
- **Title:** Single main JS chunk is ~681 kB (179 kB gzip) and triggers Vite chunk-size warning
- **Affected file + exact location:**
  - `frontend/vite.config.js` — manual chunks only for React/realtime
  - Production build output: `assets/index-*.js` 680.97 kB (gzip 179.23 kB), `react-*.js` 164.14 kB, `realtime-*.js` 42.12 kB, CSS 256.15 kB (gzip 46.71 kB)
- **Category:** Performance / frontend optimization
- **Severity:** LOW
- **Description:** All page modules are bundled into one large entry chunk. Vite warns that a chunk is larger than 500 kB after minification. There is no route-level lazy loading for heavier pages such as maps, admin analytics/charts, or AI assistant.
- **Why it matters:** Slower first load on low-bandwidth mobile devices common in clinic/patient settings, especially with a 256 kB CSS file and external fonts. Not a correctness defect, but a production UX risk.
- **Steps to reproduce/verify:** Run `npx vite build --outDir <temp outside project> --emptyOutDir`; observe chunk-size warning and sizes.
- **Recommended correction:** Use `React.lazy`/dynamic imports per route (especially Leaflet map, charts, AI analytics), split vendor chunks where sensible, defer non-critical CSS, and measure with Lighthouse/WebPageTest on a throttled mobile profile. Keep the initial route fast.
- **Whether fixed:** Yes — every signed-in page is loaded with `React.lazy` behind `Suspense`; only Login and RegisterOrganization stay eager; React/realtime vendor chunks remain separate.
- **How fix was tested:** Temporary production build succeeded in 3.14 s with **no chunk-size warning**: entry `index-BnmHBDb7.js` 129.84 kB (gzip 38.78 kB), `react-*.js` 181.32 kB (gzip 59.83 kB), `realtime-*.js` 42.12 kB, CSS 263.25 kB (gzip 47.83 kB), lazy `Nearby` 168.23 kB (gzip 49.21 kB), `Dashboard` 40.47 kB, `AiAnalytics` 25.35 kB. Lighthouse/mobile profile measurement was not rerun.


### SC-026 — Voice privacy documentation claims audio never leaves the device

- **Issue ID:** SC-026
- **Title:** Browser speech-recognition privacy claim is inaccurate or unverified for many browsers
- **Affected file + exact location:**
  - `frontend/src/hooks/useVoice.js` — comments claiming no audio ever leaves the device
  - `README.md:84` — "no audio is uploaded" claim
  - `frontend/src/components/AiChat.jsx` — Voice transcript confirmation flow (`voiceDraft`, `viaVoice`, `inputMode:'voice'`, `transcriptConfirmed:true`)
- **Category:** Privacy / documentation accuracy
- **Severity:** LOW
- **Description:** The app uses browser `SpeechRecognition` (Web Speech API) and explains that audio never leaves the device. In practice, browser implementations commonly send speech audio to the browser vendor's cloud service; the web page does not control that. The app does require explicit review/confirmation of transcript text before sending it to the backend, and speech synthesis is separate, but the "no audio uploaded" claim is not generally true.
- **Why it matters:** Misleading privacy claims about health-related voice input can undermine informed consent and create legal/regulatory exposure. Patients may speak sensitive information believing processing is fully local.
- **Steps to reproduce/verify:** Review `useVoice.js`, README line and AI chat confirm flow; test in supported browsers and consult browser vendor documentation for SpeechRecognition processing.
- **Recommended correction:** Remove or qualify the "never leaves device" claim. Explain that voice recognition is provided by the browser and may be cloud-processed depending on browser/device; require an explicit consent/notice before microphone use; offer text-only input as equivalent; avoid sending unreviewed transcripts. Re-evaluate against DPDP/third-party process or requirements.
- **Whether fixed:** Yes (code + docs; real browser NOT TESTED) — removed the inaccurate 'never leaves device'/'no audio uploaded' claims; `AiChat` shows a voice privacy notice explaining that browser speech recognition may be cloud-processed by the browser vendor, requires explicit `voice_input` consent for the current notice version before opening the microphone, offers 'Type instead', and still requires transcript review before sending; README and privacy notice describe browser processing.
- **How fix was tested:** Grep for the removed claims returned no hits in frontend source; production build succeeds; consent recording and withdrawal are covered by `hardening.test.js` SC-015. Real microphone/browser behavior was not tested (D.4).


### SC-027 — Stray Lighthouse report and prebuilt dist with demo strings present in project

- **Issue ID:** SC-027
- **Title:** Release artifacts in project root include a local Lighthouse report and a stale `frontend/dist`
- **Affected file + exact location:**
  - `localhost-login_2026-12-26_22-21-53.report.html` (project root, 766,846 bytes)
  - `frontend/dist/` (`index.html`, `sw.js`, `assets/index-8GACQIhd.js`, CSS/React/realtime chunks)
  - `backend/src/app.js:26-32` — backend serves `frontend/dist` when present
- **Category:** Release hygiene / information leakage
- **Severity:** LOW
- **Description:** A local Lighthouse HTML report remains in the repository root and a previously built `frontend/dist` is present. The dist bundle contains the demo strings noted in SC-023. Because the backend automatically serves `frontend/dist` when it exists, deploying the workspace as-is would serve the stale local build and its bundled demo fallback values. `.gitignore` ignores `dist`, but it is still physically present in the working tree and can be copied by naive packaging.
- **Why it matters:** Local diagnostic artifacts can leak machine paths, URLs or page content and clutter the release. Stale builds bypass reproducible CI builds and may expose outdated code/fallback credentials.
- **Steps to reproduce/verify:** List project root and `frontend/dist`; search built assets for demo strings. Read `app.js` static serving block.
- **Recommended correction:** Remove the Lighthouse report from the deliverable (after user approval), never copy local `dist` into a release, build fresh in CI with production env, and package only intended files. Add release checks that scan artifacts/workspace for reports and fallback strings.
- **Whether fixed:** Yes — deleted `localhost-login_2026-12-26_22-21-53.report.html` and the stale `frontend/dist` from the project; the backend serves a build only if `frontend/dist` exists, so no stale local artifact is shipped.
- **How fix was tested:** Directory listing confirms both paths are absent from the workspace. Release builds should be produced fresh in CI (the workspace is not a git repository; CI not set up).


### SC-028 — Date-filtered doctor discovery performs sequential availability queries for every doctor before pagination

- **Issue ID:** SC-028
- **Title:** `listDoctors` awaits `openSlots` sequentially for every matching doctor when `date` is supplied
- **Affected file + exact location:**
  - `backend/src/controllers/discoveryController.js:204-215` — sequential `for (const doctor of list) { const slots = await openSlots(...) }`
  - Pagination applied later at `discoveryController.js:227-228`
- **Category:** Performance / scalability
- **Severity:** LOW
- **Description:** With a date filter, the discovery endpoint computes availability for every doctor matching the filters before sorting and paginating. Each `openSlots` call is awaited sequentially, so response time grows with doctor count and per-doctor query cost. No benchmark was run, but this pattern is an obvious scalability bottleneck for large networks or busy appointment slots.
- **Why it matters:** Slow search responses degrade patient booking conversion and increase server load. Under growth, the endpoint may time out or block other requests.
- **Steps to reproduce/verify:** Static review of the date branch; profile with a seeded large doctor/clinic set and date filter (not performed in this audit). Compare latency with/without `date`.
- **Recommended correction:** Fetch/paginate doctors first, then batch availability computation (bounded concurrency, aggregation/pipeline or cached slot index) only for the page; add indexes and measure p95 latency. Add a performance test/benchmark.
- **Whether fixed:** Yes — date-filtered doctor discovery computes availability in a fixed number of batched queries (`openSlotsForDoctors` in `availabilityService.js`) instead of awaiting `openSlots` sequentially per doctor; results are then sorted and paginated.
- **How fix was tested:** Code review plus `discovery.test.js` "doctor discovery filters, sorts and reports open slots for a date" (7/7 pass). No benchmark, load or p95 latency test was run (D.4).


### SC-029 — Documentation and product claims drift from implementation

- **Issue ID:** SC-029
- **Title:** README/API documentation overstates refund, voice-privacy and deployment behavior
- **Affected file + exact location:**
  - `README.md:21` — refunds presented as a feature
  - `README.md:23` — security claims
  - `README.md:84` — "no audio is uploaded" voice claim
  - `frontend/src/components/BillingBits.jsx:620` — UI says Razorpay dashboard refunds are separate
  - `backend/docs/API.md`, `backend/README.md`, `frontend/README.md` — documentation set
- **Category:** Documentation / release communication
- **Severity:** INFORMATIONAL
- **Description:** README advertises refunds without making clear that Razorpay refunds are not executed by the API; the voice documentation claims no audio leaves the device; deployment docs should clearly state single-instance assumptions, required env vars, CSP/map behavior, AI provider data flow and that payment/AI/SMTP/push integrations require external setup. Docs were not fully line-by-line reconciled with code.
- **Why it matters:** Operators and reviewers may make incorrect risk or configuration assumptions. Mismatched docs hinder incident response and onboarding.
- **Steps to reproduce/verify:** Compare README claims to `billingController.refund`, `useVoice`/README line 84, and runtime configuration.
- **Recommended correction:** Update documentation to accurately describe refund/recording behavior, external AI provider implications, voice browser processing, single-instance limits, CSP requirements, required environment variables, credential-dependent features and test coverage. Keep API docs generated or reviewed with code changes.
- **Whether fixed:** Yes — reconciled `README.md`, `backend/README.md`, `frontend/README.md` and `backend/docs/API.md` with the implementation: cookie auth/CSRF/account lifecycle, privacy/AI/voice/refund semantics, new routes and environment variables, timezone handling, lazy routes, single-instance limits, retention, and explicit NOT TESTED external integrations.
- **How fix was tested:** Documentation updated on 28 December 2026 and reviewed against source and test results; grep of `README.md`, `backend/README.md`, `frontend/README.md` and `backend/docs/API.md` for the removed voice claim, old JWT localStorage wording and old test counts returned no stale hits (remaining mentions of the removed claim exist only as original-finding/history text in this report). Review is manual, not automated.


### SC-030 — Fixed-offset time calculations have no DST support

- **Issue ID:** SC-030
- **Title:** Date/time helpers use fixed offsets and do not model daylight-saving time zones
- **Affected file + exact location:**
  - `backend/src/utils/time.js` — fixed clinic offset handling
  - `backend/src/ai/services/dateRangeService.js` — fixed-offset date ranges
  - `backend/src/services/waitlistService.js:26-35` (see also SC-012)
- **Category:** Correctness / future expansion
- **Severity:** INFORMATIONAL (for an India-only IST deployment; higher if expanding to DST regions)
- **Description:** Time logic relies on fixed UTC offsets rather than full IANA timezone rules. India does not observe DST, so basic IST use can work, but organizations in DST regions or with policy changes would see off-by-one-hour boundaries for slots, dates, analytics ranges and waitlist expiry.
- **Why it matters:** Future expansion or non-IST clinics can produce incorrect date ranges, slot boundaries and expiry behavior. Consistency also matters if clinic-level timezone configuration exists.
- **Steps to reproduce/verify:** Static review of helpers; test with a DST-observing zone across transition dates.
- **Recommended correction:** Store IANA timezones per organization and use a timezone-aware library (e.g., Luxon/Temporal when available) for all boundary calculations; migrate existing offsets with explicit tests. If India-only is a hard constraint, document and validate the offset invariant.
- **Whether fixed:** Yes — clinics store an optional IANA `timezone` (new organizations default to `Asia/Kolkata`; legacy documents without it fall back to `utcOffsetMinutes`); `utils/time.js` computes offsets through `Intl.DateTimeFormat` (DST-aware) and `zonedToUtcFor`/`localDateFor`/`offsetMinutesFor`/`mongoTimeZone` prefer the IANA zone; analytics, reminders, waitlist expiry and availability use the clinic-aware helpers.
- **How fix was tested:** `timezone.test.js` — "time helpers follow IANA zone offsets including daylight saving changes" (IST +330; New York −300/−240 in January/July; 09:00 local → 14:00Z/13:00Z; IST midnight boundary) and "clinic helpers prefer the IANA timezone and fall back to the legacy UTC offset" (invalid zone falls back to the offset; Mongo timezone string); `reminders.test.js` "reminder time is rendered in the organization timezone"; `billing.test.js` report timezone `Asia/Kolkata`. Historical records are not rewritten when a clinic changes timezone (documented).


---

## D. Feature-by-Feature Test Results

### D.1 What was actually executed

| Check | Command / method | Result |
|---|---|---|
| Backend automated suite | `cd backend; node --test --test-force-exit --test-reporter=tap` | **111 tests, 111 pass, 0 fail, 0 skipped, 0 cancelled, 0 todo**; exit 0; final TAP output saved at `C:\Users\Lenovo\AppData\Local\Temp\opencode\backend-final-tap.txt` (28 Dec 2026) |
| Backend production dependency audit | `cd backend; npm audit --omit=dev` (and full `npm audit`) | **0 vulnerabilities**; exit 0 |
| Frontend production dependency audit | `cd frontend; npm audit --omit=dev` (and full `npm audit`) | **0 vulnerabilities**; exit 0; `react-router-dom` / `react-router` resolved at 7.18.8 |
| Frontend production build (outside project) | `npx vite build --outDir C:\Users\Lenovo\AppData\Local\Temp\opencode\smartclinic-audit-dist --emptyOutDir` | **Success** in 3.14 s; 66 output files; **no chunk-size warning**. Entry `index-BnmHBDb7.js` 129.84 kB (gzip 38.78 kB), `react-*.js` 181.32 kB (gzip 59.83 kB), `realtime-*.js` 42.12 kB, CSS 263.25 kB (gzip 47.83 kB), lazy `Nearby` 168.23 kB (gzip 49.21 kB), `Dashboard` 40.47 kB, `AiAnalytics` 25.35 kB |
| Built-bundle content scan | Search all emitted temp assets for demo/default/secret strings | **0 hits** for `ChangeMe123!`, `localhost:4000`, `smartclinic.test`, `VITE_DEMO_PASSWORD`, `JWT_SECRET`, `mongodb://`, `razorpay_secret`, `api.openai.com` |
| Release artifact check | Directory listing of project root and `frontend/` | Stray Lighthouse report and stale `frontend/dist` are **absent**; no build artifacts inside the project |
| Static frontend review | Grep for unsafe sinks, Web Storage tokens, demo fallbacks, voice claims | No `dangerouslySetInnerHTML`, `.innerHTML`, `eval(`, `new Function`, `document.write`, `window.open`, `location.href =`, empty `catch` or frontend `console.*`; no token storage; removed "never leaves device"/"no audio uploaded" claims absent; demo login UI gated by `import.meta.env.DEV` with no literal password in source |
| Backend source test inventory | Count `test(` declarations per test file | 16 files listed in D.2; total 111 matches the suite |
| Live API check (original audit, read-only GETs) | Started backend on `localhost:4000`, GET `/`, `/api/health`, login demo accounts, GET appointments/history | Confirmed the SC-001 exposure and headers/CSP **before remediation**; server stopped afterwards. Post-remediation behavior is verified by the automated tests below; no mutating refund/payment calls were made against shared demo data |
| Seed safety review | Read `backend/src/seed/seed.js` | Refuses `NODE_ENV=production`; requires `SEED_PASSWORD` ≥8; fictional data; prints demo credentials to console |

> No destructive database operation, real payment/refund, external provider call, deployment or secret rotation was performed during remediation. Temporary test/build inputs and verification logs were written under `C:\Users\Lenovo\AppData\Local\Temp\opencode`.

### D.2 Backend test suite breakdown (all passing on 28 December 2026)

| Test file | Tests |
|---|---:|
| `aiAnalytics.test.js` | 16 |
| `aiAppointment.test.js` | 7 |
| `aiChat.test.js` | 13 |
| `auth.test.js` | 7 |
| `authorization.test.js` | 6 |
| `billing.test.js` | 6 |
| `booking.test.js` | 5 |
| `discovery.test.js` | 7 |
| `hardening.test.js` (new: SC-007, SC-008, SC-014, SC-010, SC-019, SC-015 ×2) | 7 |
| `organizations.test.js` | 6 |
| `payments.test.js` | 4 |
| `prescriptions.test.js` | 6 |
| `refunds.test.js` (new: SC-002 ×4, SC-003/SC-022) | 5 |
| `reminders.test.js` | 8 |
| `timezone.test.js` (new: DST/IANA helpers, clinic fallback, waitlist local date) | 3 |
| `workflow.test.js` | 5 |
| **Total** | **111** |

**Important caveats:** The suite now contains regression tests for every backend finding, including negative tests for the SC-001 exposure (future-only booking, cross-organization doctor, same-organization non-treating doctor, unauthorized prescription IDs, denied-probe audit). Payment/refund/webhook/refund and external-AI tests use a mocked Razorpay client or stubbed provider and do **not** prove live gateway/provider behavior; live sandbox runs are still required. The frontend has **no automated test suite** (`package.json` provides `dev`, `build`, `preview` only), so SC-006 navigation, SC-014 production CSP rendering, SC-017 cookie/CSRF behavior in a browser, SC-024 error/retry states, SC-025 runtime lazy loading and SC-026 microphone/speech behavior are verified only by build, static review and backend API tests.

### D.3 Feature matrix

| Feature | What was executed/verified | Result | Notes / caveats |
|---|---|---|---|
| Registration, login, cookie sessions, CSRF, password change/reset, email verification/change | `auth.test.js` (7 pass); `hardening.test.js` privacy tests; code review | **Automated tests pass; real SMTP delivery NOT TESTED; browser not tested** | HttpOnly `SameSite=Lax` cookie replaces Web Storage; Origin-checked mutations; hashed single-use TTL tokens; generic responses |
| Multi-organization platform, approval and tenant isolation | `organizations.test.js` (6), `authorization.test.js` (6), `hardening.test.js` SC-007 pass | **Automated tests pass** | Pending/rejected orgs blocked for org_admin, receptionist, doctor and staff assignment; doctor history restricted to own approved org + active care relationship; denied probes audited |
| Organization discovery and doctor search | `discovery.test.js` (7 pass); `hardening.test.js` CSP/validation tests | **Automated tests pass; production CSP browser rendering NOT TESTED** | Batched availability for date filters; approval-scoped availability; CSP exposes OSM tile host, Google Fonts and https image sources while scripts stay self-only |
| Appointment booking, availability, slots | `booking.test.js` (5), `timezone.test.js` (3 pass) | **Automated tests pass** | IANA/DST helpers tested; live E2E slot booking not re-run |
| Appointment lifecycle, queue, check-in, waitlist | `workflow.test.js` (5), `booking.test.js` (5), `timezone.test.js` waitlist test | **Automated tests pass** | Waitlist expiry evaluates each entry against its own clinic's local date (IANA zone, legacy offset fallback) |
| Consultations, prescriptions and PDFs | `prescriptions.test.js` (6 pass); `hardening.test.js` SC-008 | **Automated tests pass** | Completed consultations amend with reason + versioned history + audit; one active prescription per appointment (controller + partial unique index); inline PNG/JPEG logos validated by magic bytes; no server-side URL fetch; PDFs not visually reviewed |
| Billing, invoices, manual payments, refunds | `billing.test.js` (6), `refunds.test.js` (5, mocked gateway) | **Automated/mocked tests pass; live Razorpay NOT TESTED** | Per-payment `Refund` records, gateway-or-manual mode with required reference, pending lock, webhook settlement/failure, mixed cash + online |
| Razorpay online order/verify/webhook | `payments.test.js` (4), `refunds.test.js` (5) with mocked gateway | **Automated/mocked tests pass; live gateway NOT TESTED** | Full server-computed balance, one open order per invoice + TTL, scoped idempotency, captured-only credit, `authorized` pending, refund webhooks, signature revalidation on verify replay |
| Notifications: in-app, Socket.IO, email, push | `reminders.test.js` (8), `workflow.test.js` socket test | **Automated tests pass; SMTP/Web Push delivery NOT TESTED** | Atomic claims, exponential-backoff retries, stale-claim release, paged backfill, expired missed reminders; in-process single-instance worker |
| AI chat, appointment assistant, voice, analytics | `aiChat.test.js` (13), `aiAppointment.test.js` (7), `aiAnalytics.test.js` (16) pass | **Rules-mode and mocked-provider tests pass; real external provider NOT TESTED; browser voice NOT TESTED** | Deterministic `rules` default; external AI requires server opt-in + user consent + redaction; voice UI requires `voice_input` consent and discloses browser/vendor processing |
| Privacy notice, consent, export, erasure, correction | `hardening.test.js` SC-015 (2 tests), `auth.test.js` consent tests | **Automated tests pass; legal sign-off pending** | Notice/grievance/DPO/retention values are defaults pending qualified Indian counsel; not a compliance certification |
| Admin: organizations, users, audit log, privacy requests | `organizations.test.js` (6), `hardening.test.js` (7), `aiAnalytics.test.js` role tests | **Automated tests pass** | Staff creation/assignment requires approved active org; privacy-request completion runs staff erasure; audit TTL configured |
| Frontend routes, role UX, dashboards, CSP, lazy loading | Production build (3.14 s, no warning) + static review only | **Build PASS; no automated/browser E2E tests** | Entry 129.84 kB (gzip 38.78 kB); fail-closed `RequireApprovedOrg`; new auth/privacy/profile pages compile; runtime behavior NOT VERIFIED in a browser |
| Real external integrations | None executed with real credentials | **NOT TESTED** | Razorpay, external AI provider, SMTP, VAPID push; see D.4 |
| Real browser microphone/speech playback | Not executable in headless CLI | **NOT TESTED** | Only code review, consent UI and build |

### D.4 Explicitly NOT TESTED

| Area | Reason | Evidence available instead |
|---|---|---|
| Razorpay order creation, checkout, capture, refund, webhooks, signature flows against live/sandbox Razorpay | No Razorpay key/secret/webhook secret configured; live payment would move money | Mocked-gateway tests (`payments.test.js`, `refunds.test.js`) cover order TTL/single open order, full-balance amount, scoped idempotency, `captured` vs `authorized`, over-total/refunded rejection, signature revalidation, refund orchestration, `refund.*` webhooks; live sandbox run still required |
| Real external OpenAI-compatible AI provider | AI key empty and `AI_EXTERNAL_OPT_IN=false`; default provider `rules` | Rules-mode tests plus `aiAnalytics.test.js` external AI test with stubbed provider (opt-in + consent + redaction); DPA, provider retention config and cross-border assessment not performed |
| SMTP email delivery (verification, reset, email-change, reminders) | SMTP settings empty | Token flows tested in `auth.test.js`; reminder delivery tested with stubbed transports; real inbox delivery required |
| Web Push / VAPID delivery | VAPID keys empty | Code review and notification tests; push service delivery not exercised |
| Browser microphone recognition and audio playback | No real browser/microphone session; SpeechRecognition behavior is browser/vendor-specific | `useVoice.js` and `AiChat.jsx` consent-prompt/transcript-confirm flow reviewed; build passes |
| Frontend browser E2E flows (production CSP map/logos, cookies/CSRF, lazy routes, org-gate retry, privacy pages) | No frontend test suite or browser automation configured in repo | Production build + static review + backend API tests |
| Load, stress, soak and latency benchmarking (including batched discovery) | No load tooling or production-like dataset in this workspace | Static review; SC-028 now batched in `openSlotsForDoctors`; concurrency covered only at API test level (double booking, waitlist claim) |
| Real SIGTERM drain under slow in-flight requests | Requires a controlled server/proxy environment | Lifecycle state transitions and readiness 503 tested in `hardening.test.js`; drain logic reviewed in `server.js` |
| Backup/restore, monitoring, alerting, TLS/reverse proxy behavior | Environment/infrastructure not provided | Deployment checklist items marked NOT VERIFIED |
| Legal/regulatory compliance certification | Requires qualified Indian counsel and organizational evidence; not an engineering test | Section E.7 identifies obligations; privacy/retention templates now exist but require sign-off |

---

## E. Security Audit Results

### E.1 Authentication and session management

- Passwords are hashed with bcrypt; login uses a dummy hash for unknown emails and a generic failure message, reducing timing/user-enumeration signals.
- **Sessions fixed (SC-017):** browser sign-in sets an HttpOnly, `SameSite=Lax` session cookie (`smartclinic_session` by default; `Secure` outside development/test) and never returns the raw token to browser clients. Tokens are not stored in `localStorage`/`sessionStorage`. Non-browser clients may send `Authorization: Bearer` or opt in to a returned token with `X-Auth-Mode: bearer`. Logout, password reset/change, email change, erasure and deactivation bump `tokenVersion`, disconnect sockets and clear the cookie.
- **CSRF:** cookie-authenticated unsafe methods (`POST`/`PUT`/`PATCH`/`DELETE`) require `Origin`/`Referer` matching `CORS_ORIGINS`, `APP_URL` or the request host; otherwise 403 `CSRF_ORIGIN_MISSING` / `CSRF_ORIGIN_INVALID` / `CSRF_ORIGIN_MISMATCH`. Bearer-authenticated requests are not subject to the origin check. Disallowed CORS origins receive no `Access-Control-Allow-Origin`. Covered by `auth.test.js`; real-browser cookie behavior was **not** exercised.
- **Account recovery fixed (SC-018):** email verification/resend, forgot/reset password, authenticated email change and email-change verification; random tokens stored hashed, single-use and time-limited; generic responses prevent enumeration; links use `APP_URL`; frontend routes `/forgot-password`, `/reset-password`, `/verify-email`, `/verify-email-change` added. Real email delivery requires SMTP and is **NOT TESTED**.
- Rate limiting exists for API/auth/AI routes and is skipped only when `NODE_ENV=test`; limiter state is in-memory, so `INSTANCE_COUNT > 1` fails startup (SC-013).
- Not implemented (not required by this audit): MFA, refresh-token rotation, or external identity providers.

### E.2 Authorization and tenant isolation

- **Fixed:** SC-001 (critical cross-org patient history/prescription access — now scoped to the doctor's own approved organization plus an active care relationship; unauthorized prescription IDs 404; denied probes audited), SC-007 (approval enforced for every organization-bound role and staff assignment), SC-021 (doctor availability follows approved/visibility policy), SC-022 (payment idempotency scoped to clinic/invoice/key), SC-024 (UI guard fails closed). Regression tests are listed in each issue entry and Section D.
- **Positive controls retained/added:** centralized `requireApprovedOrg`/`requireClinicStaff` guards; AI analytics resolves `org_admin` to own organization and allows cross-org only for platform `admin`; `activeDoctor` requires active doctor and active/approved clinic; public discovery filters approved/active organizations; AI pending actions are held server-side with token/expiry and never trusted from the client; admin privacy-request routes are platform-admin only.
- **Deliberate scope note:** no cross-organization patient-record sharing or break-glass workflow was implemented. Doctors see only records tied to their own organization's active care relationship; patients retain full access to their own history. If cross-organization sharing is later required, it needs an explicit patient-consented or separately authorized audited design. `admin`, `org_admin` and reception still cannot read clinical records.

### E.3 Injection, XSS, CSRF, URL handling and SSRF

- No `dangerouslySetInnerHTML`, raw `innerHTML`, `eval`, `new Function`, `document.write` or `window.open` patterns were found in frontend source searches. React escapes rendered values and map popups use `textContent`.
- **Website/logo handling fixed (SC-016, SC-008):** `website` must be a valid `https://` URL without credentials; frontend renders website anchors only for `^https://` with `rel="noreferrer noopener"`. Logos accept a bounded `https://` link (browser display only) or bounded inline PNG/JPEG data URL (`http:` and SVG rejected); the server never fetches remote logo URLs and validates magic bytes when decoding inline data for PDFs.
- **CSP fixed (SC-014):** explicit environment-aware Helmet policy — `default-src 'self'`, `script-src 'self'` (no `unsafe-eval`/inline), `style-src 'self' 'unsafe-inline'` plus Google Fonts, `font-src 'self'` plus Google Fonts/data, `img-src 'self' data: blob: https://*.tile.openstreetmap.org https:`, `connect-src` self + `CORS_ORIGINS` (+ ws/wss), `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, `upgrade-insecure-requests` only in production; `X-Content-Type-Options: nosniff` via Helmet. Header content is asserted in `hardening.test.js`; rendering in a real browser is **NOT TESTED**.
- **SSRF removed (SC-008):** PDF generation performs no outbound HTTP fetch.
- CSRF protection is via Origin/Referer checks on cookie-authenticated mutations (see E.1). CORS uses the explicit `CORS_ORIGINS` allowlist with credentials; trust-proxy settings remain environment-dependent and were not tested behind a real proxy.
- `/api` responses set `Cache-Control: no-store`, appropriate for health data.
- `express.json` limit is 512 kB with raw body retained for Razorpay webhook HMAC verification; no rate-limit bypass in production mode was observed.
- Residual privacy consideration: Google Fonts CSS/fonts and OpenStreetMap tile requests are third-party browser requests when those features are used; this is disclosed as a vendor/DPA mapping item (E.7).

### E.4 Secrets and configuration

- `.env` remains ignored; local `backend/.env` holds development values only (SMTP, Razorpay, VAPID and AI keys empty; `AI_PROVIDER=rules`; `AI_EXTERNAL_OPT_IN=false`; `APP_URL=http://localhost:5173`). These must never be reused as production secrets.
- **Frontend env split fixed (SC-023):** `frontend/.env` was removed; `.env.development` holds the dev API URL and dev-only demo password; `vite build` does not load it. Production defaults to same-origin relative URLs; optional `VITE_API_URL` must match `^https?://`. Demo login helpers are gated behind `import.meta.env.DEV` and no literal password remains in source.
- Built bundle scan: 0 hits for demo password, `localhost:4000`, `smartclinic.test`, `VITE_DEMO_PASSWORD`, `JWT_SECRET`, `mongodb://`, `razorpay_secret`, `api.openai.com`.
- Both backend and frontend dependency audits now report **0 vulnerabilities** (`npm audit --omit=dev` and full audit), with React Router 7.18.8. 
- `.gitignore` excludes node_modules/.env/dist/coverage; the workspace is **not a git repository**, so commit provenance, CI clean builds and automated release gates are still unavailable. Stray report and stale `frontend/dist` were removed (SC-027).

### E.5 Payment and financial controls

- **Fixed in code and tested with a mocked gateway (SC-002 to SC-005, SC-022):**
  - Refunds create one `Refund` record per captured/manual payment. Gateway refunds call `razorpayService.refundPayment` once with notes identifying our refund, stay `pending` until the `refund.processed` webhook, fail on `refund.failed` or definite gateway rejection, and stay pending on `GATEWAY_UNREACHABLE` for webhook reconciliation. Manual refunds require an external `reference` and are recorded through `applyRefundProcessed`. A pending refund locks the invoice against payments/new orders. Webhooks handle `payment.captured`, `payment.authorized` (no credit), `payment.failed`, `refund.processed`, `refund.failed`.
  - Only `captured` (or manual `success`) payments credit an invoice; `authorized` is a non-settling hold (`verify` returns 202 `{ verified: false, pendingCapture: true }`). Captures on refunded/closed invoices and captures that would exceed the invoice total are rejected; the invoice cannot be resurrected/overpaid. Amounts and status are computed server-side; orders always charge the full balance; at most one open order per invoice with TTL; idempotency keys are scoped to `{clinic, invoice, key}`; verify revalidates the HMAC signature before any replay response.
  - Refund/manual audit actions: `refund.gateway_requested`, `refund.processed`, `refund.failed`, `invoice.refund_recorded`, `invoice.refunded`.
- **Still required before production:** Razorpay sandbox/live end-to-end verification (checkout, capture, refund, webhooks, failure/reconciliation), a reconciliation/ops process for refunds initiated outside the app or stuck pending, and a product decision on partial refunds (current endpoint refunds the invoice's payments in full). No real money movement, refunds or gateway calls were executed; all gateway tests use a mock.
- Positive controls retained: raw-body webhook signature verification; explicit refund state machine; invoice totals/payment invariants tested in `refunds.test.js` and `payments.test.js`.

### E.6 Privacy, AI and operational logging

- **Audit/retention fixed (SC-010):** audit entries capture auth, access denials, consultation amendments, payments/refunds and privacy actions with identifiers and field names only (no clinical content or raw AI question text). Configurable TTL indexes added for `AiConversation` (90 days default), `AuditLog` (1825 days), `Notification` (365 days) and `AuthToken` (2 days); `0` disables a TTL but then requires an external archival/erasure process. Legal-hold-aware exceptions and pre-expiry archival export are not implemented — configure TTLs per counsel's retention schedule.
- **External AI controls fixed (SC-009):** `rules` remains the default. External provider calls require `AI_EXTERNAL_OPT_IN=true` + provider + API key **and** active per-user `external_ai` consent for the current privacy notice version; text is redacted (URLs, emails, 12-digit IDs, 10+ digit numbers, phone-like strings) before outbound calls; `GET /api/ai/config` and the public privacy notice expose the actual external-processing state. Real provider calls, provider zero-retention settings, DPA and cross-border review remain **NOT TESTED / open**.
- **Voice privacy fixed (SC-026):** inaccurate "never leaves device"/"no audio uploaded" claims removed. The UI discloses that browser speech recognition may be cloud-processed by the browser vendor and requires explicit `voice_input` consent for the current notice version before opening the microphone, with typing as the equivalent fallback and transcript review before sending. Real browser/microphone behavior is **NOT TESTED**.
- **Privacy workflows added (SC-015):** versioned notice covering purposes (`account_and_care`, `ai_assistant`, `voice_input`, `external_ai`), retention and rights; consent recording/withdrawal; data export (creates a completed `export` request and returns the bundle); correction/erasure/consent-withdrawal requests; admin completion of staff erasure; immediate patient self-erasure with pseudonymous retention of required clinical/financial records; grievance/DPO/notice configuration via env. These are engineering workflows with draft policy defaults — **not a compliance certification**; notice wording, grievance/DPO details, retention schedule, breach-response runbook and vendor DPAs require qualified Indian counsel sign-off.
- No obvious logging of passwords/tokens was identified in the reviewed code; a dedicated production logging/redaction review and monitoring setup were not executed and remain deployment checks.

### E.7 Healthcare privacy and data-protection requirements for the intended deployment country (India)

> **Professional legal verification required.** The following is an engineering gap analysis, not legal advice or a certification. Confirm applicability and exact obligations with qualified Indian healthcare/technology counsel before handling real patient data.

For an India-targeted deployment, the following frameworks and obligations are likely relevant (subject to counsel confirmation, business model, patient locations and whether the product is used by clinical establishments vs. direct-to-patient):

- **Digital Personal Data Protection Act, 2023 (DPDP Act)** and implementing rules as notified: notice and consent (or other lawful basis), purpose limitation, data minimisation, accuracy, storage limitation/erasure, security safeguards, breach notification, grievance redressal, children's data protections, and conditions for cross-border transfers. Some obligations depend on whether the entity is notified as a Significant Data Fiduciary and on the latest rules. The gaps in SC-009, SC-010, SC-015 and SC-026 directly affect readiness.
- **Information Technology Act, 2000 and SPDI Rules, 2011** (as applicable): health information is sensitive personal data; consent, purpose limitation, reasonable security practices, grievance officer, no disclosure to third parties without consent (with permitted exceptions), and reasonable retention. Verify whether the operator is a body corporate/intermediary and how rules apply.
- **Medical records and telemedicine/clinical establishment requirements:** applicable National Medical Commission/Indian Medical Council regulations on medical-record maintenance and telemedicine practice, Clinical Establishments (Registration and Regulation) Act and state rules where applicable, and e-prescription/record-retention requirements. Retention periods must be reconciled with DPDP erasure principles and accounting/tax record requirements — counsel should set the schedule.
- **Cross-border transfer/third-party processors:** use of Razorpay, external AI providers, SMTP, browser speech-recognition vendors and OSM map tiles may involve third-party or cross-border processing. Map DPAs, subprocessors, locations, retention, security, breach terms and patient notice; configure provider data controls where available.
- **Other regimes if applicable:** if serving patients in the EU/UK, GDPR/UK GDPR may apply; if serving US patients or covered entities, HIPAA/BAA requirements may apply. Those were not assessed and must not be assumed covered.
- **Certification status:** No evidence or claim is made of HIPAA, GDPR, ISO 27001, SOC 2, DPDP, ABDM or any other certification/compliance. No ABDM integration was observed.

**Minimum legal/operational artifacts before real patient data:** approved privacy notice and consent records, purpose-specific data-flow map, DPA/vendor register, retention/erasure policy, grievance/DPO contact, breach-response runbook, access-review procedure and staff training/confidentiality controls. Each requires counsel/owner sign-off; this audit did not verify them.

**Status after remediation (28 December 2026):** the application now provides engineering mechanisms for a versioned privacy notice, purpose consents/withdrawals, export, correction/erasure requests, self-erasure, grievance/DPO env configuration and configurable retention TTLs (SC-010, SC-015, SC-009, SC-026). However, the notice wording, grievance/DPO contact values and retention periods are **draft defaults**, no artifact above has been reviewed or approved by qualified counsel, and no compliance or certification claim is made. The external processors used (Razorpay, any external AI provider, SMTP, Web Push, browser speech-recognition vendors, OSM tiles, Google Fonts) still require a vendor/DPA register and cross-border assessment where applicable.

---

## F. Performance Findings

**Original findings (27 December 2026):** single main JS chunk 680.97 kB (gzip 179.23 kB) with Vite's >500 kB warning (SC-025); sequential `await openSlots` per matching doctor before pagination when a date filter was supplied (SC-028); in-memory rate limiting/Socket.IO limiting horizontal scaling (SC-013); remote PDF logo fetching (SC-008); fixed 500-item reminder backfill and no retries (SC-011); no load/performance evidence.

**After remediation (28 December 2026):**

1. **Frontend bundle (SC-025) — materially improved:** every signed-in page is now `React.lazy` behind `Suspense`; only Login/RegisterOrganization are eager. Temporary production build: entry `index-BnmHBDb7.js` **129.84 kB (gzip 38.78 kB)** (down from 680.97 kB / 179.23 kB), `react-*.js` 181.32 kB (gzip 59.83 kB), `realtime-*.js` 42.12 kB, CSS 263.25 kB (gzip 47.83 kB), plus on-demand route chunks (largest lazy chunk `Nearby` 168.23 kB (gzip 49.21 kB) because of Leaflet). **No chunk-size warning.** CSS is still a single ~257 kB file; Lighthouse/mobile throttled measurements were **not** rerun, so real-user improvement is **NOT VERIFIED**.
2. **Discovery date filter (SC-028) — code improved, unmeasured:** availability is computed through batched `openSlotsForDoctors` in `availabilityService.js` before sorting/pagination, replacing per-doctor sequential awaits. No benchmark or p95 latency measurement exists; results are still computed for all matching doctors before pagination (not only for the current page), so large networks need a benchmark and possibly further narrowing.
3. **Single-process runtime (SC-013) — enforced and documented:** in-memory rate limits and Socket.IO rooms mean horizontal scaling is unsupported; `INSTANCE_COUNT > 1` fails startup and the README documents the single-instance assumption. A shared rate-limit store/Socket.IO adapter (e.g. Redis) is not implemented.
4. **PDF/logo latency (SC-008) — removed remote fetch:** PDFs render bounded inline logos decoded locally (no network call, no timeout risk); oversized inline images are rejected by validation.
5. **Notification/reminder jobs (SC-011) — improved:** paged backfill (`REMINDER_BACKFILL_BATCH`), atomic claims with stale-lease release, exponential backoff up to `REMINDER_MAX_ATTEMPTS`, and expiry of missed reminders are implemented and tested. The worker still runs inside the API process; there is no external durable queue, throughput metrics or alerting.
6. **No load/performance test evidence (unchanged):** no k6/Artillery/JMeter/Lighthouse run, soak test or production-like multi-organization dataset is part of the project. Performance is **NOT VERIFIED** under production load, slow networks or large data; this remains a pre-production gate.
7. **Positive observations retained:** API responses are `no-store` for sensitive data; pagination and model indexes exist; manual vendor chunking separates React and realtime code; AI rules mode is deterministic and local; CSP is explicit without `unsafe-eval`; batched slot computation reduces query count for date-filtered discovery.

---

## G. Deployment Checklist

Status legend: **PASS** = verified in this audit; **FAIL** = blocker/defect confirmed; **PARTIAL** = some evidence, gaps remain; **NOT VERIFIED** = not tested or infrastructure-dependent; **ACTION** = must be completed before release.

| # | Gate / item | Status | Evidence / required action |
|---:|---|---|---|
| 1 | Read-only audit integrity | **PASS (original audit)** | No application files changed during the 27 Dec audit; remediation changes are separately logged in this report and backed up outside the project |
| 2 | Backend automated tests | **PASS** | 111/111 pass, exit 0 (TAP saved in temp); includes new `hardening.test.js` (7), `refunds.test.js` (5), `timezone.test.js` (3), expanded auth (7), authorization (6), reminders (8), aiAnalytics (16); retain in CI |
| 3 | Frontend automated tests | **FAIL — ACTION** | No frontend test script/suite; browser E2E for routes, auth/cookie/CSRF, payment UI, privacy pages, CSP, lazy loading and voice is still required |
| 4 | Frontend production build | **PASS** | Temp build succeeded in 3.14 s, 66 output files, no chunk-size warning; entry 129.84 kB (gzip 38.78 kB) |
| 5 | Backend production dependency audit | **PASS** | 0 vulnerabilities (`npm audit --omit=dev` and full audit) |
| 6 | Frontend production dependency audit | **PASS** | 0 vulnerabilities after React Router 7.18.8 upgrade (`npm audit --omit=dev` and full audit exit 0) |
| 7 | Cross-organization patient isolation | **PASS (automated)** | SC-001 fixed; negative tests in `authorization.test.js`; denied probes audited; prescriptions 404. No cross-org sharing/break-glass workflow exists by design; demo-account live retest not rerun |
| 8 | Organization approval enforcement | **PASS** | SC-007 fixed; pending/rejected orgs blocked for all organization-bound roles and staff assignment (`hardening.test.js`) |
| 9 | Payment/refund correctness and reconciliation | **PARTIAL — NOT VERIFIED LIVE** | SC-002–SC-005, SC-022 fixed and mocked-tested; Razorpay sandbox/live verification, reconciliation/ops process for external or stuck refunds, and partial-refund product decision still required |
| 10 | Privacy/consent/data-subject rights & retention | **PARTIAL — LEGAL SIGN-OFF REQUIRED** | SC-009, SC-010, SC-015, SC-026 engineering controls and tests exist; notice text, grievance/DPO values, retention schedule, vendor DPAs and breach runbook need qualified Indian counsel sign-off; no compliance certification |
| 11 | SSRF/input validation | **PASS** | SC-008 fixed (inline bounded PNG/JPEG decode with magic bytes; no remote fetch); SC-016 fixed (https-only website/logo validation, frontend `safeWebsite`/`LOGO_RE`); tests in `hardening.test.js` |
| 12 | Production CSP compatibility | **PARTIAL — HEADER VERIFIED, BROWSER NOT TESTED** | SC-014 explicit CSP asserted in `hardening.test.js`; real-browser rendering of OSM map, logos, fonts and routes in Express-served production mode not executed |
| 13 | Secrets hygiene | **PASS (dev env) — ACTION (production)** | `.env` ignored; bundle scan 0 hits for demo password/localhost/test domains/secrets; dev demo password only in `.env.development` and dev-gated UI. Production secrets/env values still must be provisioned and validated |
| 14 | Release artifact cleanliness | **PASS (repo) — ACTION (CI)** | Stray Lighthouse report and `frontend/dist` removed; no build artifacts in project. Reproducible clean build in CI is still missing |
| 15 | Real external integrations (Razorpay, AI, SMTP, VAPID) | **NOT VERIFIED** | No credentials; mocked/stubbed tests only; sandbox/contract tests required before production; see D.4 |
| 16 | Voice/browser behavior | **NOT VERIFIED** | SC-026 privacy claim and consent prompt fixed in code/docs; real browser/microphone test not performed |
| 17 | Reminder/waitlist job reliability | **PASS (in-process)** | Retry/backoff/lease, paged backfill, missed-reminder expiry and timezone-aware waitlist expiry tested; no external durable queue or alerting (documented single-instance limit) |
| 18 | Graceful shutdown/readiness/scaling | **PARTIAL** | SC-013/SC-019 drain logic, liveness/readiness split tested at state level; real SIGTERM-under-load test not executed; `INSTANCE_COUNT > 1` fails startup, single instance documented; no shared limiter/Socket.IO adapter |
| 19 | Security headers/TLS/proxy | **PARTIAL** | Explicit CSP, Helmet headers and `no-store` verified by tests/inspection; HTTPS/HSTS, reverse proxy, trust-proxy and real client IP/rate-limit behavior not verified |
| 20 | Backups, restore, monitoring, alerting, log redaction | **NOT VERIFIED** | No infrastructure evidence; pre-launch backup/restore drill, monitoring, alerting and PHI-safe logging review required |
| 21 | Seed/demo safety | **PASS (guard)** | `seed.js` refuses production and requires `SEED_PASSWORD`; demo UI is dev-only; production bundle contains no demo password/emails; still never run seed in production |
| 22 | Version control/release provenance | **FAIL — ACTION** | Workspace is not a git repository; no commit/tag/build attestation, no CI pipeline; initialize VCS and reproducible CI build before release |
| 23 | Environment configuration validation | **PASS (code) — ACTION (deployment)** | `backend/.env.example` documents all groups; frontend defaults to same-origin and validates `VITE_API_URL` as `http(s)`; production values (NODE_ENV, JWT secret, Mongo URI, CORS_ORIGINS, APP_URL, cookie name/secure, `AI_EXTERNAL_OPT_IN=false`, no demo seed) must be set securely at deploy |
| 24 | Database migrations/indexes/backup restore | **PARTIAL / NOT VERIFIED** | New TTL, unique partial and order-expiry indexes are declared in models and tested where applicable; no migration tooling or restore test performed |
| 25 | Load/penetration test and accessibility review | **NOT VERIFIED** | No load/soak benchmark, formal pen-test or accessibility audit; SC-025/SC-028 improvements are not measured under production-like load |

---

## H. Final Deployment Decision

**NOT READY FOR PRODUCTION WITH REAL PATIENT DATA — REMEDIATED FOR CONTROLLED STAGING / TEST DATA ONLY**

**Remediation result (28 December 2026):** all 30 findings (SC-001 to SC-030) were addressed in source, tests or documentation, and the previously failing gates (backend tests, dependency audits, production bundle content, stale artifacts) now pass as documented in Section D and Section G. No issue is left with its original defect present in the code or documentation.

**Why this is still not a production approval:**

1. **External money and message paths are only mock-tested.** Razorpay refund/capture/order/webhook behavior, SMTP delivery of verification/reset/email-change links and Web Push are **NOT TESTED** against live services because no credentials exist in this workspace. A Razorpay sandbox run (order → capture → refund → `refund.processed`/`refund.failed`, duplicate/replayed webhooks, reconciliation of stuck-pending refunds) and real SMTP/Web Push checks are mandatory before real patients or payments. Partial-refund behavior and reconciliation of refunds initiated outside the app remain product/ops decisions.
2. **Frontend behavior is not automatically or browser-verified.** There is still no frontend test suite. The production build compiles and its bundle is clean, but production-CSP rendering of the OpenStreetMap map/logos, HttpOnly cookie + Origin/CSRF flows in a real browser, lazy-route loading, `RequireApprovedOrg` error/retry handling, the new auth/privacy/profile pages and microphone/voice consent behavior were not executed in a browser. Automated route/UI tests plus a browser smoke pass (including Express-served single-origin mode) are required.
3. **Legal/privacy sign-off is outstanding.** The privacy notice, consent purposes, retention TTLs and grievance/DPO values are engineering defaults drafted for review; qualified Indian counsel must approve them, the retention/erasure schedule, the breach-response runbook and vendor DPAs (Razorpay, any external AI provider, SMTP, Web Push, browser speech vendors, OSM tiles, Google Fonts). No DPDP/SPDI/ABDM/HIPAA/GDPR certification or compliance claim is made. External AI, if ever enabled, additionally needs provider zero-retention/no-training configuration, a DPA and a cross-border assessment.
4. **Operational evidence is missing.** No load/soak benchmark (including the batched discovery path), no real SIGTERM drain test under slow traffic (the drain logic and readiness states are unit-tested), no penetration test, no accessibility audit, no backup/restore drill, no monitoring/alerting, no log-redaction review, and no TLS/reverse-proxy validation. Multi-instance operation is unsupported and explicitly blocked (`INSTANCE_COUNT > 1` fails startup).
5. **Release provenance is incomplete.** The workspace is not a git repository and has no CI pipeline; production builds and artifact scans must be reproduced in a clean CI environment with managed secrets and production environment values. 

**What is acceptable now:** controlled staging or pilot use with **synthetic/test data only**, with external integrations either disabled (AI `rules` default and `AI_EXTERNAL_OPT_IN=false`; Razorpay keys unset; SMTP/VAPID unset) or exercised only against vendor sandboxes, and with the owner explicitly accepting the open items above.

**Conditions to move to production with real patient data:**

1. Razorpay sandbox-to-live verification of orders, capture vs `authorized`, refunds, `refund.*` webhooks, failure/reconciliation and partial-refund policy; SMTP and Web Push real-delivery tests; external AI left disabled unless DPA/provider controls are approved and tested.
2. Frontend automated tests (auth, billing/refund UI, privacy, routing) and browser E2E in production single-origin mode: CSP (map/logo/fonts), cookies + CSRF rejection, lazy loading, org-gate error/retry, voice consent.
3. Qualified Indian counsel sign-off on privacy notice, consents, retention schedule, grievance/DPO contacts, vendor DPAs, cross-border processing and breach-response runbook; operational owner sign-off on access reviews and staff training.
4. Load/soak benchmark (including discovery date filter), penetration test and remediation, accessibility audit, real SIGTERM drain test, backup/restore drill, monitoring/alerting and PHI-safe logging review, TLS/reverse-proxy verification.
5. Version control with clean CI builds, artifact scan, managed production secrets/environment validation, and a re-run of the full test/audit/build/scan gates on the release commit.

---

## Prioritized Correction Plan

> **Status (28 December 2026):** the user authorized all fixes. Every P0, P1 and P2 item below was implemented in code, tests or documentation on 28 December 2026; residual acceptance work is recorded in the Status column and in Section H. The original acceptance criteria are retained for traceability. Backups of pre-change source are under `C:\Users\Lenovo\AppData\Local\Temp\opencode\smartclinic-backup-*`.

### P0 — Must fix before any staging with realistic data or any production consideration

| Priority | Issue(s) | Correction | Status / residual acceptance work |
|---:|---|---|---|
| P0-1 | SC-001 | Rework `assertCanReadHistory` and prescription/PDF access to scope by requesting organization, active care relationship and explicit patient consent for cross-org sharing; enforce approved/active org; audit break-glass access | **Implemented & automated-tested.** Doctor access limited to own approved organization + active care relationship (`checked_in`/`in_progress`/`completed` or past `booked`); prescription reads/PDFs follow same rule, unauthorized ids 404; `access.history_denied`/`access.prescription_denied` audited. Tests: `authorization.test.js` (6/6) cover future-only booking 403, same-org non-treating doctor 403, cross-org 403/404, patient self 200, audit assertion. **Not added:** cross-org patient-consented sharing or break-glass workflow (deliberate deny-by-default); live demo-account retest not rerun. |
| P0-2 | SC-002 | Implement real Razorpay refund orchestration + refund webhook or relabel as manual recording with external reference; cancel open gateway orders; state pending/processing/completed/failed | **Implemented & mock-tested.** `Refund` records per payment; gateway calls `refundPayment` once with refund notes, stays pending until `refund.processed`, fails on `refund.failed`/definite rejection, remains pending on `GATEWAY_UNREACHABLE`; manual requires `reference`; pending refund locks invoice; `refund.processed`/`refund.failed` webhooks handled. Tests: `refunds.test.js` (5/5). **Residual:** Razorpay sandbox/live verification and ops reconciliation process not executed. |
| P0-3 | SC-003, SC-004, SC-005 | Enforce invoice/payment state machine atomically: server-computed amount, one active order per invoice, balance reservation, reject refunded/closed/over-total confirmations, accept only `captured` (or explicitly capture authorized) | **Implemented & mock-tested.** Server charges full `balanceDue` (mismatch 400); one open order per invoice with TTL; `{clinic,invoice,key}` idempotency; captures on refunded/closed invoices and over-total captures rejected; `authorized` stays a non-crediting hold (`pendingCapture: true`); only `captured`/manual success credits. Tests: `refunds.test.js` and `payments.test.js`. **Residual:** Razorpay sandbox capture/concurrency test not executed. |
| P0-4 | SC-006 | Plan and execute patched React Router upgrade; run build and route tests; rerun audit | **Implemented.** React Router 6.30.6 → 7.18.8 (declarative APIs only); `npm audit --omit=dev` and full audit exit 0; build passes. **Residual:** browser route smoke tests not run (no frontend test suite). |
| P0-5 | SC-008 | Remove server-side arbitrary URL fetch; use uploaded assets or strict allowlist + private-IP/redirect/port/size/content validation | **Implemented & tested.** Remote fetch removed; `decodeInlineLogo` accepts only bounded inline PNG/JPEG base64 with magic-byte validation; org schema allows https logo link (browser display only) or bounded inline PNG/JPEG. Tests: `hardening.test.js` SC-008; `prescriptions.test.js` PDF test. |
| P0-6 | SC-014 | Define production CSP with explicit map/logo sources or same-origin proxying; browser-test Express-served build | **Implemented & header-tested; browser test outstanding.** Explicit environment-aware CSP (OSM tiles, Google Fonts, https images, `connect-src` self+CORS origins, scripts self-only, `frame-ancestors 'none'`, no object/base/form escapes). Test: `hardening.test.js` SC-014. **Residual:** production-mode browser test for map tiles/logos/CSP console violations not executed. |
| P0-7 | SC-007 | Enforce approved org centrally for receptionist/doctor/org_admin and staff assign/create; add role × approval matrix tests | **Implemented & tested.** `requireApprovedOrg`/`requireClinicStaff` enforce approval for every organization-bound role; staff creation/assignment requires approved active org. Test: `hardening.test.js` SC-007 (pending + rejected orgs across org_admin/receptionist/doctor/admin paths). |

### P1 — Required before production (privacy, reliability, release hygiene)

| Priority | Issue(s) | Correction | Status / residual acceptance work |
|---:|---|---|---|
| P1-1 | SC-009, SC-010 | Keep rules default; gate external provider behind explicit opt-in, notice/consent/DPA, minimization; add TTL/retention jobs and config | **Engineering controls implemented; legal/DPA sign-off outstanding.** External AI needs `AI_EXTERNAL_OPT_IN=true` + provider + key + per-user `external_ai` consent; identifiers redacted; config/notice disclose state. TTL indexes added for AI conversations, audit logs, notifications, auth tokens via env, with `hardening.test.js` coverage and external-AI test in `aiAnalytics.test.js`. **Residual:** provider/DPA/zero-retention/cross-border review and signed-off retention schedule; real provider NOT TESTED. |
| P1-2 | SC-011, SC-012 | Durable retry/outbox, pagination, missed-reminder recovery/alerting; timezone-accurate waitlist expiry | **Implemented in-process; tested.** Atomic claims/leases, exponential backoff, `REMINDER_MAX_ATTEMPTS`, paged backfill, missed-start expiry, IANA/clinic-local waitlist expiry. Tests: `reminders.test.js` (8/8), `timezone.test.js` (waitlist UTC+14 vs UTC−12). **Residual:** no external durable queue/worker process, dashboards or alerting; single-instance constraint enforced/documented. |
| P1-3 | SC-013, SC-019 | Graceful HTTP drain; separate liveness/readiness with Mongo ping; shared limiter/socket adapter or enforced single-instance with documentation | **Drain/readiness implemented & state-tested; single-instance enforced.** Lifecycle state machine, 1 s Mongo ping, 503 `NOT_READY` while draining/down, socket timeout drain up to `SHUTDOWN_TIMEOUT_MS`, `INSTANCE_COUNT>1` fails startup, docs updated. Test: `hardening.test.js` SC-019. **Residual:** real SIGTERM-under-load test not executed; no shared rate-limit/Socket.IO adapter (multi-instance unsupported). |
| P1-4 | SC-015 | Implement/record privacy notice, consent, export/erasure/correction, grievance/DPO contact, retention/breach runbooks; obtain Indian counsel sign-off | **Workflows implemented & tested; counsel sign-off outstanding.** Versioned notice/consents/withdrawals, export, correction/erasure requests, admin completion, patient self-erasure, staff erasure, privacy UI pages, env-configurable grievance/DPO/retention, privacy consent at registration. Tests: `hardening.test.js` SC-015 (×2), `auth.test.js`. **Residual:** legal review of notice/DPA/runbook/retention; no compliance certification. |
| P1-5 | SC-023, SC-027 | Remove demo fallback/login helpers from production; require build env; clean stray report/stale dist; CI clean build | **Implemented & scanned.** `.env` removed; `.env.development` dev-only; production defaults same-origin and validates optional `VITE_API_URL`; demo UI dev-gated; no literal password in source; Lighthouse report and `frontend/dist` removed; bundle scan 0 hits. **Residual:** CI clean build/pipeline not yet established. |
| P1-6 | SC-026, SC-029 | Correct voice privacy claim; update README/API docs; disclose browser processing and external provider data flows | **Implemented; browser test outstanding.** Voice consent notice + `voice_input` consent before microphone, "Type instead", transcript review; root/backend/frontend READMEs and `backend/docs/API.md` reconciled (auth, privacy, AI, voice, refunds, timezone, env, limits, NOT TESTED list). **Residual:** real microphone/browser test. |
| P1-7 | SC-022, SC-016, SC-020, SC-021 | Scope idempotency, validate website/logo scheme, verify signature before replay success, clinical amendment history/uniqueness, availability access policy | **Implemented & tested.** `{clinic,invoice,key}` idempotency index; verify revalidates signature before replay; https-only website + bounded https/inline logo validation; consultation amendments require reason/keep versioned history/audit; one active prescription per consultation (controller + partial unique index); availability visibility policy. Tests: `refunds.test.js`, `payments.test.js`, `hardening.test.js` (website/logo), `prescriptions.test.js` (amendment + duplicate), `hardening.test.js`/`discovery.test.js`/`workflow.test.js` (availability). |

### P2 — Before scaling or enterprise launch

| Priority | Issue(s) | Correction | Status / residual acceptance work |
|---:|---|---|---|
| P2-1 | SC-017, SC-018, SC-024 | Consider HttpOnly cookie/session pattern; add email verification/password reset/email change; fail-closed UI approval guard | **Implemented & backend-tested; browser/SMTP tests outstanding.** HttpOnly `SameSite=Lax` cookie + Origin/CSRF check, bearer opt-in for non-browser clients; verify/resend/forgot/reset/email-change + frontend pages; profile email change; fail-closed `RequireApprovedOrg` with retryable error state. Tests: `auth.test.js` (7/7). **Residual:** real SMTP delivery and browser cookie/CSRF/gate tests. |
| P2-2 | SC-025, SC-028 | Route-level lazy loading; paginate/batch availability computation; measure p95 | **Implemented; measurement outstanding.** All signed-in pages lazy-loaded (entry 129.84 kB gzip 38.78 kB, no warning); batched `openSlotsForDoctors` for date-filtered discovery. **Residual:** Lighthouse/mobile profile and discovery benchmark/p95 not run; availability still computed for all matching doctors before pagination. |
| P2-3 | SC-030 | Move to timezone-aware date handling if serving DST regions | **Implemented & tested.** Optional IANA `timezone` per clinic (new orgs default `Asia/Kolkata`), DST-aware `Intl` helpers with legacy `utcOffsetMinutes` fallback; used for analytics, reminders, waitlist expiry, availability, reports. Tests: `timezone.test.js` (3/3). Historical records are not rewritten on timezone change (documented). |
| P2-4 | All | Add frontend unit/E2E tests, load tests, pen-test, backup/restore drill, monitoring/alerting, log-redaction review, documented single-instance/multi-instance architecture | **Not done — open pre-production gate.** Frontend test suite/browser E2E, load/soak, pen-test, a11y audit, backup/restore drill, monitoring/alerting, log-redaction review and VCS/CI pipeline remain required before production with real patient data (Section H). |

### Suggested sequence — status

1. **Immediately:** freeze deployment; rotate any non-production secrets if shared; do not load real data. *(Done in principle: no deployment or real data was used; no secrets were rotated/printed.)*
2. **P0 privacy first:** SC-001 fixed and regression-tested. *(Done.)*
3. **P0 payments next:** SC-002–SC-005 fixed with payment state-machine/invariant tests and mocked-gateway refund/webhook tests. *(Done; Razorpay sandbox run still required.)*
4. **P0 production:** SC-006, SC-007, SC-008, SC-014. *(Done in code/tests/build; browser CSP smoke still required.)*
5. **P1 compliance, retention, reliability, release hygiene:** engineering work done; **professional legal review for India (and any other target jurisdictions) still required**. *(Done except external sign-offs noted above.)*
6. **Re-audit the diff and rerun gates:** backend 111/111 tests, both npm audits 0, production build clean, bundle scan 0 hits, docs reconciled (28 Dec 2026). **Still to do:** frontend tests, production-mode browser checks and credential-dependent sandbox integration runs.
7. **Final decision:** moved from "NOT READY FOR DEPLOYMENT" to **"REMEDIATED FOR CONTROLLED STAGING ONLY — NOT READY FOR PRODUCTION WITH REAL PATIENT DATA"** pending the Section H conditions (real sandbox integrations, browser/frontend tests, legal sign-off, load/pen-test/backup/ops evidence, VCS/CI).
