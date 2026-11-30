// Demo clock. All "today" logic in the app goes through here so the
// demo-date override (Settings) shifts every relative date consistently.
let demoDate: string | null = null

export const pad = (n: number) => String(n).padStart(2, '0')
export const toISODate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

export function setDemoDate(iso: string | null) { demoDate = iso && /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : null }
export function getDemoDate() { return demoDate }

/** Today as YYYY-MM-DD (demo date if overridden, else real local date). */
export function today(): string { return demoDate ?? toISODate(new Date()) }

/** Current instant. On an overridden demo date, keeps the real time-of-day. */
export function now(): Date {
  const real = new Date()
  if (!demoDate) return real
  const [y, m, d] = demoDate.split('-').map(Number)
  return new Date(y, m - 1, d, real.getHours(), real.getMinutes(), real.getSeconds())
}
export const nowISO = () => toLocalISO(now())

export function toLocalISO(d: Date) {
  return `${toISODate(d)}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
export function parseDate(iso: string): Date {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number)
  return new Date(y, m - 1, d)
}
export function addDays(iso: string, n: number): string {
  const d = parseDate(iso); d.setDate(d.getDate() + n); return toISODate(d)
}
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((parseDate(toIso).getTime() - parseDate(fromIso).getTime()) / 86400000)
}
/** ISO datetime at a given day offset from `base` and hour (can be fractional). */
export function at(base: string, dayOffset: number, hour: number): string {
  const d = parseDate(addDays(base, dayOffset))
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0)
  return toLocalISO(d)
}
export function addHours(isoDateTime: string, h: number): string {
  const d = new Date(isoDateTime); d.setMinutes(d.getMinutes() + Math.round(h * 60)); return toLocalISO(d)
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export function fmtDate(iso?: string | null) {
  if (!iso) return '-'
  const d = parseDate(iso); return `${pad(d.getDate())} ${MON[d.getMonth()]} ${d.getFullYear()}`
}
export function fmtDateTime(iso?: string | null) {
  if (!iso) return '-'
  const d = new Date(iso); return `${pad(d.getDate())} ${MON[d.getMonth()]} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
export const fmtINR = (n: number | undefined | null) =>
  n == null ? '-' : '₹' + Math.round(n).toLocaleString('en-IN')
export const fmtNum = (n: number | undefined | null, dp = 0) =>
  n == null ? '-' : n.toLocaleString('en-IN', { minimumFractionDigits: dp, maximumFractionDigits: dp })
