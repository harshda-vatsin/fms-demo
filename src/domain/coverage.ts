// Requirement coverage map (phase e). One entry for every one of the 127 workbook requirement IDs; a unit test fails if any is missing.
// Status meanings (shown on the Coverage screen):
//   demonstrated  the behaviour runs on live demo logic. An external system may be only a simulated data source (stated in the note).
//   partial       demonstrated, but part of the requirement is not built or is limited (stated in the note).
//   mock          shown only as a simulated feed, seeded screen or catalogue entry. No real logic behind it.
//   none          not shown in the demo.
import WB from './workbook.json'

export type CovStatus = 'demonstrated' | 'partial' | 'mock' | 'none'
export interface Requirement { id: string; type: string; module: string; text: string; priority: string }
export interface Cov { status: CovStatus; scenarios: string[]; screen: string; note: string }
export const STATUS_LABEL: Record<CovStatus, string> = { demonstrated: 'Demonstrated', partial: 'Partial', mock: 'Mock-only', none: 'Not in demo' }

export const REQUIREMENTS: Requirement[] = (WB.matrix.rows as string[][]).map(r => ({ id: r[0], type: r[1], module: r[2], text: r[3], priority: r[4] }))

const S: Record<string, CovStatus> = { D: 'demonstrated', P: 'partial', M: 'mock', N: 'none' }
const c = (code: 'D' | 'P' | 'M' | 'N', scenarios: string, screen: string, note: string): Cov => ({ status: S[code], scenarios: scenarios ? scenarios.split(',') : [], screen, note })

