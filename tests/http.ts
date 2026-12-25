import 'dotenv/config'
import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { request } from 'playwright'
const baseURL = 'http://127.0.0.1:' + (process.env.PORT || 3100)
const results: any[] = []
async function session(username: string) {
  const agent = await request.newContext({ baseURL })
  const login = await agent.post('/api/login', { data: { username, password: 'CampusDemo!26' } })
  assert.equal(login.status(), 200)
  return agent
}
const anon = await request.newContext({ baseURL }),
  viewer = await session('viewer'),
  op = await session('operator'),
  tech = await session('tech')
async function expectStatus(test: string, reply: Awaited<ReturnType<typeof anon.get>>, status: number) {
  assert.equal(reply.status(), status, test)
  results.push({ test, status })
  return reply.json()
}
await expectStatus('匿名清单', await anon.get('/api/data'), 401)
await expectStatus('只读用户修改任务', await viewer.post('/api/task', { data: {} }), 403)
await expectStatus('值班员修改设备', await op.post('/api/device', { data: {} }), 403)
await expectStatus('维护人员访问管理统计', await tech.post('/api/report', { data: { number: 1 } }), 403)
const list = await expectStatus('维护人员个人工单', await tech.get('/api/data'), 200)
assert.ok(list.orders.length > 0 && list.orders.every((x: any) => x.assignee_id === 4))
assert.ok(list.alerts.every((a: any) => list.orders.some((o: any) => o.source_alert_id === a.id)))
await expectStatus('非法查询编号', await viewer.post('/api/report', { data: { number: 6 } }), 400)
const qs = await expectStatus(
  '查看特定区域未确认告警',
  await viewer.post('/api/report', { data: { number: 1, zone: 1, state: 'OPEN' } }),
  200,
)
assert.ok(qs.data.length && qs.data.every((x: any) => x.zone === '精密制造区' && x.status === 'OPEN'))
const a = (await (await op.get('/api/data')).json()).alerts.find((x: any) => x.status === 'OPEN')
const before = await (await op.get('/api/events/' + a.id)).json()
const cmd = { id: a.id, action: 'resolve', note: '越级测试' }
const err = await expectStatus('拒绝越级解决', await op.post('/api/alert', { data: cmd }), 409)
const after = await (await op.get('/api/events/' + a.id)).json()
assert.deepEqual(before, after)
writeFileSync(
  'evidence/jump.json',
  JSON.stringify(
    { method: 'POST /api/alert', request: cmd, response: { status: 409, data: err }, before, after },
    null,
    2,
  ),
)
await viewer.post('/api/logout', { data: {} })
await expectStatus('注销后读取', await viewer.get('/api/data'), 401)
for (const agent of [anon, viewer, op, tech]) await agent.dispose()
writeFileSync('evidence/http.json', JSON.stringify(results, null, 2))
console.log('HTTP 校验通过', results.length)
