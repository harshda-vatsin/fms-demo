/** True in the hosted build (`VITE_HOSTED=1`): sign-in is required and the API under /api is used. The offline file build leaves it off. */
// The optional chain keeps this module loadable where there is no Vite (the server runs the same rule engine under Node).
export const HOSTED = import.meta.env?.VITE_HOSTED === '1'

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message) }
}

export interface SessionUser {
  id: string; username: string; name: string; role: string; kind: 'office' | 'driver'
  branch?: string; vendorId?: string; driverId?: string
}

/** Same-origin JSON call. The session is a httpOnly cookie, so nothing secret is ever readable from script. */
export async function api<T = unknown>(method: 'GET' | 'POST' | 'PUT', path: string, body?: unknown): Promise<T> {
  const res = await fetch(path, {
    method, credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sfpl' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const j = await res.json().catch(() => ({}))
  if (!res.ok) throw new ApiError(res.status, j?.error?.code ?? 'ERROR', j?.error?.message ?? `Request failed (${res.status})`)
  return j as T
}
