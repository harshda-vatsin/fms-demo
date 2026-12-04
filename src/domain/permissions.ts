import type { Db, Role, User } from './types'

export type Perm =
  | 'dashboard.view' | 'trip.view' | 'trip.create' | 'trip.allocate' | 'trip.edit' | 'trip.submit' | 'trip.close' | 'trip.seqchange'
  | 'attendance.view' | 'attendance.mark' | 'fleet.view' | 'fleet.edit' | 'doc.upload'
  | 'expense.view' | 'expense.enter' | 'expense.verify' | 'expense.post' | 'expense.amend'
  | 'approval.view' | 'approval.decide'
  | 'maint.view' | 'maint.edit' | 'tyre.edit' | 'jobcard.edit'
  | 'inventory.view' | 'inventory.receive' | 'inventory.request' | 'inventory.approve'
  | 'reports.view' | 'reports.cost' | 'integration.view' | 'integration.retry' | 'api.console' | 'ai.use'
  | 'settings.admin' | 'audit.view' | 'demo.view'

export const ROLE_LABEL: Record<Role, string> = {
  dispatcher: 'Transport Dispatcher', approver: 'Transport Manager (Approver)', accounts: 'Accounts / Finance',
  workshop: 'Workshop Supervisor', admin: 'System Admin', vendor: 'Vendor (Hired Fleet)', driver: 'Driver (phone app)',
}

export const USERS: User[] = [
  { id: 'U-DSP', name: 'Rakesh Meena', role: 'dispatcher', branch: 'JPR', title: 'Dispatcher, Jaipur' },
  { id: 'U-APR', name: 'Anita Sharma', role: 'approver', branch: 'JPR', title: 'Transport Manager, North Region' },
  { id: 'U-ACC', name: 'Vikram Joshi', role: 'accounts', branch: 'JPR', title: 'Sr. Executive, Accounts' },
  { id: 'U-WSP', name: 'Suresh Patil', role: 'workshop', branch: 'JPR', title: 'Workshop Supervisor, Jaipur' },
  { id: 'U-ADM', name: 'Neha Kulkarni', role: 'admin', branch: 'JPR', title: 'IT / System Admin' },
  { id: 'U-VEN', name: 'Dinesh Rathore', role: 'vendor', branch: 'JPR', vendorId: 'V-01', title: 'Marwar Roadlines (vendor portal)' },
]

const ALL: Perm[] = [
  'dashboard.view', 'trip.view', 'trip.create', 'trip.allocate', 'trip.edit', 'trip.submit', 'trip.close', 'trip.seqchange',
  'attendance.view', 'attendance.mark', 'fleet.view', 'fleet.edit', 'doc.upload',
  'expense.view', 'expense.enter', 'expense.verify', 'expense.post', 'expense.amend',
  'approval.view', 'approval.decide', 'maint.view', 'maint.edit', 'tyre.edit', 'jobcard.edit',
  'inventory.view', 'inventory.receive', 'inventory.request', 'inventory.approve',
  'reports.view', 'reports.cost', 'integration.view', 'integration.retry', 'api.console', 'ai.use',
  'settings.admin', 'audit.view', 'demo.view',
]

export const PERMS: Record<Role, Perm[]> = {
  admin: ALL,
  dispatcher: [
    'dashboard.view', 'trip.view', 'trip.create', 'trip.allocate', 'trip.edit', 'trip.submit', 'trip.close', 'trip.seqchange',
    'attendance.view', 'attendance.mark', 'fleet.view', 'doc.upload', 'expense.view', 'expense.enter',
    'approval.view', 'maint.view', 'inventory.view', 'reports.view', 'demo.view',
  ],
  approver: [
    'dashboard.view', 'trip.view', 'attendance.view', 'fleet.view', 'expense.view', 'approval.view', 'approval.decide',
    'maint.view', 'inventory.view', 'inventory.approve', 'reports.view', 'reports.cost', 'integration.view', 'ai.use', 'audit.view', 'demo.view',
  ],
  accounts: [
    'dashboard.view', 'trip.view', 'fleet.view', 'expense.view', 'expense.enter', 'expense.verify', 'expense.post', 'expense.amend',
    'approval.view', 'inventory.view', 'reports.view', 'reports.cost', 'integration.view', 'integration.retry', 'ai.use', 'audit.view', 'demo.view',
  ],
  workshop: [
    'dashboard.view', 'fleet.view', 'maint.view', 'maint.edit', 'tyre.edit', 'jobcard.edit',
    'inventory.view', 'inventory.receive', 'inventory.request', 'approval.view', 'reports.view', 'demo.view',
  ],
  vendor: ['dashboard.view', 'trip.view', 'attendance.view', 'fleet.view', 'doc.upload', 'reports.view', 'demo.view'],
  driver: [],   // the phone app acts through its own guarded actions, never through office permissions
}

export const can = (role: Role, perm: Perm) => PERMS[role].includes(perm)

/**
 * Who may READ each collection: a role gets a collection when it holds ANY of the listed permissions ('all' = every signed-in office role,
 * for reference data the screens cannot work without). The server applies this to everything it sends, so a role never receives modules it
 * may not view, whatever the screen shows. Audit history is filtered per record in the server, not here.
 */
