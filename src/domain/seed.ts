// Seed data. EVERY date is derived from `T` (today / demo date) so "expiring in 20 days" stays true on demo day.
// Deterministic: a fixed PRNG, no Math.random.
import { addDays, addHours, at } from '../lib/clock'
import type {
  Advance, Approval, Attendance, Db, Doc, Driver, ErpDc, Expense, FeedTxn, IntegrationEvent, Item, Settings, StockTxn, Stop,
  SystemName, Trip, Tyre, Vehicle, Vendor, DayStatus,
} from './types'

export const EXPENSE_HEADS = [
  'Fuel / Diesel', 'FASTag / Toll', 'Driver Bata / Allowance', 'Food', 'Parking', 'Loading / Unloading',
  'Weighbridge', 'Permit / Entry Fee', 'Repair / Breakdown', 'Accommodation', 'Other',
]

export function defaultSettings(): Settings {
  return {
    demoDate: null, docWarnDays: 30, expiringDocPolicy: 'warn', geoFenceEnabled: true, geoRadiusM: 500,
    expenseLimits: {
      'Driver Bata / Allowance': 800, Food: 400, Parking: 300, 'Loading / Unloading': 1500, Weighbridge: 200,
      'Permit / Entry Fee': 1500, 'Repair / Breakdown': 5000, Accommodation: 1500, Other: 500,
    },
    approvalThresholds: { stockAdjustment: 5000, stockClearance: 10000, expenseOverLimit: 0 },
    reminderDays: [30, 15, 7], jobCardApprovalLimit: 10000, requireLoadingMilestones: false, aiEnabled: true, plannedCostPerKm: 30,
  }
}

