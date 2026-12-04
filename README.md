# SFPL TMS - client demo

A single-file, offline demo of the Transport & Fleet Management system for the SFPL vendor evaluation.
It runs entirely in the browser. **There is no server, no database and no network call.** Everything marked
*Demo data - simulated systems* in the amber bar at the top of every screen is simulated.

## Two ways to run it

| | **Offline file** (this section and the ones below) | **Hosted** (branch `hosted-backend`, section further down) |
|---|---|---|
| Server / database | none | Express API + Postgres |
| Sign-in | role switcher only | named accounts, hashed passwords, lockout, audit |
| Data lives | in the browser tab | in the database |

The offline build stays on `master` as the fallback. Nothing in the hosted work changes it.

## Open it

1. Open `dist/index.html` in Chrome or Edge (double-click it, or drag it into the browser). It works from `file://` with the network unplugged.
2. If `dist/` is missing, build it once: `npm install` then `npm run build`. The build produces one self-contained `dist/index.html`.
3. Best at 1366x768 or larger. It has been checked at 1366x768 (laptop/projector) with no horizontal scrolling.

## Role switcher and demo date

- **Viewing as** (top right) switches the signed-in demo user: Dispatcher, Transport Manager (Approver), Accounts / Finance, Workshop Supervisor, System Admin, Vendor. Each role sees only the screens and actions its permissions allow. The sidebar changes with the role.
- **Demo date**: Settings (System Admin) > Demo date > *Apply & re-seed*. It moves "today" so document expiry, attendance, due dates and the AI scan are reproducible on any day. A `DEMO DATE` badge shows in the header while an override is active. Clear the field and apply to return to the real date.
- **Driver app**: the phone on the right is the driver app simulation. Pick a demo driver (PIN `1234`). Use *Show driver app* in the header if you closed it.

## Reset

- **Reset demo data** (header button) restores the seeded data: trips, expenses, documents, stock, offline queue, settings. The demo date and the role are kept.
- **Demo Mode > Reset results** clears only the Pass / Fail marks.
- Reloading the page resets everything, including the Pass / Fail marks. Nothing is stored on disk or in the browser.

## What to look at

| Screen | Purpose |
|---|---|
| **Demo Mode** | The 20 workbook scenarios with exact text and pass criteria, a *Real logic* / *Simulated* tag each, a *Go to screen* button (switches role and screen), a Pass / Fail / Not run selector and a live summary. Results live in memory only. |
| **Requirement Coverage** | All 127 requirement IDs with status (Demonstrated / Partial / Mock-only / Not in demo), where it is shown, and what is simulated or limited. Filter by module and status. Export the Vendor Evaluation Matrix here. |
| **Demo run sheet** | `DEMO-RUN-SHEET.md`: a 30-40 minute order for the 20 scenarios. |

## Vendor Evaluation Matrix export

*Requirement Coverage > Export Vendor Evaluation Matrix (.xlsx)* downloads a workbook with the same four sheets and column layout as the SFPL workbook.

Pre-filled from what the demo supports: Capability Status (a suggestion), Solution Approach / Product Module, Evidence / Demo Reference, Vendor Remarks / Gaps, and the Demo & UAT Checklist Vendor Result and Evidence columns (from your Demo Mode marks; unmarked scenarios export as *Pending*).

**Left blank on purpose**: Development Effort, One-Time Cost, Recurring Cost, Cost Basis, Dependencies, Target Delivery. Rows suggested as *Partially Supported* are highlighted and marked *NEEDS MITIGATION* (mitigation, commercial impact and target date to be entered by the vendor). The demo never suggests *Not Supported*; the vendor decides that.

## Simulated systems

These are simulated; none is connected to a real system:

