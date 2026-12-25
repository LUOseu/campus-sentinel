import { useState, useEffect } from 'react'
import { Plus, Download, Copy, Play, ShieldCheck } from 'lucide-react'
import { labels, metrics, units, type Metric } from '../contracts/rules'
import {
  type Shared,
  type R,
  api,
  num,
  date,
  Tag,
  Panel,
  Table,
  Busy,
  Err,
  Empty,
  exportCSV,
  SearchBox,
  options,
  names,
} from './shared'
const canEdit = (role: string) => ['OPERATOR', 'ADMIN'].includes(role)
export function Listing({ page, data, net, user, open, go }: Shared & { page: string }) {
  const [keyword, search] = useState(''),
    [zone, setZone] = useState(''),
    [status, filter] = useState(''),
    [level, setLevel] = useState(''),
    [m, metric] = useState('')
  const admin = user.role === 'ADMIN',
    edit = canEdit(user.role)
  const kinds: R = {
    devices: ['device', '新增设备', ['ACTIVE', 'MAINTENANCE', 'RETIRED']],
    tasks: ['task', '新增任务', ['ENABLED', 'DISABLED']],
    alerts: ['alert', '', ['OPEN', 'ACKNOWLEDGED', 'RESOLVED']],
    orders: ['order', '创建工单', ['PENDING', 'ASSIGNED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']],
  }
  const [kind, add, states] = kinds[page]
  const controls = (r: R) => (
    <div className="line">
      <button className="link" onClick={() => open(kind, r)}>
        编辑
      </button>
      <button
        className="link danger"
        onClick={() => open('delete', { ...r, kind: page === 'tasks' ? 'monitor_tasks' : 'devices' })}
      >
        删除
      </button>
    </div>
  )
  const rows = (data[page as keyof typeof data] || []).filter((r) => {
    const state =
      page === 'tasks' ? (r.is_active ? 'ENABLED' : 'DISABLED') : r.status || r.lifecycle_status
    return (
      (!zone || Number(zone) === r.zone_id) &&
      (!status || status === state) &&
      (!level || level === r.severity) &&
      (!m || m === r.metric) &&
      (!keyword ||
        [
          r.device_code,
          r.device_name,
          r.task_name,
          r.task_code,
          r.title,
          r.alert_code,
          r.order_code,
          r.display_name,
          r.model,
        ].some((v) => v?.toLowerCase().includes(keyword.toLowerCase())))
    )
  })
  const cols: R = {
    devices: ['设备名称 / 编码', '区域', '类型', '型号', '生命周期', '最新上报', '操作'],
    tasks: [
      '任务名称 / 编码',
      '设备',
      '指标',
      '严重下限',
      '警告下限',
      '警告上限',
      '严重上限',
      '间隔',
      '状态',
      '操作',
    ],
    alerts: ['告警编号 / 任务', '来源设备', '区域', '越限读数', '级别', '状态', '采样时间', '操作'],
    orders: ['工单标题 / 编号', '设备', '来源告警', '优先级', '承接人', '状态', '截止时间', '操作'],
  }
  return (
    <section>
      <div className="filters">
        <SearchBox value={keyword} set={search} placeholder="搜索名称或编号" />
        {['devices', 'alerts'].includes(page) && (
          <select aria-label="区域筛选" value={zone} onChange={(e) => setZone(e.target.value)}>
            <option value="">全部区域</option>
            {data.zones.map((z) => (
              <option key={z.id} value={z.id}>
                {z.name}
              </option>
            ))}
          </select>
        )}
        {page === 'tasks' && (
          <select aria-label="指标筛选" value={m} onChange={(e) => metric(e.target.value)}>
            <option value="">全部指标</option>
            {metrics.map((k) => (
              <option key={k} value={k}>
                {labels[k]}
              </option>
            ))}
          </select>
        )}
        {page === 'alerts' && (
          <select aria-label="告警级别" value={level} onChange={(e) => setLevel(e.target.value)}>
            <option value="">全部级别</option>
            {options(['CRITICAL', 'WARNING'])}
          </select>
        )}
        <select aria-label="状态筛选" value={status} onChange={(e) => filter(e.target.value)}>
          <option value="">全部状态</option>
          {options(states)}
        </select>
        {add && (admin || (edit && page === 'orders')) && (
          <button className="primary right" onClick={() => open(kind)}>
            <Plus />
            {add}
          </button>
        )}
      </div>
      <Table
        cols={cols[page]}
        rows={rows.map((r) => {
          const k = r.metric as Metric
          switch (page) {
            case 'devices':
              return [
                <>
                  <b>{r.device_name}</b>
                  <small>{r.device_code}</small>
                </>,
                r.zone,
                r.device_type,
                r.model,
                <Tag value={r.lifecycle_status} />,
                <Tag
                  value={
                    net[r.device_code] ? (net[r.device_code].value ? 'ONLINE' : 'OFFLINE') : 'UNKNOWN'
                  }
                />,
                <div className="line">
                  <button className="link" onClick={() => go('series', r.device_code)}>
                    时序
                  </button>
                  {admin && r.lifecycle_status !== 'RETIRED' && controls(r)}
                </div>,
              ]
            case 'tasks':
              return [
                <>
                  {r.task_name}
                  <small>{r.task_code}</small>
                </>,
                r.device_code,
                labels[k] + ' / ' + units[k],
                r.critical_min,
                r.warning_min,
                r.warning_max,
                r.critical_max,
                r.sample_interval_seconds + ' s',
                <Tag value={r.is_active ? 'ENABLED' : 'DISABLED'} />,
                admin ? controls(r) : '只读',
              ]
            case 'alerts':
              return [
                <>
                  {r.alert_code}
                  <small>{r.task_name}</small>
                </>,
                r.device_name,
                r.zone,
                labels[k] + ' ' + r.reading_value + ' ' + units[k],
                <Tag value={r.severity} />,
                <Tag value={r.status} />,
                date(r.reading_time, true),
                <button className="link" onClick={() => open('alert', r)}>
                  处理详情
                </button>,
              ]
            default:
              return [
                <>
                  {r.title}
                  <small>{r.order_code}</small>
                </>,
                r.device_name,
                r.alert_code || '计划维护',
                names[r.priority],
                r.display_name || '待指派',
                <Tag value={r.status} />,
                date(r.due_at),
                <button className="link" onClick={() => open('work', r)}>
                  工单详情
                </button>,
              ]
          }
        })}
      />
    </section>
  )
}
export function Admin({ data, open }: Shared) {
  return (
    <>
      <Panel
        title="园区区域"
        extra={
          <button onClick={() => open('zone')}>
            <Plus />
            新增区域
          </button>
        }
      >
        <Table
          cols={['编码', '名称', '位置', '操作']}
          compact
          rows={data.zones.map((z) => [
            z.code,
            z.name,
            z.location,
            <button className="link" onClick={() => open('zone', z)}>
              编辑区域
            </button>,
          ])}
          limit={data.zones.length || 1}
        />
      </Panel>
      <Panel
        title="用户与角色"
        extra={
          <button onClick={() => open('user')}>
            <Plus />
            新增用户
          </button>
        }
      >
        <Table
          cols={['登录名', '显示名称', '角色', '状态', '操作']}
          rows={data.users.map((u) => [
            u.username,
            u.display_name,
            names[u.role],
            <Tag value={u.is_active ? 'ENABLED' : 'DISABLED'} />,
            <button className="link" onClick={() => open('user', u)}>
              管理账号
            </button>,
          ])}
        />
      </Panel>
    </>
  )
}
const descriptions = [
  [
    '未闭环告警',
    '哪些异常需要值班人员处理？按严重级别、采样时间排序。',
    'alerts · monitor_tasks · devices · zones',
    '四表 JOIN',
  ],
  [
    '区域风险',
    '哪些区域告警集中？没有告警的区域也会保留。',
    'zones · devices · monitor_tasks · alerts',
    'LEFT JOIN · COUNT DISTINCT · CASE',
  ],
  [
    '监测覆盖',
    '哪些设备还没有监测任务？同时列出已覆盖指标和最小采样间隔。',
    'devices · zones · monitor_tasks',
    'GROUP_CONCAT · MIN',
  ],
  [
    '维护工作量',
    '哪些工单已逾期？已完成或已取消的工单不计入逾期，平均工时只计已完成项。',
    'users · maintenance_orders',
    'CASE · AVG · TIMESTAMPDIFF',
  ],
  [
    '告警响应',
    '各区从创建到确认、解决平均用时多少分钟？哪些告警超过一小时仍未确认？',
    'alerts · alert_events · monitor_tasks · devices · zones',
    '事件预聚合 · HAVING',
  ],
]
const titles: R = {
  device_code: '设备编码',
  device_name: '设备名称',
  zone_id: '区域 ID',
  zone: '区域',
  alert_code: '告警编号',
  metric: '指标',
  reading_value: '读数',
  severity: '级别',
  status: '状态',
  reading_time: '采样时间',
  devices: '设备数',
  alerts: '历史告警',
  pending: '未闭环',
  critical: '严重告警',
  tasks: '任务数',
  active_tasks: '启用数',
  metrics: '覆盖指标',
  min_seconds: '最短间隔 (s)',
  display_name: '维护人员',
  assigned: '指派数',
  completed: '完成数',
  overdue: '逾期数',
  avg_hours: '平均工时 (h)',
  ack_minutes: '平均确认 (min)',
  solve_minutes: '平均解决 (min)',
  unacked_1h: '超时未确认',
  late_codes: '超时编号',
}
export function Reports({ data, notify }: Shared) {
  const [index, select] = useState(0),
    [out, set] = useState<R>(),
    [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [permissions, show] = useState<string[]>()
  const [title, desc, tables, features] = descriptions[index]
  async function run(p: R) {
    wait(true)
    fail('')
    set(undefined)
    try {
      set(await api('report', { number: index + 1, ...p }))
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <>
      <div className="tabs">
        {descriptions.map(([n], i) => (
          <button
            disabled={busy}
            key={i}
            className={index === i ? 'selected' : ''}
            onClick={() => {
              select(i)
              set(undefined)
              fail('')
            }}
          >
            Q{i + 1}　{n}
          </button>
        ))}
      </div>
      <Panel title={title} extra={<em>MySQL</em>}>
        <div className="desc">
          {desc}
          <small>
            {tables}　 /　 {features}
          </small>
        </div>
        <form
          key={index}
          className="filters"
          onChange={() => set(undefined)}
          onSubmit={(e) => {
            e.preventDefault()
            const p: R = {}
            new FormData(e.currentTarget).forEach((v, k) => {
              if (v) p[k] = k === 'state' ? v : Number(v)
            })
            run(p)
          }}
        >
          {index === 3 ? (
            <select name="person">
              <option value="">全部维护人员</option>
              {data.users
                .filter((x) => x.role === 'MAINTAINER')
                .map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.display_name}
                  </option>
                ))}
            </select>
          ) : (
            <select name="zone">
              <option value="">全部区域</option>
              {data.zones.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          )}
          {index === 0 && (
            <select name="state">
              <option value="">全部未闭环</option>
              {options(['OPEN', 'ACKNOWLEDGED'])}
            </select>
          )}
          {index === 4 && (
            <input name="min_minutes" type="number" min="0" placeholder="最低平均确认分钟数" />
          )}
          <button className="primary" disabled={busy}>
            <Play />
            执行查询
          </button>
        </form>
        <Err msg={error} />
        {busy && <Busy />}
      </Panel>
      {out && (
        <>
          <Panel
            title={'查询结果　' + out.data.length + ' 行'}
            sub={'本次执行 ' + out.ms + ' ms　 /　 时间显示为北京时间'}
            extra={
              <button disabled={!out.data.length} onClick={() => exportCSV(out.data, 'Q' + (index + 1))}>
                <Download />
                导出 CSV
              </button>
            }
          >
            <Table
              limit={6}
              cols={Object.keys(out.data[0] || {}).map((k) => titles[k] || k)}
              rows={out.data.map((r: R) =>
                Object.entries(r).map(([k, v]) =>
                  k === 'reading_time' ? (
                    date(v, true)
                  ) : k === 'severity' || k === 'status' ? (
                    <Tag value={v} />
                  ) : (
                    v
                  ),
                ),
              )}
            />
          </Panel>
          <Panel
            title="本次 SQL"
            extra={
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(out.sql)
                    notify('已复制 SQL')
                  } catch {
                    notify('请手动选中 SQL 复制')
                  }
                }}
              >
                <Copy />
                复制 SQL
              </button>
            }
          >
            <pre>{out.sql}</pre>
          </Panel>
        </>
      )}
      <Panel
        title="数据库访问控制"
        extra={
          <button
            onClick={async () => {
              try {
                show(permissions ? undefined : await api('permissions'))
              } catch (e: any) {
                fail(e.message)
              }
            }}
          >
            <ShieldCheck />
            权限实测
          </button>
        }
      >
        <div className="desc">
          campus_admin 维护课程库，campus_app 执行业务操作，campus_viewer 仅能读取三个视图。
          <small>实测记录来自随项目交付的独立验收库。</small>
        </div>
        {permissions && <pre>{permissions.join('\n')}</pre>}
      </Panel>
    </>
  )
}
