# SFPL TMS - client demo

A single-file, offline demo of the Transport & Fleet Management system for the SFPL vendor evaluation.
It runs entirely in the browser. **There is no server, no database and no network call.** Everything marked
*Demo data - simulated systems* in the amber bar at the top of every screen is simulated.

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
