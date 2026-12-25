import test from 'node:test'
import assert from 'node:assert/strict'
import { severity, task, range, reading, code, next, queryInput } from '../contracts/rules.ts'
const t = { critical_min: 5, warning_min: 10, warning_max: 32, critical_max: 40 }
for (const [v, result] of [
  [4, 'CRITICAL'],
  [5, 'CRITICAL'],
  [10, 'WARNING'],
  [25, null],
  [32, 'WARNING'],
  [40, 'CRITICAL'],
  [42, 'CRITICAL'],
] as const)
  test('温度 ' + v, () => assert.equal(severity(v, t), result))
test('单侧阈值与严重优先', () => {
  assert.equal(severity(3, { ...t, critical_min: null, warning_min: null }), null)
  assert.equal(severity(50, { ...t, critical_max: null, warning_max: null }), null)
  assert.equal(severity(32, { ...t, critical_max: 32 }), 'CRITICAL')
  for (const v of [NaN, Infinity, -Infinity]) assert.throws(() => severity(v, t))
})
test('配置组合校验', () => {
  const p = {
    task_name: 't',
    device_id: 1,
    metric: 'humidity',
    sample_interval_seconds: 1,
    is_active: true,
    ...t,
  }
  assert.ok(task.safeParse(p).success)
  for (const x of [
    { critical_min: 12 },
    { warning_max: 9 },
    { critical_max: 20 },
    { sample_interval_seconds: 0 },
    { warning_min: null, warning_max: null, critical_min: null, critical_max: null },
    { critical_min: 50, critical_max: null, warning_min: null },
  ])
    assert.ok(!task.safeParse({ ...p, ...x }).success)
})
test('所有合法及非法状态转换', () => {
  const edges = [
    'OPEN ack ACKNOWLEDGED',
    'ACKNOWLEDGED resolve RESOLVED',
    'PENDING assign ASSIGNED',
    'ASSIGNED start IN_PROGRESS',
    'IN_PROGRESS complete COMPLETED',
    'PENDING cancel CANCELLED',
    'ASSIGNED cancel CANCELLED',
    'IN_PROGRESS cancel CANCELLED',
  ]
  for (const state of new Set(edges.flatMap((s) => s.split(' ').filter((_, i) => i !== 1))))
    for (const action of ['ack', 'resolve', 'assign', 'start', 'complete', 'cancel', 'other']) {
      const expected = edges.find((s) => s.startsWith(state + ' ' + action + ' '))?.split(' ')[2] ?? null
      assert.equal(next(state, action), expected)
    }
})
test('测点、范围与查询白名单', () => {
  const p = { device_code: 'HC_001', timestamp: Date.now() }
  for (const x of [
    { online: true },
    { power_kw: -1 },
    { humidity: 101 },
    { temperature: Infinity },
    { vibration: 1, other: 4 },
    { pm25: 0.0001 },
  ])
    assert.ok(!reading.safeParse({ ...p, ...x }).success)
  assert.ok(reading.safeParse({ ...p, pm25: 0 }).success)
  for (const s of ['x', 'A.*', 'A B', '1', 'A;']) assert.ok(!code.safeParse(s).success)
  const q = { device_code: p.device_code, start: p.timestamp, end: p.timestamp + 1, metric: 'pm25' }
  for (const a of [
    { limit: 5001 },
    { limit: 0 },
    { start: q.end + 1 },
    { metric: '*' },
    { order: 'ANY' },
  ])
    assert.ok(!range.safeParse({ ...q, ...a }).success)
  assert.ok(!queryInput.safeParse({ number: 6 }).success)
})
