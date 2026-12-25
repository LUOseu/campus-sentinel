import { useEffect, useState, type ReactNode } from 'react'
import { ChevronLeft, ChevronRight, Inbox, LoaderCircle, X, Search } from 'lucide-react'
export type R = Record<string, any>
export interface Data {
  devices: R[]
  tasks: R[]
  zones: R[]
  alerts: R[]
  orders: R[]
  users: R[]
  summary: R[]
}
export type Shared = {
  user: R
  data: Data
  net: R
  open: (name: string, row?: R) => void
  go: (page: string, device?: string) => void
  notify: (msg: string) => void
}
export async function api(route: string, body?: any) {
  const response = await fetch(
    '/api/' + route,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) },
  )
  const data = await response.json()
  if (!response.ok) {
    if (response.status === 401 && route !== 'login') window.dispatchEvent(new Event('expired'))
    throw Error(data.error || '请求失败，请重试')
  }
  return data
}
export const names: R = {
  ADMIN: '管理员',
  OPERATOR: '值班员',
  MAINTAINER: '维护员',
  VIEWER: '访客',
  OPEN: '待确认',
  ACKNOWLEDGED: '已确认',
  RESOLVED: '已解决',
  ACTIVE: '在役',
  RETIRED: '已退役',
  MAINTENANCE: '维护中',
  PENDING: '待派单',
  ASSIGNED: '已派单',
  IN_PROGRESS: '处理中',
  COMPLETED: '已完成',
  CANCELLED: '已取消',
  CRITICAL: '严重',
  WARNING: '警告',
  LOW: '低',
  MEDIUM: '中',
  HIGH: '高',
  URGENT: '紧急',
  ONLINE: '在线',
  OFFLINE: '离线',
  UNKNOWN: '无读数',
  ENABLED: '启用',
  DISABLED: '停用',
}
export const local = (t: any) => new Date(new Date(t).getTime() + 28800000).toISOString().slice(0, 19)
export const date = (t: any, full = false) =>
  t
    ? local(t)
        .replace('T', ' ')
        .slice(full ? 0 : 5, full ? 19 : 16)
    : '—'
export const ms = (s: string) => new Date(s + '+08:00').getTime()
export const num = (v: any) =>
  v == null ? '—' : Number(v.toFixed(3)).toLocaleString('zh-CN', { maximumFractionDigits: 3 })
export const options = (xs: string[]) =>
  xs.map((v) => (
    <option key={v} value={v}>
      {names[v] || v}
    </option>
  ))
export function Tag({ value }: { value: string }) {
  return <span className={'tag ' + value}>{names[value] || value}</span>
}
export function Empty({ children = '没有符合条件的记录' }: { children?: ReactNode }) {
  return (
    <div className="empty">
      <Inbox />
      {children}
    </div>
  )
}
export function Busy() {
  return (
    <div className="empty">
      <LoaderCircle className="spin" />
      正在读取数据
    </div>
  )
}
export function Err({ msg }: { msg: string }) {
  return msg ? (
    <div className="error" role="alert">
      {msg}
    </div>
  ) : null
}
export function SearchBox({
  value,
  set,
  placeholder,
}: {
  value: string
  set: (v: string) => void
  placeholder: string
}) {
  return (
    <div className="search">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </div>
  )
}
export function Table({
  cols,
  rows,
  limit = 10,
  compact = false,
}: {
  cols: string[]
  rows: ReactNode[][]
  limit?: number
  compact?: boolean
}) {
  const [page, set] = useState(0),
    last = Math.max(0, Math.ceil(rows.length / limit) - 1),
    current = Math.min(last, page)
  useEffect(() => set(0), [rows.length, cols.join('')])
  return (
    <>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {cols.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.slice(current * limit, (current + 1) * limit).map((row, i) => (
              <tr key={i}>
                {row.map((v, j) => (
                  <td key={j}>{v ?? '—'}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!rows.length ? (
        <Empty />
      ) : (
        !compact && (
          <footer>
            <span>共 {rows.length} 条记录</span>
            <div className="line">
              <button
                className="icon"
                aria-label="上一页"
                disabled={!current}
                onClick={() => set(current - 1)}
              >
                <ChevronLeft />
              </button>
              {current + 1} / {last + 1}
              <button
                className="icon"
                aria-label="下一页"
                disabled={current >= last}
                onClick={() => set(current + 1)}
              >
                <ChevronRight />
              </button>
            </div>
          </footer>
        )
      )}
    </>
  )
}
export function Panel({
  title,
  extra,
  children,
  sub,
}: {
  title: string
  extra?: ReactNode
  children: ReactNode
  sub?: string
}) {
  return (
    <section>
      <header>
        <div>
          <h3>{title}</h3>
          {sub && <small>{sub}</small>}
        </div>
        {extra}
      </header>
      {children}
    </section>
  )
}
export function Drawer({
  title,
  close,
  children,
}: {
  title: string
  close: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('keydown', esc)
    return () => document.removeEventListener('keydown', esc)
  }, [close])
  return (
    <div
      className="shade"
      onMouseDown={(e) => {
        if (e.currentTarget === e.target) close()
      }}
    >
      <aside role="dialog" aria-modal="true" aria-label={title}>
        <header>
          <h2>{title}</h2>
          <button className="icon" aria-label="关闭" onClick={close}>
            <X />
          </button>
        </header>
        {children}
      </aside>
    </div>
  )
}
export function exportCSV(rows: R[], file: string) {
  if (!rows.length) return
  const cell = (x: any) => {
    let value = String(x ?? '')
    if (typeof x === 'string' && /^[=+@-]/.test(value)) value = "'" + value
    return '"' + value.replaceAll('"', '""') + '"'
  }
  const content = [Object.keys(rows[0]), ...rows.map((r) => Object.values(r))]
    .map((r) => r.map(cell).join(','))
    .join('\r\n')
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob(['\ufeff' + content], { type: 'text/csv;charset=utf-8' }))
  a.download = file + '.csv'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}
