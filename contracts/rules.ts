import { z } from 'zod'
export const metrics = ['temperature', 'humidity', 'pm25', 'power_kw', 'vibration'] as const
export type Metric = (typeof metrics)[number]
export const units = {
  temperature: '°C',
  humidity: '%',
  pm25: 'μg/m³',
  power_kw: 'kW',
  vibration: 'mm/s',
}
export const labels = {
  temperature: '温度',
  humidity: '相对湿度',
  pm25: 'PM2.5',
  power_kw: '功率',
  vibration: '振动',
}
export const id = z.number().int().positive().safe()
export const code = z
  .string()
  .regex(/^[A-Z][A-Z0-9_]{0,63}$/, '编码以大写字母开头，仅限大写字母、数字和下划线')
export const text = (n = 100) => z.string().trim().min(1, '必填项不能为空').max(n)
export const role = z.enum(['ADMIN', 'OPERATOR', 'MAINTAINER', 'VIEWER'])
export const device = z.object({
  device_code: code,
  device_name: text(),
  zone_id: id,
  device_type: text(40),
  model: text(80).nullish(),
  serial_no: text(80).nullish(),
  installed_at: z.iso.date().nullish(),
  lifecycle_status: z.enum(['ACTIVE', 'MAINTENANCE', 'RETIRED']),
})
const decimal = z
  .number()
  .min(-99999999999)
  .max(99999999999)
  .refine((v) => Number(v.toFixed(3)) === v, '最多保留三位小数')
const limit = decimal.nullable()
export const task = z
  .object({
    task_name: text(),
    device_id: id,
    metric: z.enum(metrics),
    sample_interval_seconds: id.max(2147483647),
    is_active: z.boolean(),
    warning_min: limit,
    warning_max: limit,
    critical_min: limit,
    critical_max: limit,
  })
  .refine((t) => {
    const limits = [t.critical_min, t.warning_min, t.warning_max, t.critical_max].filter(
      (v) => v != null,
    )
    return limits.length > 0 && limits.every((v, i) => !i || v >= limits[i - 1])
  }, '请至少设置一个阈值，并满足严重下限 ≤ 警告下限 ≤ 警告上限 ≤ 严重上限')
type Limits = Pick<z.infer<typeof task>, 'critical_min' | 'critical_max' | 'warning_min' | 'warning_max'>
export function severity(v: number, t: Limits) {
  if (!Number.isFinite(v)) throw Error('无效读数')
  if ((t.critical_min != null && v <= t.critical_min) || (t.critical_max != null && v >= t.critical_max))
    return 'CRITICAL'
  if ((t.warning_min != null && v <= t.warning_min) || (t.warning_max != null && v >= t.warning_max))
    return 'WARNING'
  return null
}
export const timestamp = z
  .number()
  .int()
  .min(Date.UTC(2000, 0, 1))
  .max(Date.UTC(2100, 0, 1))
export const reading = z
  .strictObject({
    device_code: code,
    timestamp,
    temperature: decimal.min(-273.15).max(2000).optional(),
    humidity: decimal.min(0).max(100).optional(),
    pm25: decimal.nonnegative().optional(),
    power_kw: decimal.nonnegative().optional(),
    vibration: decimal.nonnegative().optional(),
    online: z.boolean().optional(),
  })
  .refine((r) => metrics.some((m) => r[m] != null), '请填写至少一个数值指标')
export const range = z
  .object({
    device_code: code,
    metric: z.enum(metrics),
    start: timestamp,
    end: timestamp,
    limit: id.max(5000).default(2016),
    order: z.enum(['ASC', 'DESC']).default('DESC'),
  })
  .refine((r) => r.start <= r.end, '起始时间不能晚于结束时间')
export const moves: Record<string, Record<string, string>> = {
  OPEN: { ack: 'ACKNOWLEDGED' },
  ACKNOWLEDGED: { resolve: 'RESOLVED' },
  PENDING: { assign: 'ASSIGNED', cancel: 'CANCELLED' },
  ASSIGNED: { start: 'IN_PROGRESS', cancel: 'CANCELLED' },
  IN_PROGRESS: { complete: 'COMPLETED', cancel: 'CANCELLED' },
}
export function next(state: string, action: string) {
  return Object.hasOwn(moves, state) && Object.hasOwn(moves[state], action) ? moves[state][action] : null
}
export const queryInput = z.object({
  number: id.max(5),
  zone: id.nullish(),
  person: id.nullish(),
  state: z.enum(['OPEN', 'ACKNOWLEDGED']).nullish(),
  min_minutes: z.number().min(0).max(1e8).nullish(),
})
