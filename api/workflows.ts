import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { id, text, next, timestamp } from '../contracts/rules.ts'
import { one, rows, write, tx, Problem, type Row, type Db } from './db.ts'
export const gen = (prefix: string) =>
  prefix + randomUUID().replaceAll('-', '').slice(0, 12).toUpperCase()
export function allow(user: Row, ...roles: string[]) {
  if (user.role !== 'ADMIN' && !roles.includes(user.role))
    throw new Problem(403, '当前身份没有该操作权限')
}
export async function timeline(alertId: number, c?: Db) {
  return rows(
    'SELECT e.*,u.display_name FROM alert_events e LEFT JOIN users u ON u.id=e.actor_user_id WHERE alert_id=? ORDER BY occurred_at,e.id',
    [alertId],
    c,
  )
}
export async function handleAlert(input: unknown, user: Row) {
  allow(user, 'OPERATOR')
  const p = z.object({ id, action: z.enum(['ack', 'resolve']), note: text(500) }).parse(input)
  return tx(async (c) => {
    const a = await one('SELECT * FROM alerts WHERE id=? FOR UPDATE', [p.id], c)
    const status = next(a.status, p.action)
    if (!status)
      throw new Problem(
        409,
        a.status === 'OPEN' ? '请先确认告警，再提交解决结果' : '告警状态已变化，请勿重复处理',
      )
    await write('UPDATE alerts SET status=? WHERE id=?', [status, p.id], c)
    await write(
      'INSERT INTO alert_events(alert_id,from_status,to_status,actor_user_id,note) VALUES(?,?,?,?,?)',
      [p.id, a.status, status, user.id, p.note],
      c,
    )
    return {
      alert: await one('SELECT * FROM alerts WHERE id=?', [p.id], c),
      events: await timeline(p.id, c),
    }
  })
}
export async function createOrder(input: unknown, user: Row) {
  allow(user, 'OPERATOR')
  const p = z
    .object({
      device_id: id,
      source_alert_id: id.nullish(),
      title: text(120),
      description: text(3000),
      priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']),
      due_at: timestamp.nullish(),
    })
    .parse(input)
  if (p.due_at && p.due_at <= Date.now()) throw new Problem(400, '截止时间必须晚于当前时间')
  return tx(async (c) => {
    const d = await one('SELECT * FROM devices WHERE id=? FOR UPDATE', [p.device_id], c)
    if (d.lifecycle_status === 'RETIRED') throw new Problem(409, '退役设备不能新建工单')
    if (p.source_alert_id) {
      const a = await one(
        'SELECT t.device_id FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id WHERE a.id=?',
        [p.source_alert_id],
        c,
      )
      if (a.device_id !== p.device_id) throw new Problem(400, '告警来源与维护设备不符')
    }
    const r = await write(
      'INSERT INTO maintenance_orders(order_code,device_id,source_alert_id,title,description,priority,created_by,due_at) VALUES(?,?,?,?,?,?,?,?)',
      [
        gen('W'),
        p.device_id,
        p.source_alert_id ?? null,
        p.title,
        p.description,
        p.priority,
        user.id,
        p.due_at ? new Date(p.due_at) : null,
      ],
      c,
    )
    return one('SELECT * FROM maintenance_orders WHERE id=?', [r.insertId], c)
  })
}
export async function moveOrder(input: unknown, user: Row) {
  const p = z
    .object({
      id,
      action: z.enum(['assign', 'start', 'complete', 'cancel']),
      assignee_id: id.optional(),
      note: text(1000).optional(),
    })
    .parse(input)
  if (p.action === 'start' || p.action === 'complete') allow(user, 'MAINTAINER')
  else allow(user)
  return tx(async (c) => {
    const o = await one('SELECT * FROM maintenance_orders WHERE id=? FOR UPDATE', [p.id], c)
    if (user.role === 'MAINTAINER' && o.assignee_id !== user.id)
      throw new Problem(403, '仅承接人可处理该工单')
    const target = next(o.status, p.action)
    if (!target) throw new Problem(409, '不能从当前工单状态执行此操作')
    if (p.action === 'assign') {
      const uid = id.parse(p.assignee_id)
      await one(
        "SELECT id FROM users WHERE id=? AND is_active=1 AND role='MAINTAINER' FOR UPDATE",
        [uid],
        c,
      )
      await write(
        'UPDATE maintenance_orders SET status=?,assignee_id=? WHERE id=?',
        [target, uid, p.id],
        c,
      )
    } else if (p.action === 'complete' || p.action === 'cancel') {
      if (!p.note) throw new Problem(400, '请填写完成结果或取消原因')
      await write(
        "UPDATE maintenance_orders SET status=?,result_note=?,completed_at=IF(?='COMPLETED',UTC_TIMESTAMP(3),NULL) WHERE id=?",
        [target, p.note, target, p.id],
        c,
      )
    } else await write('UPDATE maintenance_orders SET status=? WHERE id=?', [target, p.id], c)
    return one('SELECT * FROM maintenance_orders WHERE id=?', [p.id], c)
  })
}
