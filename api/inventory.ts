import { z } from 'zod'
import bcrypt from 'bcryptjs'
import { device, id, task, text, role } from '../contracts/rules.ts'
import { tx, write, one, Problem, type Row } from './db.ts'
import { allow, gen } from './workflows.ts'
import { ensureModel, hasData, dropEmptyModel } from './iot.ts'
export async function saveDevice(input: unknown, user: Row) {
  allow(user)
  const p = device.parse(input),
    key = z.object({ id: id.optional() }).parse(input).id
  return tx(async (c) => {
    const args = [
      p.zone_id,
      p.device_name,
      p.device_type,
      p.model ?? null,
      p.serial_no ?? null,
      p.installed_at ?? null,
      p.lifecycle_status,
    ]
    let deviceId = key
    if (key) {
      const d = await one('SELECT * FROM devices WHERE id=? FOR UPDATE', [key], c)
      if (d.device_code !== p.device_code || d.lifecycle_status === 'RETIRED')
        throw new Problem(409, '编码不可变更，退役后档案只读')
      if (p.lifecycle_status === 'RETIRED') {
        if (
          (
            await one(
              "SELECT COUNT(*) AS n FROM maintenance_orders WHERE device_id=? AND status NOT IN ('CANCELLED','COMPLETED')",
              [key],
              c,
            )
          ).n
        )
          throw new Problem(409, '请先结束该设备的未完成工单')
        await write('UPDATE monitor_tasks SET is_active=0 WHERE device_id=?', [key], c)
      }
      await write(
        'UPDATE devices SET zone_id=?,device_name=?,device_type=?,model=?,serial_no=?,installed_at=?,lifecycle_status=? WHERE id=?',
        [...args, key],
        c,
      )
    } else {
      deviceId = (
        await write(
          'INSERT INTO devices(zone_id,device_name,device_type,model,serial_no,installed_at,lifecycle_status,device_code) VALUES(?,?,?,?,?,?,?,?)',
          [...args, p.device_code],
          c,
        )
      ).insertId
      await ensureModel(p.device_code)
    }
    return one('SELECT * FROM devices WHERE id=?', [deviceId], c)
  })
}
export async function saveTask(input: unknown, user: Row) {
  allow(user)
  const p = task.parse(input),
    key = z.object({ id: id.optional() }).parse(input).id
  return tx(async (c) => {
    const d = await one('SELECT * FROM devices WHERE id=? FOR UPDATE', [p.device_id], c)
    if (d.lifecycle_status === 'RETIRED') throw new Problem(409, '退役设备无法配置任务')
    const args = [
      p.task_name,
      p.sample_interval_seconds,
      p.warning_min,
      p.warning_max,
      p.critical_min,
      p.critical_max,
      p.is_active,
    ]
    let taskId = key
    if (key) {
      const t = await one('SELECT * FROM monitor_tasks WHERE id=? FOR UPDATE', [key], c)
      if (t.device_id !== p.device_id || t.metric !== p.metric)
        throw new Problem(409, '不可更改历史任务的设备或指标')
      await write(
        'UPDATE monitor_tasks SET task_name=?,sample_interval_seconds=?,warning_min=?,warning_max=?,critical_min=?,critical_max=?,is_active=? WHERE id=?',
        [...args, key],
        c,
      )
    } else
      taskId = (
        await write(
          'INSERT INTO monitor_tasks(task_name,sample_interval_seconds,warning_min,warning_max,critical_min,critical_max,is_active,device_id,metric,created_by,task_code) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
          [...args, p.device_id, p.metric, user.id, gen('T')],
          c,
        )
      ).insertId
    return one('SELECT * FROM monitor_tasks WHERE id=?', [taskId], c)
  })
}
export async function remove(input: unknown, user: Row) {
  allow(user)
  const p = z.object({ id, kind: z.enum(['devices', 'monitor_tasks']) }).parse(input)
  return tx(async (c) => {
    let emptyCode: string | undefined
    if (p.kind === 'devices') {
      const d = await one('SELECT device_code FROM devices WHERE id=? FOR UPDATE', [p.id], c)
      emptyCode = d.device_code
      if (await hasData(d.device_code))
        throw new Problem(409, '该设备已有时序历史，请保留档案并选择退役')
    }
    if (!(await write('DELETE FROM ' + p.kind + ' WHERE id=?', [p.id], c)).affectedRows)
      throw new Problem(404, '记录不存在')
    if (emptyCode) await dropEmptyModel(emptyCode)
    return { deleted: p.id }
  })
}
export async function saveZone(input: unknown, user: Row) {
  allow(user)
  const p = z
    .object({ code: text(32), name: text(64), location: text(255).nullish(), id: id.optional() })
    .parse(input)
  if (p.id)
    await write('UPDATE zones SET name=?,location=? WHERE id=?', [p.name, p.location ?? null, p.id])
  else
    p.id = (
      await write('INSERT INTO zones(code,name,location) VALUES(?,?,?)', [
        p.code,
        p.name,
        p.location ?? null,
      ])
    ).insertId
  return one('SELECT * FROM zones WHERE id=?', [p.id])
}
export async function saveUser(input: unknown, user: Row) {
  allow(user)
  const p = z
    .object({
      username: text(64),
      display_name: text(64),
      role,
      is_active: z.boolean(),
      id: id.optional(),
      password: z.string().min(10).max(64).optional(),
    })
    .parse(input)
  if (p.id === user.id) throw new Problem(409, '不能修改当前登录账号')
  if (!p.id && !p.password) throw new Problem(400, '新账号需要至少十位密码')
  const hash = p.password ? await bcrypt.hash(p.password, 10) : null
  return tx(async (c) => {
    if (p.id) {
      await one('SELECT id FROM users WHERE id=? FOR UPDATE', [p.id], c)
      if (p.role !== 'MAINTAINER' || !p.is_active) {
        const active = await one(
          "SELECT COUNT(*) AS n FROM maintenance_orders WHERE assignee_id=? AND status IN ('ASSIGNED','IN_PROGRESS')",
          [p.id],
          c,
        )
        if (active.n) throw new Problem(409, '该账号仍有待处理工单')
      }
      await write(
        'UPDATE users SET display_name=?,role=?,is_active=?,password_hash=COALESCE(?,password_hash) WHERE id=?',
        [p.display_name, p.role, p.is_active, hash, p.id],
        c,
      )
    } else
      p.id = (
        await write(
          'INSERT INTO users(username,password_hash,display_name,role,is_active) VALUES(?,?,?,?,?)',
          [p.username, hash, p.display_name, p.role, p.is_active],
          c,
        )
      ).insertId
    return { id: p.id }
  })
}
