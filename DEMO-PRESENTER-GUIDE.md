# SFPL TMS demo - presenter guide

Use this with `DEMO-RUN-SHEET.md`. The run sheet says *what to click*. This guide says *what to say*, *what to expect* and *what to avoid*.

## 0. Two ways to run it

**A. Hosted mode, run locally** (branch `hosted-backend`). A real API with a Postgres database behind a sign-in. Deploy steps will be added here once the app is deployed.

> **Status right now (end of Phase 2):** all module data (trips, drivers, vehicles, documents, attendance, expenses, advances, maintenance, tyres, workshop, stock, approvals, notifications, the audit trail, AI flags, API clients and logs) is stored in the database. The same business rules now run on the server, so a change is checked and saved there whatever the browser sends. Say that.
> **Still in the browser, to be moved in later phases:** the phone's offline queue (held in the tab, Phase 3), report and Excel/PDF generation (Phase 6), the simulated ERP/GPS/FASTag/fuel/OCR (they are simulated either way), and the Pass/Fail marks in Demo Mode. Do not claim the offline queue survives a reload yet.

1. In `sfpl-tms-demo`, start the API: `npm run dev:api`. It uses an in-process Postgres seeded with throwaway accounts, so nothing external is needed. It prints the accounts when it starts. Its data is lost when you stop it.
2. In a second terminal, start the web app in hosted mode: `VITE_HOSTED=1 npx vite --port 5174` (on Windows PowerShell: `$env:VITE_HOSTED='1'; npx vite --port 5174`).
3. Open `http://localhost:5174`. Sign in as an office user (password `dev-password` by default):
   `rakesh.meena` (dispatcher), `anita.sharma` (approver), `vikram.joshi` (accounts), `suresh.patil` (workshop), `neha.kulkarni` (admin), `dinesh.rathore` (vendor).
   **Use `neha.kulkarni` (admin) to present.** Only the admin account can use the "Viewing as" role switcher, and it then has exactly that role's permissions. A named role account (for example the dispatcher) is locked to its own role: that is the point of giving each person a named account.
4. Driver app (the phone on the right): sign in with a driver ID and PIN `1234` (default). **Mangilal Rathore is `VND-D12`** (a hired driver). Own drivers use IDs like `EMP-4101`.
5. The role switcher is a demo aid for the admin account. The signed-in bar shows who is really signed in. The audit trail names the role you are acting as.
7. Open the app in two browsers or two tabs: a change made in one appears in the other within a few seconds (the screen checks the server every 4 seconds). Reload any time: the data is on the server, not in the tab. **Reset demo data** (admin only) puts all data back to the seed.
6. Five wrong passwords or PINs lock an account for 15 minutes. An admin can clear every lockout with the demo reset (`POST /api/demo/reset`), which also clears the server audit log.

**B. Offline fallback (the `master` branch, or any build without `VITE_HOSTED`).** One HTML file, no server, no sign-in. Everything below that says "one tab", "reload resets" or "nothing is stored" applies to this mode only. Build it with `npm run build` and open `dist/index.html`. Driver `VND-D12` and PIN `1234` work here too.

## 1. The 2-minute opening (say this before touching anything)

- "This is a working demo of the Transport & Fleet Management system, built against your 20 evaluation scenarios and 127 requirements."
- "The business rules are real: allocation checks, approvals, audit, offline sync, duplicate prevention. The outside systems are simulated: ERP, GPS, FASTag, fuel card, OCR and notifications. Each scenario is tagged *Real logic* or *Simulated* so you can see exactly which."
- "The driver app on the right is a phone simulation in the browser, not a native app."
- "Everything you see is demo data." Then, **offline mode only:** "Nothing is stored, and a reload resets it." In hosted mode, say only what is true at that moment (see the status note in section 0).

Why say this first: it is honest, it stops the "is this connected to our ERP?" question mid-demo, and it makes the rest more credible.

## 2. The story to tell (one thread, not 20 features)

Follow one trip through its life. Each scenario is a step in that story:

