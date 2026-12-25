import mysql from 'mysql2/promise'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { config } from '../api/db.ts'
const c = await mysql.createConnection({
  ...config,
  database: undefined,
  user: 'root',
  password: process.env.MYSQL_ROOT_PASSWORD,
  multipleStatements: true,
})
const sql = (name: string) => readFileSync('sql/mysql/' + name + '.sql', 'utf8')
const record = process.env.RECORD_INIT === '1'
function save(file: string, value: unknown) {
  if (record) writeFileSync('evidence/' + file + '.txt', JSON.stringify(value, null, 2) + '\n')
}
try {
  if (record) mkdirSync('evidence/explain', { recursive: true })
  const [existing] = await c.query<mysql.RowDataPacket[]>(
    "SELECT User FROM mysql.user WHERE User IN ('campus_app','campus_viewer','campus_admin')",
  )
  if (existing.length) throw Error('示例账号已存在，停止初始化。请使用新实例。')
  let grants = sql('04_access_control')
  for (const [sample, key] of [
    ['DemoAdm!26_Local', 'ADMIN'],
    ['DemoApp!26_Local', 'APP'],
    ['DemoSee!26_Local', 'VIEWER'],
  ]) {
    const pass = process.env['MYSQL_' + key + '_PASSWORD']
    if (!pass || !/^[A-Za-z0-9!_@#$%.-]{10,64}$/.test(pass))
      throw Error('请检查 ' + key + ' 本地演示密码')
    grants = grants.replaceAll(sample, pass)
  }
  await c.query(sql('01_schema'))
  await c.query(sql('02_seed'))
  for (const phase of ['before', 'after']) {
    if (phase === 'after') await c.query(sql('06_indexes'))
    await c.query('ANALYZE TABLE alerts,maintenance_orders')
    for (const [name, q] of Object.entries({
      alerts: "SELECT * FROM alerts WHERE status='OPEN' ORDER BY reading_time DESC LIMIT 10",
      maintenance:
        "SELECT * FROM maintenance_orders WHERE assignee_id=4 AND status='ASSIGNED' ORDER BY due_at LIMIT 10",
    })) {
      save('explain/' + name + '-' + phase, { query: q, plan: (await c.query('EXPLAIN ' + q))[0] })
    }
  }
  await c.query(sql('07_views'))
  await c.query(grants).catch((e: any) => {
    throw Error('账号授权失败，检查密码策略与管理员权限。' + e.code)
  })
  const [results] = await c.query(sql('05_crud_demo'))
  save('crud', (results as any[]).filter(Array.isArray))
  console.log('MySQL 初始化完成，临时 CRUD 数据已清理。')
} finally {
  await c.end()
}
