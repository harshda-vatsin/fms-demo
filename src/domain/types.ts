// Shared data model for the SFPL TMS demo. Everything lives in memory.

/** `driver` is only ever the identity of the phone app. It holds no office permissions. */
export type Role = 'dispatcher' | 'approver' | 'accounts' | 'workshop' | 'admin' | 'vendor' | 'driver'
export type Ownership = 'own' | 'hired'

export interface User { id: string; name: string; role: Role; branch: string; vendorId?: string; title: string }

/** Who is performing an action. Drivers act through the mobile app only. */
export type Actor =
  | { kind: 'user'; user: User }
  | { kind: 'driver'; driverId: string; name: string }
  | { kind: 'system'; name: string }

// ---------- Masters ----------
export interface Branch { code: string; name: string; state: string; lat: number; lng: number }
export interface Vendor {
  id: string; code: string; name: string; contact: string; phone: string; gstin: string; city: string
  status: 'active' | 'hold'; ratePerKm: number; contractUntil: string
}
export type VehicleStatus = 'active' | 'inactive'
export interface Vehicle {
  id: string; regNo: string; ownership: Ownership; type: string; wheels: 6 | 10 | 4; capacityT: number
  fuelType: 'Diesel' | 'CNG'; make: string; model: string; branch: string; vendorId?: string
  status: VehicleStatus; gpsId: string; fastagId: string; odometer: number; monthlyTargetKm: number
}
export type DayStatus = 'available' | 'assigned' | 'running' | 'maintenance' | 'breakdown' | 'unavailable'
export interface VehicleDayStatus { id: string; vehicleId: string; date: string; status: DayStatus; markedBy: string; note?: string }

export interface Driver {
  id: string; empNo: string; name: string; phone: string; branch: string; vendorId?: string
  licenceClass: string; status: 'active' | 'inactive'; pin: string
}

export type DocOwner = 'vehicle' | 'driver' | 'vendor'
export interface DocVersion {
  version: number; number: string; issueDate: string; expiryDate: string | null
  uploadedBy: string; uploadedAt: string; fileName: string
}
export interface Doc { id: string; ownerType: DocOwner; ownerId: string; kind: string; versions: DocVersion[] }

export interface ErpLocation { code: string; name: string; city: string; state: string; lat: number; lng: number }

// ---------- Attendance ----------
export type AttendanceStatus = 'present' | 'absent' | 'leave' | 'half_day'
export interface Attendance {
  id: string; driverId: string; date: string; status: AttendanceStatus; branch: string
  source: 'mobile' | 'office'; markedBy: string; eventTime: string; syncTime?: string
  lat?: number; lng?: number; distanceM?: number; geoValid?: boolean
  corrections: { at: string; by: string; from: AttendanceStatus; to: AttendanceStatus; reason: string }[]
}

// ---------- Trips ----------
export type TripStatus = 'planned' | 'allocated' | 'started' | 'in_transit' | 'delivered' | 'closed' | 'cancelled'
export type SheetStatus = 'open' | 'submitted' | 'approved' | 'posted'
export type ErpStatus = 'not_sent' | 'pending' | 'posted' | 'failed'