export const COVERAGE: Record<string, Cov> = {
  'TRP-001': c('D', 'DEMO-01', '/trips', 'Trip created from an ERP DC (or manually by an authorised user). The DC inbox is seeded sample data; there is no Oracle connection.'),
  'TRP-002': c('D', 'DEMO-01,DEMO-02', '/trips', 'Own and hired vehicles share one workflow; hired trips keep vendor details.'),
  'TRP-003': c('D', 'DEMO-01', '/trips', 'Line-wise stops and the DC sequence are imported unchanged. The DC data itself is seeded.'),
  'TRP-004': c('P', 'DEMO-02', 'Phone app', 'Driver sees only own trips and vehicle. Login is employee/vendor ID plus a demo PIN (1234): no OTP, device binding or lockout.'),
  'TRP-005': c('D', 'DEMO-03', '/attendance', 'Geo-fence distance check and radius are real; the phone GPS position is chosen by a button, not read from a device.'),
  'TRP-006': c('D', 'DEMO-03', '/attendance', 'Present/absent/leave/available/on-trip statuses computed from live data; absent or leave blocks allocation.'),
  'TRP-007': c('D', 'DEMO-03', '/attendance', 'Vehicle availability for the day (available, assigned, workshop, breakdown) on the Vehicles-today tab.'),
  'TRP-008': c('D', 'DEMO-01', '/trips', 'Allocation enforces document validity, availability and overlap rules.'),
  'TRP-009': c('D', 'DEMO-01,DEMO-02', '/trips', 'Driver sees the allocation on the phone and in the notification list. In-app only: no push, SMS or WhatsApp.'),
  'TRP-010': c('D', 'DEMO-04', 'Phone app', 'Start with opening odometer and timestamp. GPS is simulated.'),
  'TRP-011': c('D', 'DEMO-04', 'Phone app', 'Arrival, loading complete (start-load KM, photo) and dispatch. Mandatory-before-delivery is a policy switch in Settings. Photos are placeholders.'),
  'TRP-012': c('D', 'DEMO-04', 'Phone app', 'Next planned stop only, with odometer and photo. Photo capture and GPS are simulated.'),
  'TRP-013': c('D', 'DEMO-04,DEMO-06', 'Phone app', 'Driver cannot reorder (read-only); office reorder needs a reason and approval. Single approver role.'),
  'TRP-014': c('D', 'DEMO-06', '/trips', 'Office edits keep before/after, user, time, reason and approval route.'),
  'TRP-015': c('D', 'DEMO-04', 'Phone app', 'Final odometer and closure checks; blocking checks can be waived only by an approved exception.'),
  'TRP-016': c('D', 'DEMO-04', '/trips', 'Leg-wise and trip KM calculated from odometer readings, with consistency checks.'),
  'TRP-017': c('D', 'DEMO-07', '/trips', 'KM extension request, reason, approver decision and variance.'),
  'TRP-018': c('P', 'DEMO-19', 'Phone app', 'Head, amount, litres/bill number, reason and bill photo with limits. Missing: location capture and payment mode on the phone form; photo capture is simulated.'),
  'TRP-019': c('P', 'DEMO-05,DEMO-19', 'Phone app', 'Queue, original event time, sync and retry logic are real. The queue lives in browser memory (lost on reload): not secure device storage and not a native app.'),
  'TRP-020': c('D', 'DEMO-05,DEMO-19', 'Phone app', 'Idempotency keys suppress duplicates; version conflicts are held for office resolution.'),

  'FLT-001': c('P', '', '/fleet', 'Vehicle master is viewable with ownership, type, capacity and IDs. No add/edit form for masters.'),
  'FLT-002': c('P', '', '/fleet', 'Driver master is viewable with linkage and licence data. No add/edit form.'),
  'FLT-003': c('P', 'DEMO-02', '/fleet', 'Hired-fleet vendor details are kept and used for allocation checks. No add/edit form; vendor KYC documents are not shown.'),
  'FLT-004': c('D', 'DEMO-09', '/fleet', 'Versioned documents with expiry, reminders and allocation block/warn. Files are metadata only.'),
  'FLT-005': c('D', 'DEMO-09', '/fleet', 'Driver licence and other documents with expiry control. Files are metadata only.'),
  'FLT-006': c('P', 'DEMO-02,DEMO-09', '/fleet', 'Role-based view and upload; the driver app shows only own documents. No real files are stored or downloadable.'),
  'FLT-007': c('D', 'DEMO-08', '/expenses', 'FASTag statement lines matched to vehicle/trip with duplicate handling. The statement feed is seeded.'),
  'FLT-008': c('D', 'DEMO-08', '/expenses', 'Litres, rate, odometer, bill number and evidence validated (litres × rate). The fuel-card feed is seeded.'),
  'FLT-009': c('D', 'DEMO-08,DEMO-19', '/expenses', 'Other heads (parking, allowance, repair and so on) with limits and evidence rules.'),
  'FLT-010': c('D', 'DEMO-08', '/expenses', 'Duplicate, mandatory-document and limit checks, then verify, approve and post. ERP posting is simulated.'),
  'FLT-011': c('D', 'DEMO-10', '/maintenance', 'Preventive schedule by date and odometer with due status.'),
  'FLT-012': c('D', 'DEMO-10', '/maintenance', 'Service/repair records with cost roll-up in vehicle history. Invoices are file names only.'),
  'FLT-013': c('D', 'DEMO-10', '/maintenance', 'Accident/incident records searchable by vehicle. Photos are file names only.'),
  'FLT-014': c('D', 'DEMO-11', '/maintenance', 'Unique tyre number and position rules.'),
  'FLT-015': c('D', 'DEMO-11', '/maintenance', 'Fit, move, remove with KM and lifecycle history.'),
  'WS-001': c('D', 'DEMO-12', '/workshop', 'Job card lifecycle for own vehicles.'),
  'WS-002': c('D', 'DEMO-12', '/workshop', 'Labour and parts issued from stock; technician list and rates are seeded.'),
  'WS-003': c('D', 'DEMO-12', '/workshop', 'Estimate approval, quality check and closure; cost reconciles to stock movements.'),
  'INV-001': c('P', '', '/inventory', 'Item master visible with category, unit and reorder level. No add/edit form.'),
  'INV-002': c('D', 'DEMO-12', '/inventory', 'Issue to job card and return update stock; receipt and transfer flows are not built.'),
  'INV-003': c('P', '', '/inventory', 'Movements are listed per item and vehicle on the Transactions tab; no consumption report with item/vehicle/job/period grouping.'),
  'INV-004': c('D', 'DEMO-13', '/inventory', 'Adjustment with reason, limits, approval, balance and value update.'),
  'INV-005': c('D', 'DEMO-13', '/inventory', 'Clearance/write-off with reason and approval. ERP reference is generated locally.'),
  'APR-001': c('P', 'DEMO-06,DEMO-07', '/approvals', 'Approval by amount, type and exception works. One Transport Manager role: no configurable hierarchy by branch or region.'),
  'APR-002': c('D', 'DEMO-06', '/approvals', 'Pending approver, timestamps, comments and decision history. No attachments on approvals.'),
  'ERP-001': c('M', '', '/integrations', 'Master-data interface appears as a simulated feed with health status. No master sync is performed.'),
  'ERP-002': c('P', 'DEMO-01', '/trips', 'DC import and sequence handling are real. The ERP is simulated and nothing is returned to it.'),
  'ERP-003': c('P', 'DEMO-08,DEMO-20', '/expenses', 'Idempotent posting, failure and retry are real. The Oracle call and document numbers are simulated.'),
  'ERP-004': c('D', 'DEMO-16', '/integrations', 'Interface logs, retry, error queue and reconciliation totals for the simulated interfaces.'),
  'RPT-001': c('P', 'DEMO-14', '/reports', 'Role-restricted filters, drill-down and Excel/PDF export on 4 reports; 6 reports are live in total and the rest are not built as reports.'),
  'SEC-001': c('P', 'DEMO-03,DEMO-14,DEMO-15', '/audit', 'Role-based access and an append-only audit log are enforced. Real authentication, session control and maker-checker for every action are not built.'),

  'R-01': c('D', 'DEMO-14', '/dashboard', 'Live counts computed from trip, approval, document and attendance records.'),
  'R-02': c('D', 'DEMO-14', '/reports', 'Live, with filters, drill-down and real Excel/PDF export; total reconciles to transactions.'),
  'R-03': c('P', 'DEMO-06', '/audit', 'Before/after, user, time and reason are in the Audit Log. No dedicated, exportable report.'),
  'R-04': c('P', 'DEMO-03', '/attendance', 'Driver attendance table on screen. Not a filterable, exportable report.'),
  'R-05': c('P', 'DEMO-03', '/attendance', 'Vehicle availability table on screen. Not a filterable, exportable report.'),
  'R-06': c('M', '', '/reports', 'Listed in the report catalogue only.'),
  'R-07': c('M', '', '/reports', 'Listed in the report catalogue only.'),
  'R-08': c('D', 'DEMO-07,DEMO-14', '/reports/R-08', 'Target vs actual KM, extension requests, reasons and approvers on live data.'),
  'R-09': c('P', 'DEMO-08', '/expenses', 'FASTag transactions are listed with trip mapping on the statement feed tab. Not a report with MIS grouping or export.'),
  'R-10': c('D', 'DEMO-14', '/reports', 'Live fuel MIS with filters, drill-down, export and reconciliation.'),
  'R-11': c('P', 'DEMO-20', '/expenses', 'Expense MIS by head, vehicle, driver, route, branch and trip on the Trip cost MIS tab. No invoice-level detail or export.'),
  'R-12': c('P', 'DEMO-09', '/fleet', 'Expiring/expired documents with block state on the Documents tab. Not an exportable dashboard.'),
  'R-13': c('P', 'DEMO-10', '/maintenance', 'Schedule, history and cost on screen. No downtime or repeat-repair analysis.'),
  'R-14': c('P', 'DEMO-10', '/maintenance', 'Incident list on screen. No severity or claim analysis report.'),
  'R-15': c('P', 'DEMO-11', '/maintenance', 'Tyre fitment history and KM on screen. No retread/cost report.'),
  'R-16': c('P', 'DEMO-12', '/workshop', 'Job card list with status and cost on screen. No ageing report.'),
  'R-17': c('P', 'DEMO-13', '/inventory', 'Stock balance with reorder flag on screen. No opening/closing movement statement.'),
  'R-18': c('P', 'DEMO-12', '/inventory', 'Movement list on screen. No item/vehicle/job-card/period consumption report.'),
  'R-19': c('P', 'DEMO-13', '/inventory', 'Adjustments and clearances with approver and value on screen. Not an exportable report.'),
  'R-20': c('D', 'DEMO-14,DEMO-20', '/reports', 'Live trip cost MIS, role-restricted, with export and reconciliation.'),
  'R-21': c('D', 'DEMO-14', '/reports', 'Live own vs hired comparison, role-restricted, with export and reconciliation.'),
  'R-22': c('P', '', '/dashboard', 'Pending approvals, expiring documents and expense exceptions appear on the Dashboard, Approvals and Expenses screens. No single consolidated report.'),
  'R-23': c('M', '', '/reports', 'Listed in the report catalogue only.'),

  'NFR-01': c('P', '', 'Phone dock', 'Responsive web app plus a phone-frame simulation of the driver app. No native Android/iOS app.'),
  'NFR-02': c('P', 'DEMO-05', 'Phone app', 'Offline capture and sync logic are real. Local storage is browser memory, not secure device storage.'),
  'NFR-03': c('N', '', '', 'Response-time and concurrency targets are a vendor proposal item; a single-user in-browser demo cannot evidence them.'),
  'NFR-04': c('N', '', '', 'Uptime SLA, backup and recovery are a vendor proposal item; not shown.'),
  'NFR-05': c('P', 'DEMO-14', '/settings', 'Role-based access is enforced. Encryption, session control and secure storage are not applicable to this demo.'),
  'NFR-06': c('D', 'DEMO-06', '/audit', 'Append-only audit log with user, time, before/after and reason. Entries cannot be edited or deleted in the app.'),
  'NFR-07': c('P', 'DEMO-09', '/fleet', 'Attachments are recorded by file name only: no storage, file-type/size limits or preview.'),
  'NFR-08': c('N', '', '', 'Scalability and growth disclosure are a vendor proposal item; not shown.'),
  'NFR-09': c('P', 'DEMO-15', '/integrations', 'Documented catalogue, authentication, payload formats and retry rules are demonstrated inside the simulated gateway.'),
  'NFR-10': c('P', 'DEMO-14', '/reports', 'Four reports export to real .xlsx/.pdf. No bulk export of master, transaction and audit data.'),
  'NFR-11': c('N', '', '', 'Development/UAT/production environments and release management are a vendor proposal item; not shown.'),
  'NFR-12': c('N', '', '', 'Support hours, severity definitions and response times are a vendor proposal item; not shown.'),

  'BR-01': c('D', 'DEMO-09', '/trips', 'Allocation blocked for inactive vehicle or expired documents; expiring documents warn.'),
  'BR-02': c('D', 'DEMO-09', '/trips', 'Allocation blocked for ineligible driver or expired licence.'),
  'BR-03': c('D', 'DEMO-01', '/trips', 'Overlapping driver or vehicle allocation is blocked; an exception path exists.'),
  'BR-04': c('D', 'DEMO-04', 'Phone app', 'Driver updates execution data only; sequence and plan are read-only.'),
  'BR-05': c('D', 'DEMO-06', '/trips', 'Edits to submitted sheets keep before/after and go for approval.'),
  'BR-06': c('D', 'DEMO-07', '/trips', 'Excess KM needs an extension approval.'),
  'BR-07': c('D', 'DEMO-04', 'Phone app', 'Closure blocked unless milestones, odometer and deliveries are complete; approved exception can waive.'),
  'BR-08': c('D', 'DEMO-08', '/expenses', 'Exact duplicate blocked, probable duplicate flagged, using unique references.'),
  'BR-09': c('D', 'DEMO-08', '/expenses', 'Delete is refused; cancel, amend or reverse keeps history.'),
  'BR-10': c('D', 'DEMO-08', '/expenses', 'FASTag and fuel link to vehicle and trip; maintenance and stock link to vehicle and job card.'),
  'BR-11': c('D', 'DEMO-11', '/maintenance', 'Tyre number unique; one active position per tyre.'),
  'BR-12': c('D', 'DEMO-13', '/inventory', 'Reason, support document name and approval by value for adjustments and clearance.'),
  'BR-13': c('D', 'DEMO-03', '/audit', 'Critical actions are timestamped and attributed to the signed-in demo user.'),
  'BR-14': c('D', 'DEMO-05', 'Phone app', 'Offline events keep the original event time and show separate sync time.'),

  'INT-ERP_ORACLE': c('M', '', '/integrations', 'Simulated: seeded DCs and generated document numbers. No Oracle connection.'),
  'INT-GPS_TELEMATICS': c('M', '', '/integrations', 'Simulated position batches and phone GPS by button. No telematics feed, geofence or route tracking.'),
  'INT-FASTAG_PROVIDER_ST': c('M', 'DEMO-08', '/expenses', 'Seeded statement feed. No provider connection.'),
  'INT-FUEL_CARD_FUEL_PRO': c('M', 'DEMO-08', '/expenses', 'Seeded fuel-card feed. No provider connection.'),
  'INT-HR_EMPLOYEE_MASTER': c('M', '', '/integrations', 'Simulated sync event only. No HR master data is read.'),
  'INT-FINANCE_ACCOUNTS': c('M', 'DEMO-20', '/expenses', 'Posting statuses and document numbers are generated locally. No finance system call.'),
  'INT-INVENTORY_PROCUREM': c('M', '', '/integrations', 'Simulated sync event only. Stock is held inside the demo; no procurement system.'),

  'API-001': c('P', 'DEMO-15', '/integrations', 'Endpoint catalogue with schemas and sample payloads. Runs inside the browser: no network API.'),
  'API-002': c('P', 'DEMO-15', '/integrations', 'Token and role/scope checks with 401/403 responses, simulated in the app.'),
  'API-003': c('P', 'DEMO-16', '/integrations', 'Webhook events and a delivery log. No external endpoint receives them.'),
  'API-004': c('P', 'DEMO-16', '/integrations', 'Request log, error codes, retry and replay without duplicates. Not a monitored service.'),
  'API-005': c('P', 'DEMO-15', '/integrations', 'Sandbox console and documentation in-app. No hosted sandbox or OpenAPI file.'),

  'AI-001': c('N', '', '', 'Not built. Optional capability.'),
  'AI-002': c('P', 'DEMO-17', '/ai', 'Explainable rule-based flags with source records and mandatory-note override. No trained model; tank capacities are assumptions.'),
  'AI-003': c('N', '', '', 'Not built. Optional capability.'),
  'AI-004': c('P', 'DEMO-18', '/ai', 'Validation gate, low-confidence correction and original retained are real. The OCR output is canned sample data.'),
  'AI-005': c('N', '', '', 'Not built. Optional capability.'),
  'AI-006': c('P', 'DEMO-17,DEMO-18', '/ai', 'Governance screen and a working global disable switch. Provider, hosting, retention, sharing and cost are placeholders to be confirmed.'),

  'TEX-001': c('D', 'DEMO-19', '/settings', 'Configured expense heads and per-head limits.'),
  'TEX-002': c('P', 'DEMO-19', 'Phone app', 'Driver entry against the trip with configured heads, limit rule, bill photo and offline queue. Missing: location and payment mode; photo capture is simulated.'),
  'TEX-003': c('D', 'DEMO-19', '/expenses', 'Office entry and edit with mandatory reason and before/after audit; edits after verification return the expense for re-verification.'),
  'TEX-004': c('P', 'DEMO-19', '/expenses', 'Limits by expense head, with reason and approval when exceeded. Not configurable by vehicle type, route, branch or trip.'),
  'TEX-005': c('D', 'DEMO-20', '/expenses', 'Advance, payment reference, balance payable/recoverable, partial settlement with approval. ERP document number is generated locally.'),
  'TEX-006': c('D', 'DEMO-20', '/expenses', 'Verify against bill, trip and statement feed; reconciliation of feed lines to expenses.'),
  'TEX-007': c('P', 'DEMO-20', '/expenses', 'Approved expenses post with idempotent retry. ERP is simulated and cost-centre mapping is a seeded rule.'),
  'TEX-008': c('D', 'DEMO-20', '/expenses', 'MIS by head, vehicle, driver, route, branch and trip with planned vs actual and cost/KM; reconciles to the expense ledger. Planned cost is a demo standard per KM.'),
  'TEX-009': c('D', 'DEMO-20', '/expenses', 'Posted expenses cannot be edited; reversal with reason, approval and an ERP reversal document, optional corrected entry. ERP is simulated.'),
}

