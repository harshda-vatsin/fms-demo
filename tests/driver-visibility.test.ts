import { beforeEach, describe, expect, it } from 'vitest'
import { setDemoDate } from '../src/lib/clock'
import { phoneTripsFor } from '../src/domain/events'
import { useStore } from '../src/store'

const T = '2027-03-15'
const S = () => useStore.getState()
beforeEach(() => {
  setDemoDate(T); S().setDemoDate(T)
  useStore.setState({ phone: { driverId: null, online: true, armedLoss: false } })
  S().setRole('dispatcher')
})

/** The same call the phone's trip list makes after login. */
const visible = (driverId: string) => phoneTripsFor(S().db, S().phone, driverId)

describe('a driver allocated in the web app sees the trip in the phone app after login', () => {
  it('Mangilal Rathore on RJ19 GA 3342 (the reported case)', () => {
    const dc = S().db.erpDcs.find(d => d.dcNo === 'DC-4500124')!
    const t = S().importDc(dc.id)
    const veh = S().db.vehicles.find(v => v.regNo === 'RJ19 GA 3342')!
    const drv = S().db.drivers.find(d => d.name === 'Mangilal Rathore')!
    S().allocateTrip(t.id, veh.id, drv.id)
    S().driverLogin(drv.empNo, '1234')
    expect(S().phone.driverId).toBe(drv.id)
    expect(visible(drv.id).map(x => x.id)).toContain(t.id)
  })

  const drivers = useStore.getState().db.drivers
  // These two are blocked on purpose by seeded data (expired licence / vendor on hold): allocation must refuse, so there is no trip to show.
  const BLOCKED_BY_SEED = new Set(['D-09', 'D-18'])
  it.each(drivers.map(d => [d.name, d.id]))('%s (%s): sees a freshly allocated trip after login (or is correctly blocked)', (_n, id) => {
    const drv = S().db.drivers.find(d => d.id === id)!
    const own = !drv.vendorId
    const dc = S().db.erpDcs.find(d => d.ownership === (own ? 'own' : 'hired') && d.branch === drv.branch) ?? S().db.erpDcs.find(d => d.ownership === (own ? 'own' : 'hired'))!
    const t = S().importDc(dc.id)
    const veh = S().db.vehicles.find(v => v.ownership === t.ownership && v.status === 'active' && v.branch === drv.branch && (own || v.vendorId === drv.vendorId))
      ?? S().db.vehicles.find(v => v.ownership === t.ownership && v.status === 'active' && (own || v.vendorId === drv.vendorId))!
    if (BLOCKED_BY_SEED.has(id)) { expect(() => S().allocateTrip(t.id, veh.id, drv.id, 'x')).toThrow(/BR-02|FLT-003/); return }
    S().allocateTrip(t.id, veh.id, drv.id, 'test exception: seeded overlap')
    S().driverLogin(drv.empNo, '1234')
    expect(visible(drv.id).map(x => x.id)).toContain(t.id)
  })

  it.each(drivers.filter(d => !['D-09', 'D-18'].includes(d.id)).map(d => [d.name, d.id]))('%s (%s): while the phone is offline the new trip is hidden, and appears after reconnect', (_n, id) => {
    const drv = S().db.drivers.find(d => d.id === id)!, own = !drv.vendorId
    S().setOnline(false); S().driverLogin(drv.empNo, '1234')
    const dc = S().db.erpDcs.find(d => d.ownership === (own ? 'own' : 'hired'))!
    const t = S().importDc(dc.id)
    const veh = S().db.vehicles.find(v => v.ownership === t.ownership && v.status === 'active' && (own || v.vendorId === drv.vendorId))!
    S().allocateTrip(t.id, veh.id, drv.id, 'test exception: seeded overlap')
    expect(visible(drv.id).map(x => x.id)).not.toContain(t.id)      // offline: last-synced snapshot only
    S().setOnline(true)
    expect(visible(drv.id).map(x => x.id)).toContain(t.id)          // reconnect: server state
  })

  it('every seeded trip points at a real driver and vehicle, and its driver sees it on login', () => {
    for (const t of S().db.trips.filter(x => x.driverId && x.status !== 'cancelled')) {
      const drv = S().db.drivers.find(d => d.id === t.driverId)
      expect(drv, `${t.tripNo} driver`).toBeTruthy()
      expect(S().db.vehicles.find(v => v.id === t.vehicleId), `${t.tripNo} vehicle`).toBeTruthy()
      expect(visible(drv!.id).map(x => x.id), `${t.tripNo} visible to ${drv!.name}`).toContain(t.id)
    }
  })
})
