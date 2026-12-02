// Simulated API gateway (DEMO-15/16). The "HTTP layer" runs in the browser against the demo store: there is no network API.
// Catalogue, schemas, scope checks, status codes and idempotency behave as a real gateway would; transport does not.
import type { ApiClient } from './types'

export const API_VERSION = 'v1'
export interface Endpoint {
  id: string; version: string; method: 'GET' | 'POST'; path: string; scope: string; summary: string
  requestSchema: Record<string, string>; responseSchema: Record<string, string>; sampleRequest: string; sampleResponse: string; idempotent?: boolean
}
export const ENDPOINTS: Endpoint[] = [
  { id: 'trips.list', version: 'v1', method: 'GET', path: '/api/v1/trips', scope: 'trips:read', summary: 'List trips, newest first. Optional ?status=closed',
    requestSchema: { status: 'string (optional) planned|allocated|started|in_transit|delivered|closed' }, responseSchema: { count: 'integer', trips: 'Trip[] { tripNo, status, vehicle, km }' },
    sampleRequest: 'GET /api/v1/trips?status=closed', sampleResponse: '{ "count": 3, "trips": [ { "tripNo": "TR-0007", "status": "closed", "vehicle": "RJ14 GC 4412", "km": 531 } ] }' },
  { id: 'masters.vehicles', version: 'v1', method: 'GET', path: '/api/v1/masters/vehicles', scope: 'masters:read', summary: 'Vehicle master with ownership and status',
    requestSchema: {}, responseSchema: { count: 'integer', vehicles: 'Vehicle[] { regNo, ownership, type, status }' },
    sampleRequest: 'GET /api/v1/masters/vehicles', sampleResponse: '{ "count": 20, "vehicles": [ { "regNo": "RJ14 GC 4412", "ownership": "own", "type": "Truck 10W", "status": "active" } ] }' },
  { id: 'expenses.create', version: 'v1', method: 'POST', path: '/api/v1/trips/{tripNo}/expenses', scope: 'expenses:write', idempotent: true, summary: 'Create a trip expense. Requires an Idempotency-Key header: the same key never creates a second expense.',
    requestSchema: { head: 'string, one of the configured expense heads', amount: 'number > 0 (INR)', description: 'string (optional)', 'Idempotency-Key': 'header, string, required' },
    responseSchema: { expNo: 'string', status: 'submitted', amount: 'number', replayed: 'boolean (true when the key was seen before)' },
    sampleRequest: 'POST /api/v1/trips/TR-0007/expenses\nIdempotency-Key: ERP-9001\n{ "head": "Loading / Unloading", "amount": 450 }', sampleResponse: '{ "expNo": "EX-0123", "status": "submitted", "amount": 450, "replayed": false }' },
  { id: 'reports.tripcost', version: 'v1', method: 'GET', path: '/api/v1/reports/trip-cost', scope: 'reports:read', summary: 'Trip cost totals (R-20) for BI tools',
    requestSchema: {}, responseSchema: { trips: 'integer', totalCost: 'number (INR)' }, sampleRequest: 'GET /api/v1/reports/trip-cost', sampleResponse: '{ "trips": 14, "totalCost": 182340 }' },
]
export const findEndpoint = (method: string, path: string) => {
  const p = path.split('?')[0]
  return ENDPOINTS.find(e => e.method === method && (e.path === p || (e.path.includes('{tripNo}') && new RegExp(`^${e.path.replace('{tripNo}', '[^/]+')}$`).test(p))))
}

export interface AuthResult { ok: boolean; status: 200 | 401 | 403 | 404; message: string; client?: ApiClient }
/** Bearer token = client id. 401 unknown/revoked/missing token, 404 unknown route, 403 token valid but scope missing. */
export function authorise(clients: ApiClient[], token: string, method: string, path: string): AuthResult {
  const ep = findEndpoint(method, path)
  const client = clients.find(c => c.clientId === token.trim())
  if (!token.trim()) return { ok: false, status: 401, message: 'Missing bearer token' }
  if (!client || client.status !== 'active') return { ok: false, status: 401, message: client ? 'Token revoked' : 'Invalid token' }
  if (!ep) return { ok: false, status: 404, message: `No such endpoint ${method} ${path}`, client }
  if (!client.scopes.includes(ep.scope)) return { ok: false, status: 403, message: `Scope "${ep.scope}" is required; this client holds [${client.scopes.join(', ')}]`, client }
  return { ok: true, status: 200, message: 'Authorised', client }
}
