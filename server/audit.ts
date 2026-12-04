import type { Db } from './db'

export interface Actor { id?: string | null; name: string; role: string }
export interface AuditInput {
  entity: string; entityId: string; entityLabel?: string; action: string
  field?: string; oldValue?: string; newValue?: string; reason?: string; device?: string
}
/** Same shape the web app's audit screen already uses (AuditEntry). */
export interface AuditRow {
  id: string; ts: string; entity: string; entityId: string; entityLabel: string; action: string
  field?: string; oldValue?: string; newValue?: string; user: string; role: string; reason?: string; device?: string
}

export async function writeAudit(db: Db, actor: Actor, e: AuditInput, ip?: string): Promise<void> {
  await db.query(
    `insert into audit_log (actor_id, actor_name, actor_role, entity, entity_id, entity_label, action, field, old_value, new_value, reason, device, ip)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [actor.id ?? null, actor.name, actor.role, e.entity, e.entityId, e.entityLabel ?? '', e.action,
      e.field ?? null, e.oldValue ?? null, e.newValue ?? null, e.reason ?? null, e.device ?? null, ip ?? null],
  )
}

export async function listAudit(db: Db, q: { entity?: string; entityId?: string; limit?: number }): Promise<AuditRow[]> {
  const where: string[] = [], params: unknown[] = []
  if (q.entity) { params.push(q.entity); where.push(`entity = $${params.length}`) }
  if (q.entityId) { params.push(q.entityId); where.push(`entity_id = $${params.length}`) }
  params.push(Math.min(Math.max(q.limit ?? 200, 1), 500))
  const r = await db.query<Record<string, any>>(
    `select id, ts, entity, entity_id, entity_label, action, field, old_value, new_value, actor_name, actor_role, reason, device
     from audit_log ${where.length ? 'where ' + where.join(' and ') : ''} order by ts desc, id desc limit $${params.length}`, params)
  return r.rows.map(x => ({
    id: String(x.id), ts: new Date(x.ts).toISOString(), entity: x.entity, entityId: x.entity_id, entityLabel: x.entity_label, action: x.action,
    field: x.field ?? undefined, oldValue: x.old_value ?? undefined, newValue: x.new_value ?? undefined,
    user: x.actor_name, role: x.actor_role, reason: x.reason ?? undefined, device: x.device ?? undefined,
  }))
}