/** Module groups used for the coverage filter. */
export function moduleGroup(id: string): string {
  const n = Number(id.split('-')[1])
  if (id.startsWith('TRP')) return n >= 18 ? (n === 18 ? 'Expenses' : 'Driver app & offline') : 'Trips & allocation'
  if (id.startsWith('FLT')) return n <= 6 ? 'Fleet & documents' : n <= 10 ? 'Expenses' : 'Maintenance & tyres'
  if (id.startsWith('TEX')) return 'Expenses'
  if (id.startsWith('WS') || id.startsWith('INV')) return 'Workshop & inventory'
  if (id.startsWith('APR')) return 'Approvals'
  if (id.startsWith('ERP') || id.startsWith('INT')) return 'ERP & integrations'
  if (id.startsWith('API')) return 'API'
  if (id.startsWith('AI')) return 'AI'
  if (id.startsWith('R-') || id.startsWith('RPT')) return 'Reports'
  if (id.startsWith('BR')) return 'Business rules'
  return 'Non-functional & security'
}
export const MODULE_GROUPS = ['Trips & allocation', 'Driver app & offline', 'Fleet & documents', 'Expenses', 'Maintenance & tyres', 'Workshop & inventory', 'Approvals', 'Reports', 'Business rules', 'ERP & integrations', 'API', 'AI', 'Non-functional & security']

export const coverageOf = (id: string): Cov => COVERAGE[id] ?? { status: 'none', scenarios: [], screen: '', note: 'No coverage entry.' }
export function countByStatus(ids: string[] = REQUIREMENTS.map(r => r.id)) {
  const out: Record<CovStatus, number> = { demonstrated: 0, partial: 0, mock: 0, none: 0 }
  ids.forEach(i => { out[coverageOf(i).status] += 1 })
  return out
}
