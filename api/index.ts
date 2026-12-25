import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { bodyLimit } from 'hono/body-limit'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import bcrypt from 'bcryptjs'
import { readFileSync } from 'node:fs'
import { id, text } from '../contracts/rules.ts'
import { rows, one, Problem, type Row } from './db.ts'
import { ingest, online, series, query } from './iot.ts'
import { report } from './reports.ts'
import { handleAlert, timeline, moveOrder, createOrder, allow } from './workflows.ts'
import { saveTask, saveDevice, saveZone, saveUser, remove } from './inventory.ts'
const app = new Hono<{ Variables: { user: Row } }>()
const sessions = new Map<string, { id: number; until: number }>()
setInterval(() => {
  for (const [k, v] of sessions) if (v.until < Date.now()) sessions.delete(k)
}, 600000).unref()
app.onError((e: any, c) => {
  if (e instanceof z.ZodError) return c.json({ error: '请检查输入。' + e.issues[0].message }, 400)
  if (e instanceof Problem) return c.json({ error: e.message }, e.status)
  if (e instanceof SyntaxError) return c.json({ error: '请求格式错误' }, 400)
  if (e.errno === 1062) return c.json({ error: '编码、设备指标或来源告警已被使用' }, 409)
  if (e.errno === 1451) return c.json({ error: '存在关联记录，请停用任务或退役设备' }, 409)
  if ([1452, 3819, 4025, 1292, 1406].includes(e.errno))
    return c.json({ error: '数据不满足约束，请检查关联对象和输入范围' }, 400)
  console.error('Request failed', e.code ?? e.name)
  return c.json({ error: '服务暂时不可用，请检查数据库连接并重试' }, 503)
})
app.use('/api/*', bodyLimit({ maxSize: 32768, onError: (c) => c.json({ error: '数据过长' }, 413) }))
app.use('/api/*', async (c, next) => {
  c.header('Cache-Control', 'no-store')
  if (c.req.method === 'POST' && !c.req.header('content-type')?.startsWith('application/json'))
    throw new Problem(400, '仅接受 JSON')
  await next()
})
app.get('/api/health', async (c) =>
  c.json({
    mysql: (await one('SELECT VERSION() AS version')).version,
    iotdb: (await query('SHOW VERSION')).values[0][0],
  }),
)
app.post('/api/login', async (c) => {
  const p = z.object({ username: text(64), password: z.string().max(100) }).parse(await c.req.json())
  const u = (await rows('SELECT * FROM users WHERE username=? AND is_active=1', [p.username]))[0]
  if (!u || !(await bcrypt.compare(p.password, u.password_hash)))
    throw new Problem(401, '账号或密码错误，或账号已停用')
  const key = randomBytes(32).toString('hex')
  sessions.set(key, { id: u.id, until: Date.now() + 28800000 })
  setCookie(c, 'sid', key, { httpOnly: true, sameSite: 'Strict', path: '/', maxAge: 28800 })
  return c.json({ username: u.username })
})
app.post('/api/logout', (c) => {
  sessions.delete(getCookie(c, 'sid') || '')
  deleteCookie(c, 'sid', { path: '/' })
  return c.json({ ok: true })
})
app.use('/api/*', async (c, next) => {
  const s = sessions.get(getCookie(c, 'sid') || '')
  const u =
    s && s.until > Date.now()
      ? (
          await rows('SELECT id,username,display_name,role FROM users WHERE id=? AND is_active=1', [
            s.id,
          ])
        )[0]
      : null
  if (!u && c.req.path === '/api/session') return c.json(null)
  if (!u) throw new Problem(401, '会话已过期，请重新登录')
  c.set('user', u)
  await next()
})
app.get('/api/session', (c) => c.json(c.get('user')))
app.get('/api/data', async (c) => {
  const u = c.get('user'),
    tech = u.role === 'MAINTAINER'
  const [zones, devices, tasks, alerts, orders, users, summary] = await Promise.all([
    rows('SELECT * FROM zones ORDER BY id'),
    rows('SELECT d.*,z.name AS zone FROM devices d JOIN zones z ON z.id=d.zone_id ORDER BY d.id DESC'),
    rows(
      'SELECT t.*,d.device_code,d.device_name FROM monitor_tasks t JOIN devices d ON d.id=t.device_id ORDER BY t.id DESC',
    ),
    rows(
      'SELECT a.*,t.metric,t.task_name,t.device_id,d.device_name,d.device_code,z.name AS zone,d.zone_id,o.order_code FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id JOIN devices d ON d.id=t.device_id JOIN zones z ON z.id=d.zone_id LEFT JOIN maintenance_orders o ON o.source_alert_id=a.id ' +
        (tech ? ' WHERE o.assignee_id=?' : '') +
        ' ORDER BY a.created_at DESC,a.id DESC',
      tech ? [u.id] : [],
    ),
    rows(
      'SELECT o.*,d.device_code,d.device_name,a.alert_code,u.display_name FROM maintenance_orders o JOIN devices d ON d.id=o.device_id LEFT JOIN users u ON u.id=o.assignee_id LEFT JOIN alerts a ON a.id=o.source_alert_id ' +
        (tech ? 'WHERE o.assignee_id=?' : '') +
        ' ORDER BY o.id DESC',
      tech ? [u.id] : [],
    ),
    rows(
      u.role === 'ADMIN'
        ? 'SELECT id,username,display_name,role,is_active FROM users ORDER BY id'
        : "SELECT id,display_name,role,is_active FROM users WHERE role='MAINTAINER' AND is_active=1",
    ),
    rows('SELECT * FROM v_zone_alert_summary ORDER BY pending DESC,zone_id'),
  ])
  return c.json({ zones, devices, tasks, alerts, orders, users, summary })
})
app.get('/api/online', async (c) => c.json(await online()))
app.get('/api/events/:id', async (c) => {
  const key = id.parse(Number(c.req.param('id'))),
    u = c.get('user')
  if (u.role === 'MAINTAINER')
    await one('SELECT id FROM maintenance_orders WHERE source_alert_id=? AND assignee_id=?', [key, u.id])
  return c.json(await timeline(key))
})
app.get('/api/permissions', (c) =>
  c.json(['viewer', 'app'].map((n) => readFileSync('evidence/permissions/' + n + '.txt', 'utf8'))),
)
const actions: Record<string, (p: unknown, u: Row) => Promise<unknown>> = {
  device: saveDevice,
  task: saveTask,
  zone: saveZone,
  user: saveUser,
  remove,
  alert: handleAlert,
  order: createOrder,
  move: moveOrder,
  ingest,
  series,
  report: (p, u) => {
    allow(u, 'OPERATOR', 'VIEWER')
    return report(p)
  },
}
app.post('/api/:action', async (c) => {
  const key = c.req.param('action')
  if (!Object.hasOwn(actions, key)) throw new Problem(404, '操作不存在')
  return c.json(await actions[key](await c.req.json(), c.get('user')))
})
app.use('/*', serveStatic({ root: './dist' }))
serve({ fetch: app.fetch, port: Number(process.env.PORT || 3100), hostname: '127.0.0.1' }, (info) =>
  console.log('衡测 http://127.0.0.1:' + info.port),
)
