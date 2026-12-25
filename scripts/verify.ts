import mysql from 'mysql2/promise'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { config, pool, one, rows, Problem, type Row } from '../api/db.ts'
import { ingest, online, query, series } from '../api/iot.ts'
import { report } from '../api/reports.ts'
import { handleAlert, moveOrder, createOrder } from '../api/workflows.ts'
import { remove, saveDevice, saveTask } from '../api/inventory.ts'
import { severity, type Metric } from '../contracts/rules.ts'
if (process.env.VERIFY_FRESH !== 'yes') throw Error('仅限全新课程测试库，确认后指定 VERIFY_FRESH=yes')
const root = await mysql.createConnection({
  ...config,
  user: 'root',
  password: process.env.MYSQL_ROOT_PASSWORD,
})
const db = async (sql: string, p: any[] = []) => (await root.query(sql, p))[0] as Row[]
const result: Row = { time: new Date(), tests: [] }
const dir = process.env.MYSQL_ONLY ? 'evidence/mariadb' : 'evidence'
const save = (name: string, data: unknown) => {
  const file = dir + '/' + name
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true })
  writeFileSync(file, typeof data === 'string' ? data + '\n' : JSON.stringify(data, null, 2) + '\n')
}
async function check(name: string, fn: () => Promise<any>) {
  try {
    const actual = await fn()
    result.tests.push({ name, pass: true, actual })
    console.log('PASS', name)
    return actual
  } catch (e: any) {
    result.tests.push({ name, pass: false, error: e.code || e.message })
    throw e
  }
}
const admin = { id: 1, role: 'ADMIN' },
  op = { id: 2, role: 'OPERATOR' },
  viewer = { id: 8, role: 'VIEWER' },
  tech = { id: 4, role: 'MAINTAINER' }
const testTime = 1798128300000
const sample = { device_code: 'HC_001', timestamp: testTime, temperature: 47.625, online: true }
const testId = 'QA_' + Date.now()
const eventQuery =
  'SELECT status,(SELECT COUNT(*) FROM alert_events WHERE alert_id=a.id) AS events FROM alerts a WHERE id=?'
async function denied(fn: () => Promise<any>, status: number) {
  await assert.rejects(fn, (e) => e instanceof Problem && e.status === status)
}
async function permissions() {
  for (const key of ['admin', 'app', 'viewer']) {
    const conn = await mysql.createConnection({
      ...config,
      user: 'campus_' + key,
      password: process.env['MYSQL_' + key.toUpperCase() + '_PASSWORD'],
    })
    const log: string[] = []
    async function sql(stmt: string, expected: boolean) {
      try {
        const [r] = await conn.query(stmt)
        assert.ok(expected, 'unexpected success')
        log.push('ALLOW  ' + stmt + '  ' + JSON.stringify(r))
      } catch (e: any) {
        if (expected || ![1142, 1143].includes(e.errno)) throw e
        log.push('DENY   ' + stmt + '  ' + e.code + ' (' + e.errno + ')')
      }
    }
    try {
      await conn.beginTransaction()
      if (key === 'viewer') {
        for (const view of ['v_alert_worklist', 'v_zone_alert_summary', 'v_device_monitoring_coverage'])
          await sql('SELECT COUNT(*) AS n FROM ' + view, true)
        await sql('SELECT id FROM users LIMIT 1', false)
        await sql(
          "INSERT INTO devices(zone_id,device_code,device_name,device_type) VALUES(1,'QA_NO','测试','传感器')",
          false,
        )
      } else if (key === 'app') {
        await sql('UPDATE devices SET device_name=device_name WHERE id=1', true)
        await sql('DELETE FROM alerts WHERE id=1', false)
        await sql('DELETE FROM alert_events WHERE id=1', false)
        await sql("UPDATE alert_events SET note='x' WHERE id=1", false)
        await sql('DELETE FROM maintenance_orders WHERE id=1', false)
      } else await sql('SELECT COUNT(*) AS n FROM users', true)
    } finally {
      await conn.rollback()
      await conn.end()
      save('permissions/' + key + '.txt', log.join('\n'))
    }
  }
}
async function constraints() {
  const cases: [string, string, number[]][] = [
    ['PK', "INSERT INTO zones(id,code,name) VALUES(1,'QA_PK','测试')", [1062]],
    ['NOT NULL', 'UPDATE devices SET device_name=NULL WHERE id=1', [1048]],
    ['UNIQUE', "UPDATE devices SET device_code='HC_002' WHERE id=1", [1062]],
    ['FK', 'UPDATE devices SET zone_id=987654 WHERE id=1', [1452]],
    ['重复指标', "UPDATE monitor_tasks SET metric='humidity' WHERE id=1", [1062]],
    [
      '重复读数',
      "INSERT INTO alerts(alert_code,task_id,reading_time,reading_value,severity,message) SELECT 'QA_FALSE',task_id,reading_time,reading_value,severity,message FROM alerts WHERE id=1",
      [1062],
    ],
    ['历史设备', 'DELETE FROM devices WHERE id=1', [1451]],
    ['历史任务', 'DELETE FROM monitor_tasks WHERE id=(SELECT task_id FROM alerts WHERE id=1)', [1451]],
    ...[
      'warning_min=60',
      'critical_min=11',
      'critical_max=30',
      'warning_max=NULL,warning_min=NULL,critical_min=NULL,critical_max=NULL',
      'sample_interval_seconds=0',
    ].map(
      (x) =>
        ['阈值或间隔', 'UPDATE monitor_tasks SET ' + x + ' WHERE id=1', [3819, 4025]] as [
          string,
          string,
          number[],
        ],
    ),
    [
      '工单缺结果',
      "UPDATE maintenance_orders SET status='COMPLETED' WHERE status='PENDING'",
      [3819, 4025],
    ],
    [
      '跳级事件',
      "INSERT INTO alert_events(alert_id,from_status,to_status,actor_user_id) VALUES(120,'OPEN','RESOLVED',2)",
      [3819, 4025, 1062],
    ],
  ]
  const rejected = []
  for (const [name, q, errors] of cases) {
    await root.beginTransaction()
    try {
      await db(q)
      assert.fail(name + ' 未拒绝')
    } catch (e: any) {
      if (!errors.includes(e.errno)) throw e
      rejected.push({ name, q, errno: e.errno })
    } finally {
      await root.rollback()
    }
  }
  save('constraints.json', rejected)
  return rejected.length
}
const encode = (s: any) =>
  '"' + String(s instanceof Date ? s.toISOString() : (s ?? '')).replaceAll('"', '""') + '"'
