# SFPL TMS demo - run sheet (about 36 minutes)

Open `dist/index.html`. Check the amber bar says *Demo data - simulated systems*. Press **Reset demo data** before you start.
Open **Demo Mode** first. For every scenario: click **Go to screen** (it switches to the right role and screen), do the steps, then mark **Pass / Fail** in Demo Mode. At the end, open **Requirement Coverage** and export the Vendor Evaluation Matrix.

Order is grouped by role to keep role switches to a minimum. DEMO-06 and DEMO-07 need the Transport Manager for the approval step.

| # | Min | Scenario | Role | Screen | What to click / show |
|---|---|---|---|---|---|
| 1 | 3 | DEMO-01 | Dispatcher | Trips | Pick a DC with several unloading points, create the trip, allocate an own vehicle and driver. Show a blocked allocation (expired document or overlap). Then show the trip in the driver app on the phone. |
| 2 | 1 | DEMO-02 | Dispatcher | Trips | Same flow with a hired vehicle; show the vendor details kept on the trip. |
| 3 | 2 | DEMO-03 | Dispatcher | Attendance | Mark attendance (geo-fence check), make an office correction, open the audit history. Show a leave/absent driver blocked from allocation. |
| 4 | 3 | DEMO-04 | Dispatcher | Trips + phone | Phone: log in as a demo driver (PIN 1234). Start trip with opening KM, complete each unloading stop with KM/photo, close with final KM. |
| 5 | 3 | DEMO-05 | Dispatcher | Trips + phone | Scenario controls under the phone: **Go offline**, record a stop, then **Go online (auto-sync)**. Show the original event time. Then **Retry duplicate** (suppressed) and **Force sync conflict**; resolve the conflict in the office. Optional: **Simulate network loss mid-sync**, then **Sync / retry now**. |
| 6 | 2 | DEMO-06 | Dispatcher, then Approver | Trips, Approvals | Edit a submitted trip sheet with a reason. Switch role to Transport Manager and approve in the Approvals inbox. Show before/after in the Audit Log. |
| 7 | 1 | DEMO-07 | Dispatcher, then Approver | Trips, Approvals | Request extra KM; approve as Transport Manager; show the variance. |
| 8 | 2 | DEMO-19 | Dispatcher | Expenses + phone | Driver adds an expense on the phone (head, amount, bill photo); try to exceed a head limit. Offline: **Go offline**, add an expense, **Go online (auto-sync)**. Office user enters and edits an expense with a reason. |
| 9 | 3 | DEMO-08 | Accounts | Expenses | Review FASTag and fuel lines, attach evidence, verify, approve, post. Click **Submit duplicate** (blocked). Click **Force ERP failure**, post (fails ERP-503), clear it and retry. Show reconciliation. |
| 10 | 2 | DEMO-20 | Accounts | Expenses | Issue an advance, request settlement, approve, post to ERP. Open Trip cost MIS (group by branch, trip, head). Reverse a posted expense with a reason. |
| 11 | 2 | DEMO-17 | Accounts | AI Assist | Default view shows the clear flags (7 on a fresh seed, including the seeded duplicate fuel entry). Open a flag: rule, source records. Review it with a note. Tick *Show all flags* for the minor ones. |
| 12 | 1 | DEMO-18 | Accounts | AI Assist | Upload the sample fuel bill; show the extraction with confidence, correct a low-confidence field, confirm. Show the global AI switch. |
| 13 | 1 | DEMO-10 | Workshop | Maintenance | Add a maintenance record and an accident record (photo and invoice are file names). |
| 14 | 1 | DEMO-11 | Workshop | Maintenance | Register a tyre by unique number, fit it, move it, open the history. Try a duplicate tyre number (refused). |
| 15 | 2 | DEMO-12 | Workshop | Workshop | Create a job card, issue parts from stock, add labour, close it. |
| 16 | 1 | DEMO-13 | Workshop | Inventory | Stock adjustment and stock clearance with reason and approval. |
| 17 | 1 | DEMO-09 | System Admin | Fleet & Documents | Upload a statutory document, set expiry. Show the allocation block/warn policy in Settings and its effect on allocation. |
| 18 | 2 | DEMO-14 | Transport Manager | Reports | Open a report, apply filters, drill down to trips, export Excel and PDF. |
| 19 | 1 | DEMO-15 | System Admin | Integrations & API | Catalogue and docs, authentication, role/scope permissions, then the sandbox call with a sample trip and expense payload. |
| 20 | 2 | DEMO-16 | System Admin | Integrations & API | Click **Force API failure**, call the API (error), clear it, retry/replay (no duplicate). Show the webhook/event log. |

The minutes add up to 36. To fit 30, drop the optional steps in rows 5 and 11.

## Scenario-control buttons

| Button | Where | Use it for |
|---|---|---|
| **Go offline** / **Go online (auto-sync)** | Under the phone (Scenario controls) | DEMO-05, DEMO-19 |
| **Retry duplicate** | Under the phone | DEMO-05 (duplicate prevention) |
| **Force sync conflict** | Under the phone | DEMO-05 (conflict resolution) |
| **Simulate network loss mid-sync** | Under the phone | DEMO-05 (optional) |
| **Sync / retry now** | Under the phone | DEMO-05, DEMO-19 |
| **Force ERP failure** (click again to clear) | Expenses screen, Accounts role | DEMO-08, DEMO-20 |
| **Force API failure** (click again to clear) | Integrations & API | DEMO-16 |
| **Submit duplicate** | Expenses screen | DEMO-08 |

## Before you present

- Say once, up front: the ERP, GPS, FASTag, fuel-card, OCR and AI parts are simulated. The *Real logic* / *Simulated* tag on each Demo Mode row says exactly which parts.
- The AI default view shows 7 flags on a fresh seed; loading the three sample expenses raises it to 10.
- Pass / Fail marks are in memory only: export the matrix before you reload.