export const READ_PERMS: Record<Exclude<keyof Db, 'counters'>, Perm[] | 'all'> = {
  branches: 'all', locations: 'all',
  vendors: ['fleet.view', 'trip.view', 'maint.view'], vehicles: ['fleet.view', 'trip.view', 'maint.view'], vehicleDay: ['fleet.view', 'trip.view', 'attendance.view'],
  drivers: ['fleet.view', 'trip.view', 'attendance.view', 'maint.view'], docs: ['fleet.view', 'maint.view'], attendance: ['attendance.view'],
  trips: ['trip.view'], erpDcs: ['trip.view'], offlineEvents: ['trip.view', 'attendance.view'], notifications: ['trip.view'],
  expenses: ['expense.view'], feed: ['expense.view'], advances: ['expense.view'],
  approvals: ['approval.view'],
  pmSchedules: ['maint.view'], maintenance: ['maint.view'], accidents: ['maint.view'], tyres: ['maint.view'], jobCards: ['maint.view'],
  items: ['inventory.view'], stock: ['inventory.view'],
  integrationEvents: ['integration.view', 'api.console', 'expense.view'], integrationHealth: ['integration.view', 'api.console'],
  apiCalls: ['integration.view', 'api.console'], webhooks: ['integration.view', 'api.console'], apiClients: ['api.console'],
  aiFlags: ['ai.use'], ocrDocs: ['ai.use'],
  audit: ['audit.view'],   // listed for completeness: the server filters audit entries one by one
}
/** True when the role may read the collection. */
export const canRead = (role: Role, key: keyof typeof READ_PERMS) => { const r = READ_PERMS[key]; return r === 'all' || r.some(p => can(role, p)) }

export interface NavItem { id: string; label: string; route: string; any: Perm[]; group: 'Operate' | 'Fleet & Workshop' | 'Control' | 'Platform' | 'Demo' }

export const NAV: NavItem[] = [
  { id: 'dashboard', label: 'Dashboard', route: '/dashboard', any: ['dashboard.view'], group: 'Operate' },
  { id: 'trips', label: 'Trips', route: '/trips', any: ['trip.view'], group: 'Operate' },
  { id: 'attendance', label: 'Attendance & Availability', route: '/attendance', any: ['attendance.view'], group: 'Operate' },
  { id: 'expenses', label: 'Expenses', route: '/expenses', any: ['expense.view'], group: 'Operate' },
  { id: 'fleet', label: 'Fleet & Documents', route: '/fleet', any: ['fleet.view'], group: 'Fleet & Workshop' },
  { id: 'maintenance', label: 'Maintenance & Tyres', route: '/maintenance', any: ['maint.view'], group: 'Fleet & Workshop' },
  { id: 'workshop', label: 'Workshop Job Cards', route: '/workshop', any: ['maint.view'], group: 'Fleet & Workshop' },
  { id: 'inventory', label: 'Inventory', route: '/inventory', any: ['inventory.view'], group: 'Fleet & Workshop' },
  { id: 'approvals', label: 'Approvals Inbox', route: '/approvals', any: ['approval.view'], group: 'Control' },
  { id: 'reports', label: 'Reports', route: '/reports', any: ['reports.view'], group: 'Control' },
  { id: 'ai', label: 'AI Assist', route: '/ai', any: ['ai.use'], group: 'Control' },
  { id: 'audit', label: 'Audit Log', route: '/audit', any: ['audit.view'], group: 'Control' },
  { id: 'integrations', label: 'Integrations & API', route: '/integrations', any: ['integration.view', 'api.console'], group: 'Platform' },
  { id: 'settings', label: 'Settings', route: '/settings', any: ['settings.admin'], group: 'Platform' },
  { id: 'demo', label: 'Demo Mode', route: '/demo', any: ['demo.view'], group: 'Demo' },
  { id: 'coverage', label: 'Requirement Coverage', route: '/coverage', any: ['demo.view'], group: 'Demo' },
]

export const visibleNav = (role: Role) => NAV.filter(n => n.any.some(p => can(role, p)))
export const routeAllowed = (role: Role, route: string) => {
  const base = '/' + route.split('/').filter(Boolean)[0]
  const item = NAV.find(n => n.route === base)
  return !!item && item.any.some(p => can(role, p))
}

/**
 * Data scoping. A vendor user sees ONLY their own hired-fleet records.
 * Everything cost-, approval- or workshop-related is withheld entirely.
 */
export function scopeDb(db: Db, user: User): Db {
  if (user.role !== 'vendor' || !user.vendorId) return db
  const vid = user.vendorId
  const vehicles = db.vehicles.filter(v => v.ownership === 'hired' && v.vendorId === vid)
  const drivers = db.drivers.filter(d => d.vendorId === vid)
  const vIds = new Set(vehicles.map(v => v.id)), dIds = new Set(drivers.map(d => d.id))
  return {
    ...db,
    vendors: db.vendors.filter(v => v.id === vid), vehicles, drivers,
    vehicleDay: db.vehicleDay.filter(x => vIds.has(x.vehicleId)),
    docs: db.docs.filter(d => (d.ownerType === 'vehicle' && vIds.has(d.ownerId)) || (d.ownerType === 'driver' && dIds.has(d.ownerId)) || (d.ownerType === 'vendor' && d.ownerId === vid)),
    attendance: db.attendance.filter(a => dIds.has(a.driverId)),
    trips: db.trips.filter(t => t.vendorId === vid),
    erpDcs: [], expenses: [], feed: [], advances: [], approvals: [], maintenance: [], accidents: [], tyres: [], jobCards: [],
    items: [], stock: [], pmSchedules: [], integrationEvents: [], apiCalls: [], aiFlags: [], ocrDocs: [], audit: [],
    offlineEvents: [], notifications: [],
  }
}