- **ERP (Oracle)**: DC import, expense posting, reversal and settlement documents. Document numbers and the ERP-503 failure are generated locally.
- **GPS / telematics**: phone positions are chosen by a button; the geo-fence distance check itself is real.
- **FASTag provider** and **fuel-card provider**: seeded statement feeds.
- **HR master** and **Inventory / procurement**: simulated sync events only.
- **Finance / accounts system**: posting statuses are generated locally.
- **Camera / photos / uploaded files**: recorded as file names only; no file content is stored.
- **OCR** (AI-004 / DEMO-18): returns canned sample extractions; the validation gate and correction flow are real.
- **AI expense flags** (AI-002 / DEMO-17): explainable rules, not a trained model. Tank capacities are assumptions.
- **Notifications**: in-app only; no SMS, push or WhatsApp.
- **API gateway** (DEMO-15 / DEMO-16): catalogue, tokens, scopes, retry and webhooks run inside the browser; there is no network endpoint.
- **Mobile app**: a phone-frame web simulation, not a native Android/iOS app. The offline queue is browser memory and is lost on reload.
- **Authentication**: role switcher and a demo PIN; no OTP, device binding or session control.

## Tests

- `npm test` - unit tests (Vitest).
- `npm run build` - typecheck and build.
- `npm run e2e` - Playwright against `dist/index.html` over `file://` with all network requests blocked; fails on any console error. Needs `npm run build` first. The export tests read the .xlsx/.pdf back with Python (`openpyxl`, `pypdf`).

## Hosted version (branch `hosted-backend`)

All module data lives in Postgres; the same business rules run on the server (`server/engine.ts` runs `src/store.ts`), so a change is
checked and saved there whatever the browser sends. The screen keeps a copy, predicts each action locally for speed, and takes the
server's answer as the truth.

### Run it locally (no external service needed)

```
npm install
npm run dev:api                                    # API on :8787 with an in-process Postgres; prints the accounts
VITE_HOSTED=1 npx vite --port 5174                 # PowerShell: $env:VITE_HOSTED='1'; npx vite --port 5174
```

Open http://localhost:5174. Office password `dev-password`, driver PIN `1234` (local defaults only). Present as `neha.kulkarni`
(admin): only the admin account can use the role switcher.

### Environment variables (everything is configured through these; none are committed)

| Variable | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | Postgres connection string. Supabase: the **transaction pooler** (port 6543). |
| `JWT_SECRET` | yes | Random, at least 32 characters. |
| `DEMO_MODE` | demo only | `1` enables demo date, reset and scenario controls. Leave unset anywhere that is not a demo. |
| `COOKIE_SECURE` | no | `0` only for plain-http local use. Default is secure cookies. |
| `SESSION_HOURS`, `MAX_FAILED_LOGINS`, `LOCK_MINUTES`, `BCRYPT_COST` | no | Sign-in tuning (8, 5, 15, 10). |
| `BODY_LIMIT_MB`, `MAX_RESPONSE_BYTES`, `REQUEST_TIMEOUT_MS` | no | Guards that keep requests inside Vercel Hobby limits (4 MB, 4 000 000 bytes, 25 s). |
| `DEMO_TZ` | no | Time zone for "today" and times on the server (default `Asia/Kolkata`). |

### Hosting limits it is built for (Vercel Hobby + Supabase Free)

- One serverless function for the whole API (Hobby allows 12 per deployment). `npm run build:vercel` fails if a limit would be broken: function count, duration, bundle size.
- Request bodies are refused above 4 MB and responses above ~4 MB with a clear error, before the platform's 4.5 MB cap.
- Each request answers within 25 s or returns a 504 of its own, under the function's 30 s.
- A daily keep-alive request to `/api/health` is configured in the build output. It helps keep a free Supabase project from pausing. **It is not a guarantee.**

### Before a meeting

1. **Check in the Supabase dashboard that the project is Active.** A free project pauses after about a week without activity and then needs restoring; do this before, not during, the meeting.
2. Run `BASE_URL=https://<your-app> npm run warmup` a few minutes before. It wakes the function and the database.
3. Press **Reset demo data** (admin) for a known starting state.

### Checks

`npx tsc --noEmit`, `npx vitest run` (unit and API tests), `npm run e2e` (offline scenarios), and against a running hosted app
`npm run e2e:hosted` (the 20 scenarios plus sign-in tests, signed in as the admin account).

