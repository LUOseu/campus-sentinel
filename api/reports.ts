import { readFileSync } from 'node:fs'
import { queryInput } from '../contracts/rules.ts'
import { rows } from './db.ts'
const reports = readFileSync('sql/mysql/03_queries.sql', 'utf8')
  .split(/-- Q\d\n/)
  .slice(1)
export async function report(input: unknown) {
  const p = queryInput.parse(input)
  // Only validated numbers, two enumerated status literals and NULL can enter SQL.
  const sql = reports[p.number - 1]
    .trim()
    .replace(/@(zone|state|min_minutes|person)\b/g, (_, key: keyof typeof p) => {
      const v = p[key]
      return v == null ? 'NULL' : typeof v === 'string' ? "'" + v + "'" : String(v)
    })
  const start = performance.now(),
    data = await rows(sql)
  return { sql, data, ms: +(performance.now() - start).toFixed(2) }
}
