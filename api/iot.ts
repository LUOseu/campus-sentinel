import { readFileSync } from 'node:fs'
import { code, metrics, range, reading, severity, labels, units } from '../contracts/rules.ts'
import { one, rows, write, tx, Problem, type Row } from './db.ts'
import { allow, gen } from './workflows.ts'
type Result = { timestamps: number[]; values: any[][]; expressions: string[]; code?: number }
async function post(action: string, data: object): Promise<Result> {
  try {
    const auth = Buffer.from(process.env.IOTDB_USER + ':' + process.env.IOTDB_PASSWORD).toString(
      'base64',
    )
    const res = await fetch(process.env.IOTDB_URL + '/rest/v2/' + action, {
      method: 'POST',
      headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
      signal: AbortSignal.timeout(12000),
    })
    if (!res.ok) throw Error()
    const r = (await res.json()) as Result
    if (r.code && r.code !== 200) throw Error()
    return r
  } catch {
    throw new Problem(503, 'IoTDB 请求失败，请检查节点、REST 端口与权限后用原时间重试')
  }
}
export const query = (sql: string) => post('query', { sql })
const path = (s: string) => 'root.campus.' + code.parse(s)
const model = readFileSync('sql/iotdb/01_model.sql', 'utf8')
  .replace(/--[^\n]*/g, '')
  .split(';')[1]
  .trim()
export async function hasData(device: string) {
  return (await query('SELECT COUNT(*) FROM ' + path(device))).values.some((col) => col[0] > 0)
}
export async function dropEmptyModel(device: string) {
  // Called only while the matching MySQL row is locked and no samples exist.
  await post('nonQuery', { sql: 'DELETE TIMESERIES ' + path(device) + '.*' })
}
export async function ensureModel(device: string) {
  const count = (await query('COUNT TIMESERIES ' + path(device) + '.*')).values[0]?.[0]
  if (!count) await post('nonQuery', { sql: model.replace('DEVICE_CODE', device) })
  else if (count !== 6 || (await hasData(device)))
    throw new Problem(409, '时序路径已有数据或测点结构不完整，请更换编码')
}
export async function online() {
  const r = await query('SELECT LAST online FROM root.campus.*')
  return Object.fromEntries(
    (r.values[0] || []).map((s: string, i: number) => [
      s.split('.')[2],
      { value: r.values[1][i] === 'true', time: r.timestamps[i] },
    ]),
  )
}
export async function series(input: unknown) {
  const p = range.parse(input),
    from = ' FROM ' + path(p.device_code),
    m = p.metric
  await one('SELECT id FROM devices WHERE device_code=?', [p.device_code])
  const window = from + ' WHERE time>=' + p.start + ' AND time<=' + p.end
  const [last, points, ...stats] = await Promise.all([
    query('SELECT LAST ' + m + ',online' + from),
    query(
      'SELECT ' +
        m +
        window +
        ' AND ' +
        m +
        ' IS NOT NULL ORDER BY TIME ' +
        p.order +
        ' LIMIT ' +
        p.limit,
    ),
    ...['AVG', 'MAX_VALUE', 'MIN_VALUE', 'COUNT'].map((f) =>
      query('SELECT ' + f + '(' + m + ')' + window),
    ),
  ])
  const latest: Row = {}
  last.timestamps.forEach((time, i) => {
    const key = last.values[0][i].split('.').pop()
    latest[key] = {
      time,
      value: key === 'online' ? last.values[1][i] === 'true' : Number(last.values[1][i]),
    }
  })
  const [avg, max, min, count] = stats.map((r) => r.values[0]?.[0] ?? null)
  return {
    latest,
    avg,
    max,
    min,
    count: count ?? 0,
    points: points.timestamps.map((time, i) => ({ time, value: points.values[0][i] })),
  }
}
export async function ingest(input: unknown, user: Row) {
  allow(user, 'OPERATOR')
  const p = reading.parse(input),
    device = path(p.device_code)
  if (p.timestamp > Date.now() + 60000) throw new Problem(400, '采样时间不能晚于当前时间一分钟以上')
  const keys = ([...metrics, 'online'] as const).filter((k) => p[k] != null)
  let stored = false
  try {
    return await tx(async (c) => {
      // The device lock serializes retries, configuration changes and deletion.
      const d = await one('SELECT * FROM devices WHERE device_code=? FOR UPDATE', [p.device_code], c)
      if (d.lifecycle_status === 'RETIRED') throw new Problem(409, '退役设备禁止上报')
      const old = await query(
        'SELECT ' + keys.join(',') + ' FROM ' + device + ' WHERE time=' + p.timestamp,
      )
      for (const key of keys) {
        const value = old.values[old.expressions.indexOf(device + '.' + key)]?.[0]
        if (value != null && value !== p[key])
          throw new Problem(409, '该时刻已有不同读数，请换用新的采样时间')
      }
      await post('insertTablet', {
        device,
        is_aligned: true,
        measurements: keys,
        data_types: keys.map((k) => (k === 'online' ? 'BOOLEAN' : 'DOUBLE')),
        timestamps: [p.timestamp],
        values: keys.map((k) => [p[k]]),
      })
      stored = true
      const alerts: Row[] = []
      const tasks = await rows(
        'SELECT * FROM monitor_tasks WHERE device_id=? AND is_active=1 FOR UPDATE',
        [d.id],
        c,
      )
      for (const t of tasks) {
        const m = t.metric as (typeof metrics)[number],
          value = p[m]
        if (value == null) continue
        const date = new Date(p.timestamp)
        const prev = (
          await rows('SELECT * FROM alerts WHERE task_id=? AND reading_time=?', [t.id, date], c)
        )[0]
        if (prev) {
          alerts.push({ ...prev, repeated: true })
          continue
        }
        const level = severity(value, t as Parameters<typeof severity>[1])
        if (!level) continue
        const message =
          labels[m] +
          ' ' +
          value +
          ' ' +
          units[m] +
          ' 达到' +
          (level === 'CRITICAL' ? '严重' : '警告') +
          '阈值'
        const r = await write(
          'INSERT INTO alerts(alert_code,task_id,reading_time,reading_value,severity,message) VALUES(?,?,?,?,?,?)',
          [gen('A'), t.id, date, value, level, message],
          c,
        )
        await write(
          "INSERT INTO alert_events(alert_id,to_status,note) VALUES(?,'OPEN',?)",
          [r.insertId, message],
          c,
        )
        alerts.push(await one('SELECT * FROM alerts WHERE id=?', [r.insertId], c))
      }
      return { device, timestamp: p.timestamp, alerts }
    })
  } catch (e) {
    if (stored) throw new Problem(503, 'IoTDB 已写入，MySQL 告警未确认。请保持读数和时间不变后重试。')
    throw e
  }
}