function rngFactory(seed: number) {
  let a = seed
  return () => { a |= 0; a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
}

const CUST: Record<string, { customer: string; city: string; address: string; lat: number; lng: number }> = {
  gur: { customer: 'Sharma Building Traders', city: 'Gurugram', address: 'Sector 37, Gurugram, HR', lat: 28.4595, lng: 77.0266 },
  okh: { customer: 'Mehta Plumbing Depot', city: 'New Delhi', address: 'Okhla Phase II, New Delhi', lat: 28.5355, lng: 77.27 },
  gzb: { customer: 'Kapoor Hardware Hub', city: 'Ghaziabad', address: 'Sahibabad Industrial Area, Ghaziabad, UP', lat: 28.6692, lng: 77.4538 },
  alw: { customer: 'Om Sai Hardware', city: 'Alwar', address: 'MIA Phase 1, Alwar, RJ', lat: 27.553, lng: 76.6346 },
  mth: { customer: 'Rathi Industrial Supplies', city: 'Mathura', address: 'Chhatikara Road, Mathura, UP', lat: 27.4924, lng: 77.6737 },
  kot: { customer: 'Bansal Sanitary Mart', city: 'Kota', address: 'Industrial Estate, Kota, RJ', lat: 25.2138, lng: 75.8648 },
  udp: { customer: 'Singhal Traders', city: 'Udaipur', address: 'Madri Industrial Area, Udaipur, RJ', lat: 24.5854, lng: 73.7125 },
  chi: { customer: 'Kothari Enterprises', city: 'Chittorgarh', address: 'Station Road, Chittorgarh, RJ', lat: 24.8887, lng: 74.6269 },
  ajm: { customer: 'Rajasthan Pipe House', city: 'Ajmer', address: 'Makhupura Industrial Area, Ajmer, RJ', lat: 26.4499, lng: 74.6399 },
  jod: { customer: 'Marudhar Building Mart', city: 'Jodhpur', address: 'Basni Industrial Area, Jodhpur, RJ', lat: 26.2389, lng: 73.0243 },
  srt: { customer: 'Patel Pipes & Fittings', city: 'Surat', address: 'Sachin GIDC, Surat, GJ', lat: 21.1702, lng: 72.8311 },
  vdr: { customer: 'Gujarat Infra Supplies', city: 'Vadodara', address: 'Makarpura GIDC, Vadodara, GJ', lat: 22.3072, lng: 73.1812 },
  rjk: { customer: 'Saurashtra Sanitary House', city: 'Rajkot', address: 'Aji GIDC, Rajkot, GJ', lat: 22.3039, lng: 70.8022 },
  jam: { customer: 'Jamnagar Brass & Pipe Co.', city: 'Jamnagar', address: 'Dared Phase 2, Jamnagar, GJ', lat: 22.4707, lng: 70.0577 },
  nsk: { customer: 'Deccan Agro Distributors', city: 'Nashik', address: 'Ambad MIDC, Nashik, MH', lat: 19.9975, lng: 73.7898 },
  bhw: { customer: 'Naik Constructions Store', city: 'Bhiwandi', address: 'Kalher, Bhiwandi, MH', lat: 19.2813, lng: 73.0483 },
  kop: { customer: 'Shivaji Hardware Mart', city: 'Kolhapur', address: 'Shiroli MIDC, Kolhapur, MH', lat: 16.705, lng: 74.2433 },
}
const PLANTS: Record<string, { code: string; name: string }> = {
  JPR: { code: 'P-JPR', name: 'SFPL Jaipur Dispatch Hub (Sitapura)' },
  BWD: { code: 'P-BWD', name: 'SFPL Bhiwadi Plant' },
  AMD: { code: 'P-SND', name: 'SFPL Sanand Plant' },
  PNQ: { code: 'P-CHK', name: 'SFPL Chakan Plant' },
}
interface Route { stops: string[]; km: number; plazas: string[] }
const ROUTES: Record<string, Route[]> = {
  JPR: [
    { stops: ['kot', 'udp'], km: 830, plazas: ['Shahpura Toll Plaza (NH52)', 'Kherwara Toll Plaza', 'Bhilwara Toll Plaza'] },
    { stops: ['ajm', 'jod'], km: 680, plazas: ['Kishangarh Toll Plaza (NH48)', 'Beawar Toll Plaza', 'Pipar Toll Plaza'] },
  ],
  BWD: [
    { stops: ['gur', 'okh', 'gzb'], km: 320, plazas: ['Manesar Toll Plaza', 'Kherki Daula Toll Plaza', 'Delhi-Noida Toll', 'Shahjahanpur Toll Plaza (NH48)'] },
    { stops: ['alw', 'mth'], km: 410, plazas: ['Shahjahanpur Toll Plaza (NH48)', 'Bhiwadi Toll Plaza', 'Chhata Toll Plaza'] },
  ],
  AMD: [
    { stops: ['srt', 'vdr'], km: 525, plazas: ['Sanand Toll Plaza', 'Vasad Toll Plaza', 'Charoti Toll Plaza (NH48)'] },
    { stops: ['rjk', 'jam'], km: 625, plazas: ['Bagodara Toll Plaza', 'Sayla Toll Plaza', 'Kotda Toll Plaza'] },
  ],
  PNQ: [
    { stops: ['nsk', 'bhw'], km: 530, plazas: ['Khed Shivapur Toll Plaza', 'Talegaon Toll Plaza', 'Panvel Toll Plaza'] },
    { stops: ['kop'], km: 460, plazas: ['Khed Shivapur Toll Plaza', 'Kini Toll Plaza'] },
  ],
}
const STATIONS: Record<string, string[]> = {
  JPR: ['IOCL Sitapura Fuel Station', 'HPCL Shahpura Pump', 'BPCL Kishangarh Highway'],
  BWD: ['BPCL Manesar NH48', 'IOCL Bhiwadi Bypass', 'HPCL Behror Pump'],
  AMD: ['Reliance BP Vasad', 'IOCL Sanand GIDC', 'Nayara Hazira Road, Surat'],
  PNQ: ['IOCL Khopoli Highway', 'HPCL Chakan MIDC', 'BPCL Talegaon Pump'],
}
const MILEAGE: Record<string, number> = { 'Truck 10W': 3.4, 'Truck 6W': 4.6, LCV: 8.0 }

export function seedDb(T: string): Db {
  const rnd = rngFactory(20260101)
  const pick = <X,>(a: X[]) => a[Math.floor(rnd() * a.length)]
  const ri = (lo: number, hi: number) => lo + Math.floor(rnd() * (hi - lo + 1))
  const counters: Record<string, number> = {}
  const nid = (p: string, start = 1) => { counters[p] = (counters[p] ?? start - 1) + 1; return `${p}-${String(counters[p]).padStart(4, '0')}` }

  const branches = [
    { code: 'JPR', name: 'Jaipur', state: 'Rajasthan', lat: 26.8467, lng: 75.8062 },
    { code: 'BWD', name: 'Bhiwadi', state: 'Rajasthan', lat: 28.2102, lng: 76.8601 },
    { code: 'AMD', name: 'Ahmedabad (Sanand)', state: 'Gujarat', lat: 22.9923, lng: 72.3809 },
    { code: 'PNQ', name: 'Pune (Chakan)', state: 'Maharashtra', lat: 18.7603, lng: 73.8631 },
  ]
  const locations = Object.values(CUST).map((c, i) => ({ code: `LOC-${100 + i}`, name: c.customer, city: c.city, state: '', lat: c.lat, lng: c.lng }))

  // ---------- Vendors ----------
  const vendors: Vendor[] = [
    { id: 'V-01', code: 'VND-1001', name: 'Marwar Roadlines', contact: 'Dinesh Rathore', phone: '9414011122', gstin: '08AAKFM4521C1ZP', city: 'Jodhpur', status: 'active', ratePerKm: 38, contractUntil: addDays(T, 210) },
    { id: 'V-02', code: 'VND-1002', name: 'Shree Balaji Transport', contact: 'Hasmukh Patel', phone: '9824033445', gstin: '24AAGCS7712M1Z3', city: 'Ahmedabad', status: 'active', ratePerKm: 36, contractUntil: addDays(T, 150) },
    { id: 'V-03', code: 'VND-1003', name: 'Gupta Carriers', contact: 'Anil Gupta', phone: '9810055671', gstin: '06AAEPG3390F1ZK', city: 'Gurugram', status: 'active', ratePerKm: 40, contractUntil: addDays(T, 95) },
    { id: 'V-04', code: 'VND-1004', name: 'Kisan Freight Movers', contact: 'Mahesh Tomar', phone: '9719077300', gstin: '09AABCK1845D1ZQ', city: 'Agra', status: 'hold', ratePerKm: 35, contractUntil: addDays(T, -30) },
  ]

  // ---------- Vehicles ----------
  const V = (n: number, regNo: string, ownership: 'own' | 'hired', type: string, make: string, model: string, branch: string, vendorId?: string): Vehicle => ({
    id: `VH-${String(n).padStart(2, '0')}`, regNo, ownership, type, wheels: type === 'Truck 10W' ? 10 : type === 'Truck 6W' ? 6 : 4,
    capacityT: type === 'Truck 10W' ? 25 : type === 'Truck 6W' ? 16 : 7, fuelType: 'Diesel', make, model, branch, vendorId,
    status: 'active', gpsId: `GPS-${7000 + n}`, fastagId: `FT-34161FA8${200 + n}`, odometer: 0,
    monthlyTargetKm: type === 'Truck 10W' ? 6500 : type === 'Truck 6W' ? 5500 : 3800,
  })
  const vehicles: Vehicle[] = [
    V(1, 'RJ14 GB 1234', 'own', 'Truck 10W', 'Tata', 'Prima 4025.S', 'JPR'),
    V(2, 'RJ14 GB 2288', 'own', 'Truck 10W', 'Ashok Leyland', 'AVTR 4825', 'JPR'),
    V(3, 'RJ14 GC 4412', 'own', 'Truck 6W', 'Eicher', 'Pro 6016', 'JPR'),
    V(4, 'RJ14 GC 7781', 'own', 'Truck 6W', 'Tata', 'LPT 1612', 'JPR'),
    V(5, 'RJ14 GD 3095', 'own', 'LCV', 'Tata', 'Intra V50', 'JPR'),
    V(6, 'RJ02 GB 6140', 'own', 'Truck 10W', 'BharatBenz', '3128R', 'BWD'),
    V(7, 'RJ02 GA 9013', 'own', 'Truck 6W', 'Eicher', 'Pro 6019', 'BWD'),
    V(8, 'GJ01 KT 7712', 'own', 'Truck 10W', 'Tata', 'Signa 4825.T', 'AMD'),
    V(9, 'GJ01 KU 3304', 'own', 'Truck 6W', 'Ashok Leyland', 'Boss 1616', 'AMD'),
    V(10, 'MH12 QR 8801', 'own', 'Truck 10W', 'BharatBenz', '2823R', 'PNQ'),
    V(11, 'MH12 PL 1177', 'own', 'LCV', 'Mahindra', 'Furio 7', 'PNQ'),
    V(12, 'RJ19 GB 5521', 'hired', 'Truck 10W', 'Tata', 'Prima 4028.S', 'JPR', 'V-01'),
    V(13, 'RJ19 GA 3342', 'hired', 'Truck 6W', 'Ashok Leyland', 'Ecomet 1615', 'JPR', 'V-01'),
    V(14, 'RJ19 GC 8710', 'hired', 'Truck 10W', 'BharatBenz', '3523R', 'JPR', 'V-01'),
    V(15, 'GJ27 TD 9054', 'hired', 'Truck 10W', 'Tata', 'Signa 4825', 'AMD', 'V-02'),
    V(16, 'GJ27 TE 1126', 'hired', 'Truck 6W', 'Eicher', 'Pro 6016', 'AMD', 'V-02'),
    V(17, 'HR55 AF 9921', 'hired', 'Truck 10W', 'Ashok Leyland', 'AVTR 3520', 'BWD', 'V-03'),
    V(18, 'UP80 FT 3320', 'hired', 'Truck 10W', 'Tata', 'Prima 3530.K', 'BWD', 'V-04'),
  ]
  vehicles[4].fuelType = 'CNG'
  const veh = (n: number) => vehicles[n - 1]

  // ---------- Drivers ----------
  const D = (n: number, name: string, branch: string, vendorId?: string): Driver => ({
    id: `D-${String(n).padStart(2, '0')}`, empNo: vendorId ? `VND-D${n}` : `EMP-${4100 + n}`, name,
    phone: `98${String(29000000 + n * 133771).slice(0, 8)}`, branch, vendorId, licenceClass: 'HMV', status: 'active', pin: '1234',
  })
  const drivers: Driver[] = [
    D(1, 'Ramesh Chauhan', 'JPR'), D(2, 'Sukhdev Singh', 'JPR'), D(3, 'Prakash Yadav', 'JPR'), D(4, 'Imran Khan', 'JPR'),
    D(5, 'Bhanwar Lal', 'JPR'), D(6, 'Mohan Lal', 'BWD'), D(7, 'Dilip Parmar', 'BWD'), D(8, 'Kiran Solanki', 'AMD'),
    D(9, 'Harpal Singh', 'AMD'), D(10, 'Ganesh Patil', 'PNQ'), D(11, 'Santosh More', 'PNQ'),
    D(12, 'Mangilal Rathore', 'JPR', 'V-01'), D(13, 'Pappu Ram', 'JPR', 'V-01'), D(14, 'Sawai Singh', 'JPR', 'V-01'),
    D(15, 'Jignesh Desai', 'AMD', 'V-02'), D(16, 'Hitesh Rabari', 'AMD', 'V-02'), D(17, 'Sandeep Malik', 'BWD', 'V-03'),
    D(18, 'Rafiq Ansari', 'BWD', 'V-04'),
  ]

  // ---------- Documents (all expiry dates relative to T) ----------
  const docs: Doc[] = []
  const addDoc = (ownerType: Doc['ownerType'], ownerId: string, kind: string, expiryOffset: number | null, number: string, versions = 1) => {
    const vs = []
    for (let i = 0; i < versions; i++) {
      const last = i === versions - 1
      const exp = expiryOffset == null ? null : last ? addDays(T, expiryOffset) : addDays(T, expiryOffset - 365 * (versions - 1 - i))
      vs.push({
        version: i + 1, number: i === versions - 1 ? number : `${number}-PREV`, issueDate: exp ? addDays(exp, -365) : addDays(T, -900), expiryDate: exp,
        uploadedBy: 'Rakesh Meena', uploadedAt: at(exp ? addDays(exp, -360) : addDays(T, -900), 0, 11), fileName: `${kind.replace(/\W+/g, '_')}_${number.replace(/\W+/g, '')}_v${i + 1}.pdf`,
      })
    }
    docs.push({ id: nid('DOC'), ownerType, ownerId, kind, versions: vs })
  }
  const special: Record<string, number> = {
    'VH-03|Insurance': -12, 'VH-05|PUC': 20, 'VH-09|Permit': 8, 'VH-13|Fitness': 26, 'VH-18|Permit': -45,
  }
  vehicles.forEach((v, i) => {
    for (const kind of ['RC', 'Insurance', 'Permit', 'Fitness', 'PUC', 'Road Tax']) {
      const off = special[`${v.id}|${kind}`] ?? (kind === 'RC' ? 2400 + i * 11 : 70 + ((i * 53 + kind.length * 41) % 330))
      addDoc('vehicle', v.id, kind, off, `${kind === 'Insurance' ? 'POL' : kind.slice(0, 3).toUpperCase()}/${v.regNo.replace(/\s/g, '')}/${2500 + i}`, kind === 'Insurance' || kind === 'PUC' ? 2 : 1)
    }
  })
  drivers.forEach((d, i) => addDoc('driver', d.id, 'Driving Licence', d.id === 'D-10' ? 18 : d.id === 'D-09' ? -5 : 240 + i * 37, `DL-${d.branch}-${14 + i}20${100000 + i * 331}`))
  drivers.forEach((d, i) => addDoc('driver', d.id, 'Medical Certificate', 120 + i * 9, `MED/${d.empNo}`))
  vendors.forEach((v, i) => { addDoc('vendor', v.id, 'GST Certificate', null, v.gstin); addDoc('vendor', v.id, 'Contract', v.id === 'V-04' ? -30 : 150 + i * 30, `AGR/${v.code}`) })

  // ---------- Attendance (today + previous 6 days) ----------
  const attendance: Attendance[] = []
  const BR = Object.fromEntries(branches.map(b => [b.code, b])) as Record<string, { lat: number; lng: number }>
  for (let off = -6; off <= 0; off++) {
    const date = addDays(T, off)
    for (const d of drivers) {
      if (off === 0 && d.id === 'D-11') continue          // not yet marked today: demo driver for self-attendance (DEMO-03)
      let status: Attendance['status'] = 'present'
      if (off === 0 && d.id === 'D-06') status = 'leave'
      else if (off === 0 && d.id === 'D-09') status = 'absent'
      else if (off < 0 && (Number(d.id.slice(2)) + off * 3 + 30) % 11 === 0) status = 'leave'
      const b = BR[d.branch]
      const far = off === 0 && d.id === 'D-04'          // geo-validation exception
      const office = d.id === 'D-02' && off === 0
      const rec: Attendance = {
        id: nid('ATT'), driverId: d.id, date, status, branch: d.branch, source: office ? 'office' : 'mobile',
        markedBy: office ? 'Rakesh Meena' : d.name, eventTime: at(date, 0, 5.5 + (Number(d.id.slice(2)) % 4) * 0.25), corrections: [],
      }
      if (status === 'present' && !office) { rec.lat = b.lat + (far ? 0.013 : 0.0006); rec.lng = b.lng; rec.distanceM = far ? 1450 : 60 + (Number(d.id.slice(2)) % 5) * 70; rec.geoValid = !far }
      attendance.push(rec)
    }
  }

  // ---------- Trips ----------
  const trips: Trip[] = []
  const expenses: Expense[] = []
  const feed: FeedTxn[] = []
  const odo: Record<string, number> = {}
  vehicles.forEach((v, i) => { odo[v.id] = 82000 + i * 9137 })

  const mkStops = (keys: string[]): Stop[] => keys.map((k, i) => ({
    id: nid('STP'), seq: i + 1, originalSeq: i + 1, dcLine: `${10 + i * 10}`, customer: CUST[k].customer, city: CUST[k].city,
    address: CUST[k].address, lat: CUST[k].lat, lng: CUST[k].lng, qty: `${ri(4, 9)} t / ${ri(80, 300)} pcs`, status: 'pending',
  }))
  const baseTrip = (branch: string, route: Route, date: string, startH: number, durH: number, ownership: 'own' | 'hired', vehicleType: string): Trip => {
    const plant = PLANTS[branch]
    const id = nid('TRIP', 2001)
    return {
      id, tripNo: id.replace('TRIP', 'TR'), dcNo: `DC-45${String(ri(10000, 99999))}`, origin: 'erp', bu: pick(['Building Products', 'Industrial Products']), branch,
      plantCode: plant.code, plantName: plant.name,
      destinationSummary: route.stops.map(k => CUST[k].city).join(' → '), loadT: ri(10, 15) + (vehicleType === 'Truck 10W' ? 4 : 0),
      material: pick(['uPVC pipes & fittings', 'GI pipes', 'Sanitaryware (packed)', 'CPVC fittings', 'Water tanks']),
      plannedStart: at(date, 0, startH), plannedEnd: at(date, 0, startH + durH), vehicleType, ownership, status: 'planned', sheetStatus: 'open',
      stops: mkStops(route.stops), milestones: [], plannedKm: route.km, targetKm: route.km + 20, approvedExtraKm: 0,
      erpStatus: 'not_sent', exceptions: [], seqRevisions: [], amendments: [], createdBy: 'ERP Sync', createdAt: at(date, -1, 16), version: 1,
    }
  }
  const assign = (t: Trip, v: Vehicle, d: Driver) => { t.vehicleId = v.id; t.driverId = d.id; t.vendorId = v.vendorId; t.ownership = v.ownership; t.status = 'allocated' }
  const drvOf = (v: Vehicle) => drivers[Number(v.id.slice(3)) - 1]
  const finish = (t: Trip, v: Vehicle, d: Driver, date: string, startH: number, actual: number, sheet: Trip['sheetStatus'], age: number) => {
    t.openingKm = odo[v.id]; t.closingKm = odo[v.id] + actual; odo[v.id] += actual
    t.status = 'closed'; t.sheetStatus = sheet
    t.startedAt = at(date, 0, startH + 0.6); t.closedAt = at(date, 0, startH + t.plannedKm / 38 + 2.2)
    t.erpStatus = sheet === 'posted' ? 'posted' : 'not_sent'; t.erpTripRef = sheet === 'posted' ? `ERP-TS-${ri(88000, 99999)}` : undefined
    t.stops.forEach((s, i) => {
      s.status = 'delivered'; s.deliveredAt = at(date, 0, startH + 2.5 + i * 2.1); s.arrivedAt = addHours(s.deliveredAt, -0.4)
      s.km = Math.round(t.plannedKm * (i + 1) / (t.stops.length + 1)); s.photo = 'pod.jpg'; s.podNo = `POD-${ri(1000, 9999)}`
    })
    t.milestones = [
      { id: nid('MS'), type: 'trip_start', km: t.openingKm, eventTime: t.startedAt, syncTime: t.startedAt, by: d.name, device: `DEV-${d.id}` },
      ...t.stops.map(s => ({ id: nid('MS'), type: 'stop_delivery' as const, stopId: s.id, km: t.openingKm! + (s.km ?? 0), eventTime: s.deliveredAt!, syncTime: s.deliveredAt, by: d.name, device: `DEV-${d.id}` })),
      { id: nid('MS'), type: 'trip_close', km: t.closingKm, eventTime: t.closedAt, syncTime: t.closedAt, by: d.name, device: `DEV-${d.id}` },
    ]
    void age
  }

  const feedFor = (v: Vehicle, type: 'fastag' | 'fuel', ref: string, dt: string, amount: number, where: string, matched?: string, note?: string) =>
    feed.push({ id: nid('FD'), type, ref, regNo: v.regNo, dateTime: dt, amount, where, matchedExpenseId: matched, note })
  const addFuel = (t: Trip, v: Vehicle, d: Driver, km: number, dt: string, ageDays: number, status: Expense['status'] = 'approved') => {
    const litres = Math.round((km / MILEAGE[v.type]) * 10 + ri(-8, 8)) / 10
    const rate = Math.round((90.2 + (ri(0, 14) / 10)) * 100) / 100
    const amount = Math.round(litres * rate)
    const posted = ageDays > 3
    const id = nid('EXP')
    const e: Expense = {
      id, expNo: id.replace('EXP', 'EX'), kind: 'fuel', head: 'Fuel / Diesel', vehicleId: v.id, tripId: t.id, driverId: d.id, dateTime: dt, amount,
      mode: v.ownership === 'own' ? 'fuel_card' : 'cash', litres, rate, odometer: (t.openingKm ?? odo[v.id]) + Math.round(km * 0.4), station: pick(STATIONS[t.branch]),
      fuelType: v.fuelType, invoiceNo: `INV-${ri(70000, 99999)}`, evidence: ['bill.jpg'], status, erpStatus: status === 'approved' ? (posted ? 'posted' : 'not_sent') : 'not_sent',
      erpDocNo: status === 'approved' && posted ? `ERP-JV-${ri(310000, 349999)}` : undefined, costCentre: `CC-${t.branch}01`, source: v.ownership === 'own' ? 'fuel_card' : 'driver_app',
      flags: [], createdBy: d.name, eventTime: dt, syncTime: dt, version: 1,
    }
    expenses.push(e); return e
  }
  const addToll = (t: Trip, v: Vehicle, d: Driver, dt: string, plaza: string, ageDays: number) => {
    const amount = pick([95, 135, 185, 240, 310, 455, 520, 680])
    const txnId = `FT${ri(100000000, 999999999)}`
    const posted = ageDays > 3
    const id = nid('EXP')
    const e: Expense = {
      id, expNo: id.replace('EXP', 'EX'), kind: 'fastag', head: 'FASTag / Toll', vehicleId: v.id, tripId: t.id, driverId: d.id, dateTime: dt, amount, mode: 'fastag',
      plaza, txnId, evidence: [], status: 'approved', erpStatus: posted ? 'posted' : 'not_sent', erpDocNo: posted ? `ERP-JV-${ri(310000, 349999)}` : undefined,
      costCentre: `CC-${t.branch}01`, source: 'fastag_feed', flags: [], createdBy: 'FASTag feed', eventTime: dt, syncTime: dt, version: 1,
    }
    expenses.push(e); feedFor(v, 'fastag', txnId, dt, amount, plaza, e.id); return e
  }
  const addTripExp = (t: Trip, v: Vehicle, d: Driver, head: string, amount: number, dt: string, ageDays: number, status: Expense['status'] = 'approved') => {
    const posted = ageDays > 3
    const id = nid('EXP')
    const e: Expense = {
      id, expNo: id.replace('EXP', 'EX'), kind: 'trip', head, vehicleId: v.id, tripId: t.id, driverId: d.id, dateTime: dt, amount, mode: 'advance',
      evidence: head === 'Driver Bata / Allowance' ? [] : ['receipt.jpg'], status, erpStatus: status === 'approved' ? (posted ? 'posted' : 'not_sent') : 'not_sent',
      erpDocNo: status === 'approved' && posted ? `ERP-JV-${ri(310000, 349999)}` : undefined, costCentre: `CC-${t.branch}01`, source: 'driver_app', flags: [],
      createdBy: d.name, eventTime: dt, syncTime: dt, version: 1,
    }
    expenses.push(e); return e
  }

  // 1) History: ~28 days of closed trips with expenses (one trip per vehicle per day, so no overlaps)
  // (vehicle, day) slots taken by the deliberate exception trips below; history must not double-book them
  const reserved = new Set(['VH-10|-1', 'VH-14|-3', 'VH-01|-4', 'VH-15|-1', 'VH-09|-1', 'VH-08|-1'])
  for (let off = -28; off <= -1; off++) {
    const date = addDays(T, off), age = -off
    const n = 3 + (Math.abs(off) % 2)
    const used = new Set<string>()
    for (let k = 0; k < n; k++) {
      let idx = (Math.abs(off) * 5 + k * 7 + 2) % vehicles.length
      let guard = 0
      const blocked = (id: string) => used.has(id) || id === 'VH-04' || (id === 'VH-18' && off > -20) || reserved.has(`${id}|${off}`)
      while (blocked(vehicles[idx].id) && guard++ < 30) idx = (idx + 1) % vehicles.length
      const v = vehicles[idx]; used.add(v.id)
      const d = drvOf(v)
      const route = pick(ROUTES[v.branch])
      const startH = 5.5 + k * 0.75
      // planned window capped at 20h so a vehicle is always free again for its next-day trip
      const t = baseTrip(v.branch, route, date, startH, Math.min(20, route.km / 38 + 2.5), v.ownership, v.type)
      assign(t, v, d)
      const actual = route.km + ri(-12, 18)
      finish(t, v, d, date, startH, actual, age > 3 ? 'posted' : age > 1 ? 'approved' : 'submitted', age)
      trips.push(t)
      addFuel(t, v, d, actual, at(date, 0, 7), age)
      if (actual > 600) addFuel(t, v, d, actual * 0.4, at(date, 0, 14), age)
      route.plazas.slice(0, t.stops.length + 1).forEach((p, i) => addToll(t, v, d, at(date, 0, 7 + i * 2.4), p, age))
      addTripExp(t, v, d, 'Driver Bata / Allowance', 500 + (k % 2) * 100, at(date, 0, 18), age)
      if (k === 0 && off % 3 === 0) addTripExp(t, v, d, 'Loading / Unloading', 700 + ri(0, 4) * 100, at(date, 0, 10), age)
    }
  }

  // 2) Special history trips (exceptions)
  // KM overrun without extension (VH-10 yesterday): target 540 vs actual 628
  {
    const v = veh(10), d = drvOf(v), date = addDays(T, -1), route = ROUTES.PNQ[0]
    const t = baseTrip('PNQ', route, date, 6, 12, 'own', v.type); assign(t, v, d); t.targetKm = 540
    finish(t, v, d, date, 6, 628, 'submitted', 1); trips.push(t)
    addFuel(t, v, d, 628, at(date, 0, 8), 1); addTripExp(t, v, d, 'Driver Bata / Allowance', 600, at(date, 0, 20), 1)
  }
  // Extension approved earlier (hired VH-14, 3 days ago)
  let tExt: Trip
  {
    const v = veh(14), d = drvOf(v), date = addDays(T, -3), route = ROUTES.JPR[1]
    const t = baseTrip('JPR', route, date, 6, 13, 'hired', v.type); assign(t, v, d); t.targetKm = 700; t.approvedExtraKm = 40
    finish(t, v, d, date, 6, 722, 'approved', 3); trips.push(t); tExt = t
    addFuel(t, v, d, 722, at(date, 0, 8), 3); addTripExp(t, v, d, 'Driver Bata / Allowance', 600, at(date, 0, 19), 3)
  }
  // ERP trip-sheet posting failed (VH-01, 4 days ago)
  let tErp: Trip
  {
    const v = veh(1), d = drvOf(v), date = addDays(T, -4), route = ROUTES.JPR[0]
    const t = baseTrip('JPR', route, date, 5.5, 15, 'own', v.type); assign(t, v, d)
    finish(t, v, d, date, 5.5, 846, 'approved', 4)
    t.erpStatus = 'failed'; t.erpError = `ERP-409: Trip sheet already exists for DC ${t.dcNo}`; trips.push(t); tErp = t
    addFuel(t, v, d, 846, at(date, 0, 8), 4)
  }
  // Closed yesterday, submitted: hired VH-15 and own VH-09 (primary DEMO-06 candidate)
  {
    const v = veh(15), d = drvOf(v), date = addDays(T, -1), route = ROUTES.AMD[0]
    const t = baseTrip('AMD', route, date, 6, 12, 'hired', v.type); assign(t, v, d); finish(t, v, d, date, 6, 531, 'submitted', 1); trips.push(t)
    addFuel(t, v, d, 531, at(date, 0, 7.5), 1); addTripExp(t, v, d, 'Driver Bata / Allowance', 600, at(date, 0, 18), 1)
  }
  let tDemo06: Trip
  {
    const v = veh(9), d = drvOf(v), date = addDays(T, -1), route = ROUTES.AMD[1]
    const t = baseTrip('AMD', route, date, 6, 12, 'own', v.type); assign(t, v, d); finish(t, v, d, date, 6, 641, 'submitted', 1); trips.push(t); tDemo06 = t
    addFuel(t, v, d, 641, at(date, 0, 7.5), 1); addTripExp(t, v, d, 'Driver Bata / Allowance', 600, at(date, 0, 19), 1)
  }

  // 3) Today's operational trips (dashboard R-01)
  const mkToday = (v: Vehicle, startOff: number, startH: number, durH: number, routeIdx: number, status: Trip['status']) => {
    const d = drvOf(v), date = addDays(T, startOff), route = ROUTES[v.branch][routeIdx]
    const t = baseTrip(v.branch, route, date, startH, durH, v.ownership, v.type)
    assign(t, v, d); t.status = status
    if (status !== 'allocated') {
      t.openingKm = odo[v.id]; t.startedAt = at(date, 0, startH + 0.5)
      t.milestones.push({ id: nid('MS'), type: 'trip_start', km: t.openingKm, eventTime: t.startedAt, syncTime: t.startedAt, by: d.name, device: `DEV-${d.id}`, gps: `${CUST[route.stops[0]].lat.toFixed(3)},${CUST[route.stops[0]].lng.toFixed(3)}` })
    }
    trips.push(t); return t
  }
  mkToday(veh(1), 0, 14, 7, 1, 'allocated')                                // allocated, not started (overlap-exception demo)
  { const t = mkToday(veh(2), 0, 6, 12, 0, 'started')                      // started, loaded
    t.milestones.push({ id: nid('MS'), type: 'loading_done', eventTime: addHours(t.startedAt!, 0.8), syncTime: addHours(t.startedAt!, 0.8), by: 'Sukhdev Singh', km: t.openingKm }) }
  { const t = mkToday(veh(12), 0, 5.5, 14, 1, 'in_transit'); const s = t.stops[0]   // hired, 1 of 2 delivered
    s.status = 'delivered'; s.deliveredAt = at(T, 0, 9.5); s.arrivedAt = at(T, 0, 9.2); s.km = 135; s.photo = 'pod.jpg'; s.podNo = 'POD-5520'
    t.milestones.push({ id: nid('MS'), type: 'stop_delivery', stopId: s.id, km: t.openingKm! + 135, eventTime: s.deliveredAt, syncTime: s.deliveredAt, by: 'Mangilal Rathore', device: 'DEV-D-12' }) }
  let tDelayed: Trip
  { const t = mkToday(veh(8), -1, 14, 8, 0, 'in_transit'); tDelayed = t        // delayed: started yesterday, still en route
    t.delayedReason = 'Tyre burst on NH48, recovered'; const s = t.stops[0]; s.status = 'delivered'; s.deliveredAt = at(T, -1, 21); s.km = 265; s.photo = 'pod.jpg'; t.targetKm = 560 }
  { const t = mkToday(veh(7), 0, 5, 9, 1, 'delivered'); t.stops.forEach((s, i) => { s.status = 'delivered'; s.deliveredAt = at(T, 0, 8 + i * 2); s.km = 150 + i * 120; s.photo = 'pod.jpg' }) }
  { const t = baseTrip('BWD', ROUTES.BWD[1], T, 16, 8, 'own', 'Truck 6W'); t.loadT = 11; trips.push(t) }   // planned today, unallocated (for the dispatcher)

  vehicles.forEach(v => { v.odometer = odo[v.id] })

  // ---------- ERP DC inbox (DEMO-01/02) ----------
  const dcLines = (keys: string[]) => keys.map((k, i) => ({ line: `${10 + i * 10}`, customer: CUST[k].customer, city: CUST[k].city, address: CUST[k].address, lat: CUST[k].lat, lng: CUST[k].lng, qty: `${ri(4, 8)} t / ${ri(90, 280)} pcs`, seq: i + 1 }))
  const mkDc = (no: string, branch: string, keys: string[], km: number, loadT: number, vt: string, own: 'own' | 'hired', h: number): ErpDc => ({
    id: nid('DCI'), dcNo: no, bu: 'Building Products', plantCode: PLANTS[branch].code, plantName: PLANTS[branch].name, branch,
    material: 'uPVC pipes & fittings', loadT, plannedStart: at(T, 1, h), vehicleType: vt, ownership: own, plannedKm: km, lines: dcLines(keys), status: 'new',
  })
  const erpDcs = [
    mkDc('DC-4500123', 'BWD', ['gur', 'okh', 'gzb'], 320, 18, 'Truck 10W', 'own', 6),
    mkDc('DC-4500124', 'JPR', ['kot', 'udp', 'chi'], 780, 14, 'Truck 6W', 'hired', 5.5),
    mkDc('DC-4500125', 'AMD', ['srt', 'vdr'], 525, 22, 'Truck 10W', 'own', 6),
    mkDc('DC-4500126', 'PNQ', ['nsk', 'bhw'], 530, 20, 'Truck 10W', 'own', 6.5),
  ]

  // ---------- Seeded expense exceptions ----------
  // Duplicate fuel entry (same vehicle / date / amount / invoice) on the VH-09 trip
  {
    const first = expenses.find(e => e.tripId === tDemo06.id && e.kind === 'fuel')!
    first.invoiceNo = 'INV-88213'
    const id = nid('EXP')
    expenses.push({ ...first, id, expNo: id.replace('EXP', 'EX'), status: 'submitted', erpStatus: 'not_sent', erpDocNo: undefined, flags: ['DUPLICATE'], duplicateOfId: first.id, source: 'driver_app', createdBy: 'Kiran Solanki', mode: 'cash', eventTime: addHours(first.eventTime, 3), syncTime: addHours(first.eventTime, 3) })
  }
  // Failed ERP posting on a recent approved fuel expense
  {
    const e = expenses.find(x => x.kind === 'fuel' && x.status === 'approved' && x.erpStatus === 'not_sent' && x.vehicleId !== 'VH-09')
    if (e) { e.erpStatus = 'failed'; e.erpError = 'ERP-422: Cost centre CC-JPR01 is inactive for period'; e.costCentre = 'CC-JPR01' }
  }
  const tIn = trips.find(t => t.status === 'in_transit' && t.vehicleId === 'VH-12')!
  const tStarted = trips.find(t => t.status === 'started')!
  const tDeliv = trips.find(t => t.status === 'delivered')!
  const overLimitExp = addTripExp(tIn, veh(12), drvOf(veh(12)), 'Repair / Breakdown', 8400, at(T, 0, 11), 0, 'submitted')
  overLimitExp.flags.push('OVER_LIMIT')

  // Un-imported provider feed lines (DEMO-08 inbox), incl. unmatched FASTag items
  feedFor(veh(2), 'fastag', `FT${ri(100000000, 999999999)}`, at(T, 0, 7.2), 310, 'Shahpura Toll Plaza (NH52)', undefined, tStarted.tripNo)
  feedFor(veh(2), 'fastag', `FT${ri(100000000, 999999999)}`, at(T, 0, 9.4), 185, 'Kherwara Toll Plaza')
  feedFor(veh(12), 'fastag', `FT${ri(100000000, 999999999)}`, at(T, 0, 7.8), 240, 'Kishangarh Toll Plaza (NH48)')
  feedFor(veh(4), 'fastag', `FT${ri(100000000, 999999999)}`, at(T, -1, 15.1), 135, 'Kherki Daula Toll Plaza', undefined, 'No trip on this vehicle in window')     // unmatched: known vehicle, no trip
  feed.push({ id: nid('FD'), type: 'fastag', ref: `FT${ri(100000000, 999999999)}`, regNo: 'RJ14 GB 9999', dateTime: at(T, -1, 11.3), amount: 520, where: 'Manesar Toll Plaza', note: 'Tag not mapped to any vehicle' })   // unmatched: unknown tag
  feedFor(veh(2), 'fuel', `FC${ri(500000, 599999)}`, at(T, 0, 6.9), 11880, 'HPCL Shahpura Pump')
  feedFor(veh(12), 'fuel', `FC${ri(500000, 599999)}`, at(T, 0, 7.6), 9640, 'IOCL Sitapura Fuel Station')
  feedFor(veh(8), 'fuel', `FC${ri(500000, 599999)}`, at(T, -1, 14.4), 10325, 'Nayara Hazira Road, Surat')

  // ---------- Advances ----------
  const advances = [tIn, tStarted, tDeliv].map((t, i) => ({
    id: nid('ADV'), tripId: t.id, driverId: t.driverId!, amount: [5000, 4000, 3500][i], paidOn: T, ref: `PAY-${ri(20000, 29999)}`, mode: 'cash' as const, status: 'open' as const, settlements: [] as Advance['settlements'],
  }))

  // ---------- Approvals ----------
  const approvals: Approval[] = []
  const hist = (by: string, role: Approval['history'][number]['role'], action: Approval['history'][number]['action'], comment: string, off: number, h: number) => ({ at: at(T, off, h), by, role, action, comment })
  approvals.push({
    id: nid('APR'), type: 'km_extension', refId: tDelayed.id, refLabel: tDelayed.tripNo, requestedBy: 'Rakesh Meena', requestedAt: at(T, 0, 8.5),
    reason: 'Diversion via Bardoli due to NH48 closure after tyre burst recovery', details: { 'Current target KM': tDelayed.targetKm, 'Requested additional KM': 60, Vehicle: 'GJ01 KT 7712' },
    approverRole: 'approver', status: 'pending', history: [hist('Rakesh Meena', 'dispatcher', 'submitted', 'Diversion cleared by branch head', 0, 8.5)],
  })
  approvals.push({
    id: nid('APR'), type: 'km_extension', refId: tExt.id, refLabel: tExt.tripNo, requestedBy: 'Rakesh Meena', requestedAt: at(T, -4, 17),
    reason: 'Customer site relocation in Jodhpur (additional 38 KM)', details: { 'Current target KM': 700, 'Requested additional KM': 40, Vehicle: 'RJ19 GC 8710' },
    approverRole: 'approver', status: 'approved', history: [hist('Rakesh Meena', 'dispatcher', 'submitted', 'Site relocated, customer email attached', -4, 17), hist('Anita Sharma', 'approver', 'approved', 'Approved +40 KM. Update customer master.', -3, 9.2)],
  })
  approvals.push({
    id: nid('APR'), type: 'expense_over_limit', refId: overLimitExp.id, refLabel: `${overLimitExp.expNo} · Repair / Breakdown`, requestedBy: 'Mangilal Rathore', requestedAt: at(T, 0, 11.2),
    reason: 'Clutch cable replaced at roadside garage, Beawar', details: { Head: 'Repair / Breakdown', Amount: 8400, Limit: 5000, Vehicle: 'RJ19 GB 5521' },
    approverRole: 'approver', status: 'pending', history: [hist('Mangilal Rathore', 'driver', 'submitted', 'Garage bill attached', 0, 11.2)], amount: 8400,
  })
  approvals.push({
    id: nid('APR'), type: 'stop_sequence', refId: tExt.id, refLabel: tExt.tripNo, requestedBy: 'Rakesh Meena', requestedAt: at(T, -5, 16),
    reason: 'Customer asked Jodhpur drop first (godown closing early)', details: { 'Original order': 'Ajmer → Jodhpur', 'Revised order': 'Jodhpur → Ajmer' },
    approverRole: 'approver', status: 'rejected', history: [hist('Rakesh Meena', 'dispatcher', 'submitted', 'Customer call logged', -5, 16), hist('Anita Sharma', 'approver', 'rejected', 'Not viable: keep DC sequence.', -5, 18)],
  })

  // ---------- Inventory, tyres, maintenance, workshop ----------
  const items: Item[] = ([
    ['ENG-15W40-L', 'Engine oil 15W-40 (litre)', 'Lubricants', 'L', 120, 410], ['FLT-OIL-TT', 'Oil filter (Tata/AL)', 'Filters', 'Nos', 10, 380],
    ['FLT-AIR-TT', 'Air filter element', 'Filters', 'Nos', 8, 1150], ['BRK-LNR-RR', 'Brake liner set (rear)', 'Brakes', 'Set', 6, 3200],
    ['CLT-PLT-380', 'Clutch plate 380mm', 'Transmission', 'Nos', 3, 5400], ['BAT-12V-150', 'Battery 12V 150Ah', 'Electrical', 'Nos', 4, 9800],
    ['WPR-BLD-24', 'Wiper blade 24"', 'Body', 'Nos', 10, 260], ['GRS-MP3-KG', 'Grease MP3 (kg)', 'Lubricants', 'Kg', 20, 210],
    ['CLN-COOL-L', 'Coolant (litre)', 'Fluids', 'L', 40, 190], ['BRG-HUB-F', 'Hub bearing (front)', 'Axle', 'Nos', 4, 2850],
  ] as const).map((r, i) => ({ id: `IT-${String(i + 1).padStart(2, '0')}`, code: r[0], name: r[1], category: r[2], uom: r[3], reorderLevel: r[4], store: 'Jaipur Main Store', active: true, rate: r[5] }))
  const stock: StockTxn[] = []
  const rec = [800, 40, 24, 10, 8, 10, 30, 90, 160, 12]
  items.forEach((it, i) => stock.push({ id: nid('STK'), itemId: it.id, type: 'receipt', qty: rec[i], rate: it.rate, date: addDays(T, -40), ref: `GRN-${5200 + i}`, by: 'Suresh Patil', status: 'posted' }))
  const issueQ = [640, 22, 14, 7, 6, 7, 12, 40, 100, 9]   // leaves brake liner (3), clutch plate (2), hub bearing (3) below reorder level
  items.forEach((it, i) => stock.push({ id: nid('STK'), itemId: it.id, type: 'issue', qty: issueQ[i], rate: it.rate, date: addDays(T, -12), ref: `ISS-${6100 + i}`, vehicleId: `VH-0${(i % 5) + 1}`, by: 'Suresh Patil', status: 'posted' }))

  const tyres: Tyre[] = []
  const brands = ['MRF', 'Apollo', 'CEAT', 'JK Tyre']
  const tyreEv = (type: Tyre['history'][number]['type'], off: number, vId: string | undefined, pos: string | undefined, odometer: number | undefined, note: string) => ({ id: nid('TEV'), date: addDays(T, off), type, vehicleId: vId, position: pos, odometer, note, by: 'Suresh Patil' })
  const fit = (vId: string, pos: string, i: number) => {
    const v = veh(Number(vId.slice(3)))
    const fo = v.odometer - 9000 - i * 700
    const ty: Tyre = { id: `TY-${tyres.length + 1}`, tyreNo: `${brands[i % 4].slice(0, 3).toUpperCase()}-25-${String(4800 + tyres.length * 17).padStart(6, '0')}`, brand: brands[i % 4], size: v.type === 'LCV' ? '185R14' : '295/80 R22.5', purchaseDate: addDays(T, -180 - i * 4), cost: v.type === 'LCV' ? 6200 : 24800, status: 'fitted', vehicleId: vId, position: pos, fitOdometer: fo, kmRunPrior: 0, treadMm: 11 - (i % 5), history: [] }
    ty.history = [tyreEv('purchase', -180 - i * 4, undefined, undefined, undefined, 'Purchased, GRN received'), tyreEv('fit', -60 - i * 2, vId, pos, fo, 'Fitted new')]
    tyres.push(ty)
  }
  ;['FL', 'FR', 'R1LO', 'R1RO'].forEach((p, i) => fit('VH-01', p, i))
  ;['FL', 'FR'].forEach((p, i) => fit('VH-02', p, i + 4))
  ;['FL', 'FR', 'RL', 'RR'].forEach((p, i) => fit('VH-05', p, i + 6))
  for (let i = 0; i < 4; i++) {
    tyres.push({ id: `TY-${tyres.length + 1}`, tyreNo: `${brands[i].slice(0, 3).toUpperCase()}-25-${String(5100 + i * 13).padStart(6, '0')}`, brand: brands[i], size: '295/80 R22.5', purchaseDate: addDays(T, -20), cost: 25400, status: 'in_store', kmRunPrior: 0, treadMm: 16, history: [tyreEv('purchase', -20, undefined, undefined, undefined, 'Purchased, GRN received')] })
  }
  tyres.push({ id: `TY-${tyres.length + 1}`, tyreNo: 'APO-24-003871', brand: 'Apollo', size: '295/80 R22.5', purchaseDate: addDays(T, -520), cost: 23900, status: 'retreading', kmRunPrior: 68000, treadMm: 2, history: [tyreEv('purchase', -520, undefined, undefined, undefined, 'Purchased'), tyreEv('fit', -500, 'VH-06', 'R1LO', 41000, 'Fitted new'), tyreEv('remove', -30, 'VH-06', 'R1LO', 109000, 'Worn, sent for retread'), tyreEv('retread', -28, undefined, undefined, undefined, 'Sent to retreader (Jaipur)')] })
  tyres.push({ id: `TY-${tyres.length + 1}`, tyreNo: 'CEA-23-001204', brand: 'CEAT', size: '295/80 R22.5', purchaseDate: addDays(T, -800), cost: 21800, status: 'scrapped', kmRunPrior: 91000, treadMm: 0, history: [tyreEv('purchase', -800, undefined, undefined, undefined, 'Purchased'), tyreEv('scrap', -90, undefined, undefined, undefined, 'Sidewall cut, scrapped')] })

  const maintenance = [
    { id: nid('MNT'), vehicleId: 'VH-01', kind: 'preventive' as const, date: addDays(T, -35), odometer: veh(1).odometer - 5200, workshop: 'SFPL Jaipur Workshop', description: 'Engine oil, oil filter and air filter service', labour: 4 * 450 + 2 * 500, parts: 28 * 410 + 380 + 1150, downtimeHrs: 6, invoiceNo: 'WS-INV-2201', attachments: ['jobcard.pdf'], createdBy: 'Suresh Patil' },
    { id: nid('MNT'), vehicleId: 'VH-03', kind: 'repair' as const, date: addDays(T, -50), odometer: veh(3).odometer - 8000, workshop: 'Shree Auto Works, Jaipur', description: 'Clutch plate and pressure plate replaced', labour: 3200, parts: 11800, downtimeHrs: 28, invoiceNo: 'SAW-4471', attachments: ['invoice.pdf'], createdBy: 'Suresh Patil' },
    { id: nid('MNT'), vehicleId: 'VH-03', kind: 'repair' as const, date: addDays(T, -9), odometer: veh(3).odometer - 600, workshop: 'SFPL Jaipur Workshop', description: 'Clutch slipping again (repeat repair)', labour: 1800, parts: 2400, downtimeHrs: 14, invoiceNo: 'WS-INV-2262', attachments: [], createdBy: 'Suresh Patil' },
    { id: nid('MNT'), vehicleId: 'VH-08', kind: 'repair' as const, date: addDays(T, -1), odometer: veh(8).odometer - 120, workshop: 'Roadside, NH48 Vapi', description: 'Tyre burst, tubeless replacement', labour: 600, parts: 0, downtimeHrs: 5, invoiceNo: 'VAP-0912', attachments: ['bill.jpg'], createdBy: 'Rakesh Meena' },
    { id: nid('MNT'), vehicleId: 'VH-10', kind: 'preventive' as const, date: addDays(T, -22), odometer: veh(10).odometer - 4100, workshop: 'SFPL Chakan Workshop', description: 'Grease, coolant top-up and brake inspection', labour: 1500, parts: 2100, downtimeHrs: 4, invoiceNo: 'WS-INV-2230', attachments: [], createdBy: 'Suresh Patil' },
  ]
  const accidents = [{
    id: nid('ACC'), vehicleId: 'VH-07', driverId: 'D-07', dateTime: at(T, -18, 17.4), location: 'NH48 near Kotputli, RJ', type: 'Rear-end collision (minor)', severity: 'minor' as const,
    description: 'Hit by a following car at a toll queue. Rear bumper and tail lamp damaged. No injuries.', thirdParty: 'Swift Dzire HR26 DK 4410 (owner: M. Yadav)', policeRef: 'FIR/KTP/2231/26',
    insuranceRef: 'CLM-ICICI-558901', estimate: 28500, invoices: ['repair-estimate.pdf'], photos: ['p1.jpg', 'p2.jpg', 'p3.jpg'], status: 'claim_filed' as const,
  }]
  const pmSchedules = vehicles.filter(v => v.ownership === 'own').flatMap(v => {
    const overdue = v.id === 'VH-03' || v.id === 'VH-09', n = Number(v.id.slice(3))
    return [
      { id: nid('PM'), vehicleId: v.id, task: 'Engine oil & filter service', intervalKm: 15000, intervalDays: 180, lastDate: addDays(T, overdue ? -210 : -40 - n * 9), lastKm: v.odometer - (overdue ? 16500 : 4000 + n * 500) },
      { id: nid('PM'), vehicleId: v.id, task: 'Brake & suspension inspection', intervalKm: 30000, intervalDays: 365, lastDate: addDays(T, -120), lastKm: v.odometer - 11000 },
    ]
  })
  const jobCards = [
    { id: nid('JC'), jcNo: 'JC-0412', vehicleId: 'VH-04', complaint: 'Brake pedal soft, rear brake dragging', inspection: 'Rear brake liners worn, drum scored', odometer: veh(4).odometer, openedAt: at(T, -1, 10), technician: 'Gopal Sharma', status: 'wip' as const, expectedAt: at(T, 1, 12), estimate: 14200, labour: [{ id: nid('LB'), op: 'Rear brake overhaul', hrs: 6, rate: 450 }], parts: [] as { id: string; itemId: string; qty: number; rate: number; txnId: string }[] },
    { id: nid('JC'), jcNo: 'JC-0405', vehicleId: 'VH-01', complaint: 'Periodic service due', inspection: 'Normal wear', odometer: veh(1).odometer - 5200, openedAt: at(T, -36, 9), technician: 'Gopal Sharma', status: 'closed' as const, expectedAt: at(T, -35, 17), estimate: 11500, labour: [{ id: nid('LB'), op: 'Engine oil & filter service', hrs: 4, rate: 450 }, { id: nid('LB'), op: 'Chassis greasing', hrs: 2, rate: 500 }], parts: [] as { id: string; itemId: string; qty: number; rate: number; txnId: string }[], closedAt: at(T, -35, 15), maintenanceId: maintenance[0].id },
  ]
  ;([['IT-01', 28], ['IT-02', 1], ['IT-03', 1]] as [string, number][]).forEach(([iid, q]) => {
    const it = items.find(x => x.id === iid)!
    const txn: StockTxn = { id: nid('STK'), itemId: it.id, type: 'issue', qty: q, rate: it.rate, date: addDays(T, -35), ref: 'JC-0405', jobCardId: jobCards[1].id, vehicleId: 'VH-01', by: 'Suresh Patil', status: 'posted' }
    stock.push(txn); jobCards[1].parts.push({ id: nid('JP'), itemId: it.id, qty: q, rate: it.rate, txnId: txn.id })
  })

  // ---------- Vehicle day status (TRP-007) ----------
  const vehicleDay = vehicles.map(v => {
    const active = trips.filter(t => t.vehicleId === v.id && (t.plannedStart.startsWith(T) || t.status === 'in_transit'))
    let status: DayStatus = 'available'
    if (v.id === 'VH-04') status = 'maintenance'
    else if (v.id === 'VH-11') status = 'breakdown'
    else if (v.id === 'VH-18') status = 'unavailable'
    else if (active.some(t => t.status === 'started' || t.status === 'in_transit')) status = 'running'
    else if (active.some(t => t.status === 'allocated')) status = 'assigned'
    const note = v.id === 'VH-04' ? 'JC-0412 open: rear brake overhaul' : v.id === 'VH-11' ? 'Clutch failure at Chakan, awaiting parts' : v.id === 'VH-18' ? 'Vendor on hold' : undefined
    return { id: nid('VDS'), vehicleId: v.id, date: T, status, markedBy: 'Rakesh Meena', note }
  })

  // ---------- Integrations & API ----------
  const ev = (system: SystemName, direction: 'in' | 'out', entity: string, refId: string, off: number, h: number, status: IntegrationEvent['status'], attempts: number, error?: string, http?: number): IntegrationEvent => ({
    id: nid('INT'), system, direction, entity, refId, ts: at(T, off, h), status, attempts, error, idempotencyKey: `${system.slice(0, 3).toUpperCase()}-${entity}-${refId}`, payload: `{"ref":"${refId}"}`, httpStatus: http, lastAttemptAt: at(T, off, h + 0.1),
  })
  const failedExp = expenses.find(e => e.erpStatus === 'failed')
  const integrationEvents = [
    ev('ERP/Oracle', 'in', 'delivery_note', 'DC-4500123', 0, 6.1, 'success', 1, undefined, 200),
    ev('ERP/Oracle', 'in', 'delivery_note', 'DC-4500124', 0, 6.1, 'success', 1, undefined, 200),
    ev('ERP/Oracle', 'out', 'trip_allocation', tStarted.tripNo, 0, 7.2, 'success', 1, undefined, 201),
    ev('ERP/Oracle', 'out', 'expense_posting', failedExp?.expNo ?? 'EX-0001', -1, 17.4, 'failed', 3, 'ERP-422: Cost centre CC-JPR01 is inactive for period', 422),
    ev('ERP/Oracle', 'out', 'trip_sheet', tErp.tripNo, -4, 21.0, 'failed', 3, tErp.erpError, 409),
    ev('GPS', 'in', 'position_batch', 'B-20931', 0, 8.0, 'success', 1, undefined, 200),
    ev('FASTag', 'in', 'toll_statement', 'FS-' + addDays(T, -1), -1, 23.0, 'success', 1, undefined, 200),
    ev('Fuel Card', 'in', 'fuel_txn_batch', 'FC-' + addDays(T, -1), -1, 23.2, 'success', 1, undefined, 200),
    ev('HR', 'in', 'employee_master', 'HR-SYNC-' + addDays(T, -1), -1, 2.0, 'success', 1, undefined, 200),
    ev('Finance', 'out', 'vendor_liability', 'VND-1001', -2, 18.0, 'success', 1, undefined, 201),
    ev('Inventory', 'in', 'item_master', 'ITM-SYNC', -3, 3.0, 'success', 1, undefined, 200),
  ]
  const integrationHealth = (['ERP/Oracle', 'GPS', 'FASTag', 'Fuel Card', 'HR', 'Finance', 'Inventory'] as SystemName[]).map(s => ({
    system: s, status: s === 'ERP/Oracle' ? 'degraded' as const : 'connected' as const, lastSync: at(T, 0, s === 'GPS' ? 8 : 6.1), mode: 'simulated' as const,
  }))
  const apiClients = [
    { id: 'AC-1', name: 'ERP Oracle Connector', clientId: 'cli_erp_7f31', secretHint: '••••e91a', scopes: ['trips:read', 'trips:write', 'expenses:write', 'masters:read'], status: 'active' as const },
    { id: 'AC-2', name: 'Vendor Portal', clientId: 'cli_vnd_2c08', secretHint: '••••77b0', scopes: ['trips:read'], status: 'active' as const },
    { id: 'AC-3', name: 'BI Reporting', clientId: 'cli_bi_9a14', secretHint: '••••c3d2', scopes: ['reports:read'], status: 'active' as const },
  ]
  const webhooks = [
    { id: 'WH-1', event: 'trip.closed', url: 'https://erp.sfpl.example/hooks/trip', status: 'active' as const, lastDelivery: at(T, -1, 18.3), lastStatus: 200 },
    { id: 'WH-2', event: 'expense.posted', url: 'https://erp.sfpl.example/hooks/expense', status: 'active' as const, lastDelivery: at(T, -1, 17.5), lastStatus: 200 },
    { id: 'WH-4', event: 'expense.created', url: 'https://erp.sfpl.example/hooks/expense-created', status: 'active' as const },
    { id: 'WH-3', event: 'sync.failed', url: 'https://itsm.sfpl.example/hooks/alerts', status: 'active' as const },
  ]

  // ---------- Audit (history that already exists) ----------
  const audit = [
    { id: nid('AUD'), ts: at(T, -9, 15), entity: 'Maintenance', entityId: maintenance[2].id, entityLabel: 'RJ14 GC 4412', action: 'created', user: 'Suresh Patil', role: 'workshop' },
    { id: nid('AUD'), ts: at(T, -3, 9.2), entity: 'Approval', entityId: approvals[1].id, entityLabel: tExt.tripNo, action: 'approved', field: 'status', oldValue: 'pending', newValue: 'approved', user: 'Anita Sharma', role: 'approver', reason: 'Approved +40 KM' },
    { id: nid('AUD'), ts: at(T, 0, 6.3), entity: 'Attendance', entityId: 'D-04', entityLabel: 'Imran Khan', action: 'geo_exception', user: 'System', role: 'system', reason: 'Check-in 1450 m outside geo-fence (500 m)' },
  ]
  return {
    branches, locations, vendors, vehicles, vehicleDay, drivers, docs, attendance, trips, erpDcs, expenses, feed, advances, approvals,
    pmSchedules, maintenance, accidents, tyres, jobCards, items, stock, integrationEvents, integrationHealth, apiClients, apiCalls: [], webhooks,
    offlineEvents: [], notifications: [], aiFlags: [], ocrDocs: [], audit, counters,
  }
}