1. **Plan:** the ERP raises a delivery challan (DC). The dispatcher turns it into a trip. (DEMO-01, 02)
2. **Allocate:** pick a vehicle and driver. The system blocks unsafe choices: expired documents, overlapping trips, absent drivers. (DEMO-01, 03, 09)
3. **Execute:** the driver runs the trip on the phone, even without network. (DEMO-04, 05)
4. **Control:** changes, extra KM and expenses go through approval, and everything is audited. (DEMO-06, 07, 19)
5. **Settle:** accounts verify, post to the ERP, reconcile and reverse where needed. (DEMO-08, 20)
6. **Protect:** AI flags suspicious expenses; maintenance, tyres, workshop and stock keep vehicles running. (DEMO-17, 18, 10-13)
7. **Report and integrate:** reports, exports and an API for other systems. (DEMO-14, 15, 16)

Say the step name out loud when you switch screens ("now we're at settlement"). It keeps the client oriented through the role switches.

## 3. Setup checklist (10 minutes before)

- [ ] **Offline mode:** open `dist/index.html` in **one browser tab**. Do not open a second tab for the driver app. The office and the phone share data only within one tab. (Hosted mode: follow section 0 instead.)
- [ ] Amber bar says *Demo data - simulated systems*. Press **Reset demo data**.
- [ ] Browser at 1366x768 or larger, zoom 100%, notifications off, bookmarks bar hidden.
- [ ] Phone pill shows **Online**.
- [ ] Do a dry run of rows 1, 4 and 5 of the run sheet, then **Reset demo data** again.
- [ ] Know the logins: driver `VND-D12` (Mangilal Rathore, a hired driver), PIN `1234` (offline mode and the local hosted defaults). In hosted mode you also need an office username and password (section 0).
- [ ] Do **not** reload mid-demo. It wipes everything, including Pass / Fail marks. Export the matrix at the end.
- [ ] Have a backup: screen recording of a full run, or the exported matrix.

## 4. Talking points per scenario

| Scenario | The one-line point | If asked |
|---|---|---|
| DEMO-01 Trip from DC + allocation | "ERP orders become trips in one step, and unsafe allocations are blocked before they happen." | The DC import is simulated; the allocation rules are real. |
| DEMO-02 Hired vehicle | "Own and hired fleets use the same flow. Vendor details stay on the trip." | |
| DEMO-03 Attendance | "Check-in is geo-fenced. Office corrections keep the original and are audited." | GPS positions are picked by a button; the distance check is real. |
| DEMO-04 Driver runs the trip | "Opening KM, each delivery with photo and KM, closing KM, all on the phone." | Photos are stored as file names only. |
| DEMO-05 Offline and sync | "Poor network on highways is normal. Events are saved on the phone with their original time and sync later. Duplicates are suppressed, conflicts go to the office." | It is a browser simulation; a native app would use device storage. |
| DEMO-06 Trip sheet edit | "No silent edits. Every change needs a reason and is shown before and after in the audit log." | |
| DEMO-07 Extra KM | "If a trip runs longer, say for a diversion, **the office** raises an extra-KM request with a reason and supporting details. The approver approves and the allowed KM goes up." | The driver does **not** request it in this demo (see section 6). |
| DEMO-19 Driver expenses | "Head limits are enforced. Offline entries sync once. Over-limit needs a reason and approval." | |
| DEMO-08 FASTag, fuel and ERP posting | "Statement lines are matched, verified, approved and posted. An ERP failure is handled and retried without double posting." | The ERP is simulated; ERP-503 is generated locally. |
| DEMO-20 Advances, settlement, MIS | "Advances reconcile to settlement. Posted entries can only be corrected by reversal, with a reason." | |
| DEMO-17 AI expense flags | "Five explainable rules, not a black box. Each flag shows its reasons and source records." | Rules are hand-written, not a trained model. Tank capacities are assumptions. |
| DEMO-18 Bill OCR | "Extracted fields need validation. A low-confidence field has to be corrected by a person. The original stays viewable." | OCR returns canned samples; the validation gate is real. |
| DEMO-10 to 13 Workshop | "Maintenance, accidents, tyres (unique numbers, positions, lifecycle), job cards with parts from stock, and stock adjustments with approval." | |
| DEMO-09 Documents | "Expired statutory documents can block or warn at allocation, controlled by a setting." | |
| DEMO-14 Reports | "Filter, drill down to trips, export real Excel and PDF." | |
| DEMO-15, 16 API | "Catalogue, scopes, sandbox, retry and replay without duplicates, webhook log." | It runs inside the browser; there is no network endpoint. |