export interface Stop {
  id: string; seq: number; originalSeq: number; dcLine: string; customer: string; city: string
  address: string; lat: number; lng: number; qty: string
  status: 'pending' | 'arrived' | 'delivered' | 'skipped'
  arrivedAt?: string; deliveredAt?: string; km?: number; photo?: string; podNo?: string; lastGps?: string; proofNote?: string
}
export interface Milestone {
  id: string; type: 'trip_start' | 'loading_arrival' | 'loading_done' | 'dispatch' | 'stop_arrival' | 'stop_delivery' | 'return' | 'trip_close'
  stopId?: string; km?: number; eventTime: string; syncTime?: string; gps?: string; photo?: string; by: string; device?: string
}
export interface SeqRevision {
  id: string; requestedBy: string; at: string; reason: string
  originalOrder: string[]; revisedOrder: string[]; approvalId: string; status: 'pending' | 'approved' | 'rejected'
}
export interface TripException { id: string; kind: 'overlap' | 'document' | 'closure' | 'other'; reason: string; by: string; at: string; approvedBy?: string; detail: string }
export interface Amendment {
  id: string; at: string; by: string; reason: string; approvalId?: string
  status: 'applied' | 'pending' | 'rejected' | 'approved'
  changes: { field: string; label: string; oldValue: string; newValue: string; raw?: string | number }[]
}
export interface Trip {
  id: string; tripNo: string; dcNo?: string; origin: 'erp' | 'manual'; bu: string; branch: string
  plantCode: string; plantName: string; destinationSummary: string; loadT: number; material: string
  plannedStart: string; plannedEnd: string; vehicleType: string; ownership: Ownership
  vehicleId?: string; driverId?: string; vendorId?: string
  status: TripStatus; sheetStatus: SheetStatus; stops: Stop[]; milestones: Milestone[]
  openingKm?: number; closingKm?: number; plannedKm: number; targetKm: number; approvedExtraKm: number
  startedAt?: string; closedAt?: string; erpTripRef?: string; erpStatus: ErpStatus; erpError?: string
  exceptions: TripException[]; seqRevisions: SeqRevision[]; amendments: Amendment[]
  createdBy: string; createdAt: string; version: number; delayedReason?: string
}
export interface DcLine { line: string; customer: string; city: string; address: string; lat: number; lng: number; qty: string; seq: number }
export interface ErpDc {
  id: string; dcNo: string; bu: string; plantCode: string; plantName: string; branch: string; material: string
  loadT: number; plannedStart: string; vehicleType: string; ownership: Ownership; plannedKm: number
  lines: DcLine[]; status: 'new' | 'imported'
}

// ---------- Expenses ----------
export type ExpenseKind = 'fuel' | 'fastag' | 'trip'
export type ExpenseStatus = 'draft' | 'submitted' | 'verified' | 'approved' | 'rejected' | 'cancelled' | 'reversed'
export interface Expense {
  id: string; expNo: string; kind: ExpenseKind; head: string; vehicleId?: string; tripId?: string; driverId?: string
  dateTime: string; amount: number; mode: 'cash' | 'card' | 'fuel_card' | 'fastag' | 'upi' | 'advance'
  litres?: number; rate?: number; odometer?: number; station?: string; plaza?: string; txnId?: string; invoiceNo?: string
  fuelType?: string; location?: string; description?: string; evidence: string[]
  status: ExpenseStatus; erpStatus: ErpStatus; erpDocNo?: string; erpError?: string; costCentre?: string
  source: 'driver_app' | 'office' | 'fuel_card' | 'fastag_feed' | 'ocr'
  flags: string[]; duplicateOfId?: string; amendOfId?: string; reversalOfId?: string
  erpReversalDocNo?: string; reversalNote?: string
  createdBy: string; eventTime: string; syncTime?: string; version: number
}
export interface FeedTxn {
  id: string; type: 'fastag' | 'fuel'; ref: string; regNo: string; dateTime: string; amount: number
  where: string; matchedExpenseId?: string; note?: string
}
export interface Advance {
  id: string; tripId: string; driverId: string; amount: number; paidOn: string; ref: string
  mode: 'cash' | 'bank'; status: 'open' | 'partially_settled' | 'settled'
  settlements: Settlement[]
}
/** One settlement of an advance. Only an approved settlement moves the balance. returned = driver gives cash back; paid = company pays the driver. */
export interface Settlement {
  id: string; at: string; by: string; expensesTotal: number; returned: number; payable: number; note: string
  status: 'pending' | 'approved' | 'rejected'; approvalId: string; erpStatus: ErpStatus; erpDocNo?: string; erpError?: string
}

// ---------- Approvals ----------
export type ApprovalType =
  | 'km_extension' | 'trip_edit' | 'stop_sequence' | 'allocation_exception' | 'expense_over_limit'
  | 'expense_reversal' | 'stock_adjustment' | 'stock_clearance' | 'job_card_estimate' | 'advance_settlement' | 'closure_exception'
