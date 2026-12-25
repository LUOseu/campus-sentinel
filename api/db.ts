import 'dotenv/config'
import mysql, { type PoolConnection, type PoolOptions, type Pool } from 'mysql2/promise'
export type Row = Record<string, any>
export type Db = Pool | PoolConnection
const host = process.env.MYSQL_HOST || '127.0.0.1'
export const config: PoolOptions = {
  host,
  allowPublicKeyRetrieval: host === '127.0.0.1',
  port: Number(process.env.MYSQL_PORT || 3306),
  database: 'campus',
  timezone: 'Z',
  decimalNumbers: true,
  charset: 'utf8mb4',
  connectionLimit: 10,
}
export const pool = mysql.createPool({
  ...config,
  user: 'campus_app',
  password: process.env.MYSQL_APP_PASSWORD,
})
pool.on('connection', (conn) => conn.query("SET time_zone='+00:00'"))
export async function rows(sql: string, args: any[] = [], c: Db = pool): Promise<Row[]> {
  return (await c.execute(sql, args))[0] as Row[]
}
export async function one(sql: string, args: any[] = [], c: Db = pool) {
  const row = (await rows(sql, args, c))[0]
  if (!row) throw new Problem(404, '未找到记录，请刷新后重试')
  return row
}
export async function write(sql: string, args: any[] = [], c: Db = pool) {
  return (await c.execute<mysql.ResultSetHeader>(sql, args))[0]
}
export class Problem extends Error {
  constructor(
    public status: 400 | 401 | 403 | 404 | 409 | 503,
    message: string,
  ) {
    super(message)
  }
}
export async function tx<T>(fn: (c: PoolConnection) => Promise<T>) {
  const c = await pool.getConnection()
  try {
    await c.beginTransaction()
    const result = await fn(c)
    await c.commit()
    return result
  } catch (e) {
    await c.rollback()
    throw e
  } finally {
    c.release()
  }
}