## 5. Likely client questions and honest answers

- **"Is this connected to our ERP?"** No. The ERP is simulated. The integration design (DC in, expense and settlement documents out, idempotency keys, retry) is what the demo shows. A real connection needs your ERP's interface details.
- **"Is this a real mobile app?"** No. It is a phone-sized web simulation. Offline behaviour and sync rules are demonstrated; a native build is a separate step.
- **"Is the AI a real model?"** DEMO-17 uses explainable rules. DEMO-18 OCR returns sample results. The governance screen shows how switches, review and logging would work.
- **"Where is the data stored?"** *Offline mode:* nowhere; it's in browser memory and a reload resets it. *Hosted mode:* sign-in accounts, sessions' source of truth and the sign-in audit log are in a Postgres database; the trip and fleet data moves there in the data-migration phase. Say which phase you are on.
- **"Is login secure?"** *Offline mode:* a role switcher and a PIN only. *Hosted mode:* real accounts with hashed passwords and PINs, signed sessions in secure cookies, lockout after repeated failures, and an audit trail of every sign-in. OTP and device binding are still not built.
- **"What isn't covered?"** Open Requirement Coverage: 63 demonstrated, 45 partial, 11 mock-only and 8 not in the demo, out of 127. Say the numbers plainly. Being upfront about partials is stronger than being caught on them.
- **"What would it cost or take?"** Not in the demo. The export leaves the cost, effort and delivery columns blank for your team to fill in.

If you don't know, say "I'll confirm and come back in writing". Don't improvise on integrations or security.

## 6. Known limits and traps to avoid

- **One tab only (offline mode).** Module data is held in the tab. A second tab or a reload starts from seed data and loses your allocations. If you allocate a driver and then the phone doesn't show the trip, this is the likely cause. (In hosted mode the data is on the server, so a reload or a second tab is safe.) In both modes check the phone is not set to **Go offline**: an offline phone shows the last-synced trips until it reconnects. In hosted mode, events saved while the phone is offline are still held in the tab until the phone syncs, so do not reload while the phone is offline.
- **Seed trips** assigned to drivers have no allocation notification or audit entry, because they were created directly. Show allocation on a fresh trip you create live, so the notification and audit trail appear.
- **Extra KM is office-raised.** If the client asks "how does the driver request it?", answer: "the driver reports the odometer; the dispatcher raises the extension." That is a deliberate choice, and a driver-side request is a small addition if wanted.
- **Don't click "Go offline" and forget it.** The phone then shows a stale trip list until you go online.
- **Pass / Fail marks are in memory.** Export the matrix before closing.
- **Role switches change what's visible.** If something looks missing, check "Viewing as" first.
- **AI flag count:** 7 on a fresh seed, 10 after loading the sample expenses. Don't promise a different number.
- **The click paths in the run sheet have not been walked by hand yet.** Do one full dry run before the real demo.

## 7. Suggested timing

- Full demo: about 36 minutes (run sheet). Add 5 minutes for the opening and 10 for questions.
- Short version (about 20 minutes): DEMO-01, 04, 05, 07, 08, 17, 14, 16. Skip the workshop scenarios and mention them from the coverage screen.

## 8. Closing (2 minutes)

1. Open **Requirement Coverage** and show the status counts and filters.
2. Export the **Vendor Evaluation Matrix** and say it is pre-filled from what you just showed.
3. State what's next: the partial items, the real ERP and GPS integrations, and a native driver app.