export interface Decision { at: string; by: string; role: Role | 'driver' | 'system'; action: 'submitted' | 'approved' | 'rejected' | 'returned' | 'delegated' | 'commented'; comment: string; attachment?: string }
export interface Approval {
  id: string; type: ApprovalType; refId: string; refLabel: string; requestedBy: string; requestedAt: string
  reason: string; details: Record<string, string | number>; approverRole: Role
  status: 'pending' | 'approved' | 'rejected' | 'returned'; history: Decision[]; amount?: number
}

// ---------- Maintenance / tyres / workshop / inventory ----------
export interface PmSchedule { id: string; vehicleId: string; task: string; intervalKm?: number; intervalDays?: number; lastDate: string; lastKm: number }
export interface Maintenance {
  id: string; vehicleId: string; kind: 'preventive' | 'repair'; date: string; odometer: number; workshop: string
  description: string; labour: number; parts: number; downtimeHrs: number; invoiceNo: string; attachments: string[]; createdBy: string
}
export interface Accident {
  id: string; vehicleId: string; driverId: string; dateTime: string; location: string; type: string
  severity: 'minor' | 'major' | 'critical'; description: string; thirdParty?: string; policeRef?: string
  insuranceRef?: string; estimate: number; invoices: string[]; photos: string[]; status: 'open' | 'claim_filed' | 'repair' | 'closed'
}
export type TyreStatus = 'in_store' | 'fitted' | 'retreading' | 'repair' | 'scrapped'
export interface TyreEvent {
  id: string; date: string; type: 'purchase' | 'fit' | 'remove' | 'move' | 'rotate' | 'retread' | 'repair' | 'scrap'
  vehicleId?: string; position?: string; odometer?: number; note: string; by: string
}
export interface Tyre {
  id: string; tyreNo: string; brand: string; size: string; purchaseDate: string; cost: number
  status: TyreStatus; vehicleId?: string; position?: string; fitOdometer?: number; kmRunPrior: number
  treadMm: number; history: TyreEvent[]
}
export type JobCardStatus = 'open' | 'estimate_pending' | 'wip' | 'qc' | 'closed'
export interface JobCard {
  id: string; jcNo: string; vehicleId: string; complaint: string; inspection: string; odometer: number
  openedAt: string; technician: string; status: JobCardStatus; expectedAt: string; estimate: number
  labour: { id: string; op: string; hrs: number; rate: number }[]
  parts: { id: string; itemId: string; qty: number; rate: number; txnId: string }[]
  closedAt?: string; maintenanceId?: string; approvalId?: string
}
export interface Item { id: string; code: string; name: string; category: string; uom: string; reorderLevel: number; store: string; active: boolean; rate: number }
export interface StockTxn {
  id: string; itemId: string; type: 'receipt' | 'issue' | 'return' | 'transfer' | 'adjust_in' | 'adjust_out' | 'clearance'
  qty: number; rate: number; date: string; ref: string; jobCardId?: string; vehicleId?: string
  by: string; reason?: string; approvalId?: string; status: 'posted' | 'pending_approval' | 'rejected'
  postingRef?: string; reasonCode?: string; evidence?: string[]
}

// ---------- Integrations / API ----------
export type SystemName = 'ERP/Oracle' | 'GPS' | 'FASTag' | 'Fuel Card' | 'HR' | 'Finance' | 'Inventory'
export interface IntegrationEvent {
  id: string; system: SystemName; direction: 'in' | 'out'; entity: string; refId: string; ts: string
  status: 'success' | 'failed' | 'pending' | 'retried'; attempts: number; error?: string
  idempotencyKey: string; payload: string; httpStatus?: number; lastAttemptAt?: string
}
export interface IntegrationHealth { system: SystemName; status: 'connected' | 'degraded' | 'down'; lastSync: string; mode: 'simulated' }
export interface ApiClient { id: string; name: string; clientId: string; secretHint: string; scopes: string[]; status: 'active' | 'revoked' }
export interface ApiCallLog {
  id: string; ts: string; method: string; path: string; clientId: string; status: number
  refId: string; latencyMs: number; idempotencyKey?: string; request: string; response: string
  outcome: 'ok' | 'created' | 'replayed' | 'rejected' | 'failed'; replayOf?: string; createdExpNo?: string
}
export interface Webhook { id: string; event: string; url: string; status: 'active' | 'paused'; lastDelivery?: string; lastStatus?: number }