async function reports() {
  const sizes = []
  for (let number = 1; number <= 5; number++) {
    const { data } = await report({ number })
    const q = readFileSync('sql/mysql/03_queries.sql', 'utf8').split(/-- Q\d\n/)[number]
    const actual = await db(q)
    assert.deepEqual(actual, data)
    if (number < 4) {
      const view = ['v_alert_worklist', 'v_zone_alert_summary', 'v_device_monitoring_coverage'][
        number - 1
      ]
      assert.deepEqual(
        (await db('SELECT * FROM ' + view)).map((x) => JSON.stringify(x)).sort(),
        data.map((x) => JSON.stringify(x)).sort(),
      )
    }
    if (number === 2)
      assert.equal(
        data.reduce((n, r) => n + r.alerts, 0),
        120,
      )
    if (number === 3) assert.equal(data.filter((d) => d.tasks === 0).length, 2)
    if (number === 4) assert.ok(data.some((r) => r.assigned === 0 && r.avg_hours === null))
    sizes.push(data.length)
    save(
      'query-results/Q' + number + '.csv',
      [
        Object.keys(data[0]).join(','),
        ...data.map((row) => Object.values(row).map(encode).join(',')),
      ].join('\n'),
    )
  }
  return sizes
}
async function counts() {
  const n: Row = {}
  for (const t of [
    'zones',
    'users',
    'devices',
    'monitor_tasks',
    'alerts',
    'alert_events',
    'maintenance_orders',
  ])
    n[t] = (await one('SELECT COUNT(*) AS n FROM ' + t)).n
  assert.deepEqual(Object.values(n), [6, 8, 24, 36, 120, 311, 30])
  n.status = await db('SELECT status,COUNT(*) AS n FROM alerts GROUP BY status ORDER BY status')
  n.life = await db('SELECT lifecycle_status,COUNT(*) AS n FROM devices GROUP BY lifecycle_status')
  n.tasks_enabled = (await one('SELECT COUNT(*) AS n FROM monitor_tasks WHERE is_active')).n
  const bad = await db(
    'SELECT a.id FROM alerts a WHERE a.status<>(SELECT to_status FROM alert_events WHERE alert_id=a.id ORDER BY occurred_at DESC,id DESC LIMIT 1) OR NOT EXISTS(SELECT 1 FROM alert_events e WHERE e.alert_id=a.id)',
  )
  assert.equal(bad.length, 0)
  save('counts.txt', n)
  return n
}
async function verifyIoT() {
  const n = (await query('COUNT TIMESERIES root.campus.**')).values[0][0]
  assert.equal(n, 144)
  const status = await online()
  const counts: Row = {}
  const evidence = await rows(
    'SELECT a.*,t.metric,t.critical_min,t.critical_max,t.warning_min,t.warning_max,d.device_code FROM alerts a JOIN monitor_tasks t ON t.id=a.task_id JOIN devices d ON d.id=t.device_id',
  )
  let checked = 0
  for (const { device_code: d } of await rows('SELECT device_code FROM devices ORDER BY id')) {
    const data = await query('SELECT * FROM root.campus.' + d)
    counts[d] = data.timestamps.length
    assert.equal(counts[d], 2016)
    assert.equal(data.values.length, 6)
    for (const a of evidence.filter((r) => r.device_code === d)) {
      const col = data.expressions.indexOf('root.campus.' + d + '.' + a.metric)
      const v = data.values[col][data.timestamps.indexOf(a.reading_time.getTime())]
      assert.equal(v, a.reading_value)
      assert.equal(severity(v, a as Parameters<typeof severity>[1]), a.severity)
      checked++
    }
  }
  assert.equal(checked, 120)
  const values = {
    measurements: n,
    counts,
    total: Object.values(counts).reduce((a, b) => a + b, 0),
    online: Object.values(status).filter((s) => s.value).length,
    matchedAlerts: checked,
  }
  save('iotdb/count-result.txt', values)
  return values
}
async function crud() {
  const d = await saveDevice(
    {
      device_code: testId,
      device_name: '质检',
      zone_id: 1,
      device_type: '环境',
      lifecycle_status: 'ACTIVE',
    },
    admin,
  )
  try {
    assert.equal((await saveDevice({ ...d, device_name: '复测' }, admin)).device_name, '复测')
    const t = await saveTask(
      {
        device_id: d.id,
        task_name: '配置',
        metric: 'temperature',
        warning_min: null,
        warning_max: 32,
        critical_min: null,
        critical_max: 40,
        is_active: true,
        sample_interval_seconds: 30,
      },
      admin,
    )
    assert.equal((await saveTask({ ...t, is_active: false, warning_max: 33 }, admin)).warning_max, 33)
    await remove({ id: t.id, kind: 'monitor_tasks' }, admin)
    await remove({ id: d.id, kind: 'devices' }, admin)
    await denied(() => remove({ id: 1, kind: 'devices' }, admin), 409)
    await denied(() => saveDevice(d, viewer), 403)
  } finally {
    await db('DELETE FROM monitor_tasks WHERE device_id=?', [d.id])
    await db('DELETE FROM devices WHERE id=?', [d.id])
    const left = (await query('COUNT TIMESERIES root.campus.' + testId + '.*')).values[0][0]
    if (left) await dropSeries('DELETE TIMESERIES root.campus.' + testId + '.*')
    assert.equal(left, 0, '临时测点应已删除')
  }
}
async function dropSeries(sql: string) {
  const auth = Buffer.from(process.env.IOTDB_USER + ':' + process.env.IOTDB_PASSWORD).toString('base64')
  const response = await fetch(process.env.IOTDB_URL + '/rest/v2/nonQuery', {
    method: 'POST',
    headers: { Authorization: 'Basic ' + auth, 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql }),
  })
  assert.equal(((await response.json()) as any).code, 200)
}
async function fault() {
  const saved = process.env.IOTDB_URL
  try {
    process.env.IOTDB_URL = 'http://127.0.0.1:1'
    await denied(() => ingest(sample, op), 503)
    assert.equal((await one('SELECT COUNT(*) AS n FROM alerts')).n, 120)
  } finally {
    process.env.IOTDB_URL = saved
  }
  await db(
    "CREATE TRIGGER qa_block BEFORE INSERT ON alerts FOR EACH ROW BEGIN IF NEW.reading_value=47.625 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='QA'; END IF; END",
  )
  try {
    await assert.rejects(() => ingest(sample, op), /IoTDB 已写入/)
    assert.equal((await one('SELECT COUNT(*) AS n FROM alerts')).n, 120)
    const v = await series({
      device_code: sample.device_code,
      metric: 'temperature',
      start: testTime,
      end: testTime,
    })
    assert.equal(v.points[0].value, 47.625)
  } finally {
    await db('DROP TRIGGER qa_block')
  }
}
async function workflow() {
  const first = await ingest(sample, op)
  const a = first.alerts[0]
  assert.equal(a.severity, 'CRITICAL')
  assert.equal((await ingest(sample, op)).alerts[0].id, a.id)
  await denied(() => ingest({ ...sample, temperature: 48 }, op), 409)
  const s = await series({
    device_code: sample.device_code,
    metric: 'temperature',
    start: testTime,
    end: testTime,
  })
  assert.deepEqual(
    [s.avg, s.min, s.max, s.count, s.latest.temperature.value],
    [47.625, 47.625, 47.625, 1, 47.625],
  )
  const ack = { id: a.id, action: 'ack', note: '校验' }
  await denied(() => handleAlert({ ...ack, action: 'resolve' }, op), 409)
  await denied(() => handleAlert(ack, viewer), 403)
  await assert.rejects(() => handleAlert(ack, { ...op, id: 9000000 }), { errno: 1452 })
  const afterFailure = await one(eventQuery, [a.id])
  assert.deepEqual(afterFailure, { status: 'OPEN', events: 1 })
  const both = await Promise.allSettled([handleAlert(ack, op), handleAlert(ack, op)])
  assert.equal(both.filter((b) => b.status === 'fulfilled').length, 1)
  assert.ok(both.some((b) => b.status === 'rejected' && b.reason.status === 409))
  const done = await handleAlert({ ...ack, action: 'resolve' }, op)
  assert.equal(done.events.length, 3)
  await denied(() => handleAlert({ ...ack, action: 'resolve' }, op), 409)
  const form = {
    device_id: 1,
    source_alert_id: a.id,
    title: testId,
    description: '检查',
    priority: 'HIGH',
  }
  const o = await createOrder(form, op)
  await assert.rejects(() => createOrder(form, op), { errno: 1062 })
  await denied(() => moveOrder({ id: o.id, action: 'start' }, admin), 409)
  await moveOrder({ id: o.id, action: 'assign', assignee_id: 4 }, admin)
  await denied(() => moveOrder({ id: o.id, action: 'start' }, { ...tech, id: 5 }), 403)
  await moveOrder({ id: o.id, action: 'start' }, tech)
  await denied(() => moveOrder({ id: o.id, action: 'complete' }, tech), 400)
  const final = await moveOrder({ id: o.id, action: 'complete', note: '已校准' }, tech)
  assert.equal(final.status, 'COMPLETED')
  const plan = await createOrder({ ...form, source_alert_id: null }, op)
  await moveOrder({ id: plan.id, action: 'cancel', note: '计划调整' }, admin)
  await denied(() => moveOrder({ id: plan.id, action: 'start' }, admin), 409)
  return {
    afterFailure,
    concurrent: both.map((b) => b.status),
    timeline: done.events.map((e) => e.to_status),
    order: final.status,
    point: s.points[0],
  }
}
try {
  result.mysql = (await one('SELECT VERSION() AS v')).v
  result.counts = await check('七表计数及状态投影', counts)
  await check('三账号授权与拒绝', permissions)
  await check('数据库约束拒绝', constraints)
  await check('Q1–Q5 与独立 SQL、三个视图一致', reports)
  if (!process.env.MYSQL_ONLY) {
    result.iotdb = (await query('SHOW VERSION')).values[0][0]
    await check('24 台对齐数据、120 条告警逐点比对', verifyIoT)
    await check('设备与任务 CRUD、历史保护、角色限制', crud)
    const prior = await query('SELECT * FROM root.campus.HC_001 WHERE time=' + testTime)
    assert.equal(prior.timestamps.length, 0)
    try {
      await check('IoTDB 不可用与跨库部分失败', fault)
      await check('重试幂等、跳级、事件回滚、并发确认、工单流转及越权', workflow)
    } finally {
      await db('DELETE FROM maintenance_orders WHERE title=?', [testId])
      await db(
        'DELETE e FROM alert_events e JOIN alerts a ON a.id=e.alert_id WHERE a.task_id=1 AND a.reading_time=?',
        [new Date(testTime)],
      )
      await db('DELETE FROM alerts WHERE task_id=1 AND reading_time=?', [new Date(testTime)])
      await dropSeries(
        'DELETE FROM root.campus.HC_001.temperature,root.campus.HC_001.online WHERE time=' + testTime,
      )
    }
    await check('清理后复核', counts)
  }
  result.completed = true
} finally {
  save('verification.json', result)
  await root.end()
  await pool.end()
}