// ---------- Offline / driver app ----------
export interface OfflineEvent {
  id: string; deviceId: string; driverId: string; tripId?: string
  kind: 'trip_start' | 'stop_delivery' | 'odometer' | 'expense' | 'trip_close' | 'attendance' | 'loading_arrival' | 'loading_done' | 'dispatch'
  summary: string; payload: Record<string, string | number>
  eventTime: string; syncTime?: string; status: 'pending' | 'synced' | 'failed' | 'conflict' | 'duplicate_suppressed'
  idempotencyKey: string; attempts: number; error?: string; baseVersion?: number
  resolution?: { by: string; at: string; action: 'accepted' | 'rejected'; reason: string }
}
export interface Notification { id: string; driverId: string; ts: string; title: string; body: string; tripId?: string; read: boolean }

// ---------- AI ----------
export interface AiFlag {
  id: string; expenseId: string; score: number; reasons: string[]; sourceData: Record<string, string | number>
  rules: string[]; fingerprint: string; minor?: boolean; sources: { label: string; ref: string }[]
  status: 'open' | 'confirmed' | 'overridden'; reviewedBy?: string; reviewedAt?: string; reviewNote?: string
}
export interface OcrDoc {
  id: string; fileName: string; kind: 'fuel_bill' | 'invoice'; uploadedAt: string
  extracted: Record<string, string>; confidence: Record<string, number>; status: 'extracted' | 'validated' | 'posted' | 'discarded'
  validatedBy?: string; expenseId?: string
  originalLines: string[]; validated?: Record<string, string>; checkedLow?: string[]; validatedAt?: string; postedBy?: string; postedAt?: string
}

// ---------- Audit ----------
export interface AuditEntry {
  id: string; ts: string; entity: string; entityId: string; entityLabel: string
  action: string; field?: string; oldValue?: string; newValue?: string; user: string; role: string
  reason?: string; device?: string
}

export interface Settings {
  demoDate: string | null
  docWarnDays: number
  expiringDocPolicy: 'warn' | 'block'        // expired docs always block (BR-01/02)
  geoFenceEnabled: boolean
  geoRadiusM: number
  expenseLimits: Record<string, number>      // per expense head (TEX-004)
  approvalThresholds: { stockAdjustment: number; stockClearance: number; expenseOverLimit: number }
  reminderDays: number[]                     // document-expiry reminder thresholds (FLT-004)
  jobCardApprovalLimit: number               // estimates above this need approval (WS-003)
  requireLoadingMilestones: boolean          // when true, dispatch must be recorded before delivery and closure (TRP-011)
  aiEnabled: boolean                         // AI-006 global switch: off disables anomaly flagging and OCR
  plannedCostPerKm: number                   // demo standard used for planned-vs-actual trip cost (TEX-008)
}

export interface Db {
  branches: Branch[]; locations: ErpLocation[]; vendors: Vendor[]; vehicles: Vehicle[]; vehicleDay: VehicleDayStatus[]
  drivers: Driver[]; docs: Doc[]; attendance: Attendance[]
  trips: Trip[]; erpDcs: ErpDc[]
  expenses: Expense[]; feed: FeedTxn[]; advances: Advance[]
  approvals: Approval[]
  pmSchedules: PmSchedule[]; maintenance: Maintenance[]; accidents: Accident[]; tyres: Tyre[]
  jobCards: JobCard[]; items: Item[]; stock: StockTxn[]
  integrationEvents: IntegrationEvent[]; integrationHealth: IntegrationHealth[]
  apiClients: ApiClient[]; apiCalls: ApiCallLog[]; webhooks: Webhook[]
  offlineEvents: OfflineEvent[]; notifications: Notification[]
  aiFlags: AiFlag[]; ocrDocs: OcrDoc[]
  audit: AuditEntry[]
  counters: Record<string, number>
}
