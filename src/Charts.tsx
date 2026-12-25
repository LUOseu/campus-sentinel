import { useEffect, useState } from 'react'
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  ReferenceLine,
} from 'recharts'
import { ArrowUpRight, Boxes, RadioTower, ScanLine, TriangleAlert, Plus, Download } from 'lucide-react'
import { metrics, labels, units, type Metric } from '../contracts/rules'
import {
  type Shared,
  type R,
  api,
  num,
  date,
  ms,
  local,
  Tag,
  Panel,
  Table,
  Busy,
  Err,
  Empty,
  exportCSV,
} from './shared'
function Trend({ points, unit, task }: { points: R[]; unit: string; task?: R }) {
  if (!points.length) return <Empty>该时段没有采样，请调整区间或写入读数</Empty>
  const values = points.map((p) => p.value)
  const lo = Math.min(...values),
    hi = Math.max(...values),
    padding = Math.max(1, (hi - lo) * 0.12)
  const threshold = task?.is_active ? task.warning_max : null
  return (
    <div className="graph">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={points} margin={{ top: 15, right: 22, left: -10, bottom: 3 }}>
          <defs>
            <linearGradient id="tint" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#0ca589" stopOpacity=".25" />
              <stop offset="100%" stopColor="#0ca589" stopOpacity=".01" />
            </linearGradient>
          </defs>
          <CartesianGrid vertical={false} strokeDasharray="4 4" stroke="#dbe4e6" />
          <XAxis
            dataKey="time"
            tickFormatter={(v) => date(v).slice(0, 11)}
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            minTickGap={45}
            tickMargin={10}
          />
          <YAxis
            tick={{ fontSize: 11 }}
            tickLine={false}
            axisLine={false}
            domain={[Math.floor(lo - padding), Math.ceil(hi + padding)]}
          />
          <Tooltip
            labelFormatter={(v) => date(v, true)}
            formatter={(v) => [v + ' ' + unit, '采样值']}
            contentStyle={{ border: '1px solid #d5e0e0', borderRadius: 8 }}
          />
          {threshold != null && threshold <= hi + padding && threshold >= lo - padding && (
            <ReferenceLine
              y={threshold}
              stroke="#cf862f"
              strokeDasharray="4 4"
              label={{
                value: '警告 ' + threshold,
                position: 'insideTopRight',
                fontSize: 11,
                fill: '#a76112',
              }}
            />
          )}
          <Area
            type="linear"
            dataKey="value"
            stroke="#03957c"
            strokeWidth={2}
            dot={points.length === 1}
            activeDot={{ r: 4 }}
            fill="url(#tint)"
            isAnimationActive={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
function useSeries(device: string, m: Metric, period: number, version: unknown, custom?: R) {
  const [r, set] = useState<R>(),
    [error, fail] = useState('')
  useEffect(() => {
    let alive = true
    set(undefined)
    fail('')
    async function load() {
      let end = Date.now() + 60000
      if (!custom) {
        const sample = await api('series', {
          device_code: device,
          metric: m,
          start: end - 60000,
          end,
          limit: 1,
        })
        end = sample.latest[m]?.time || end
      }
      const result = await api('series', {
        device_code: device,
        metric: m,
        start: end - period * 3600000 + 1,
        end,
        ...custom,
        limit: 5000,
      })
      if (alive) set({ ...result, points: result.points.reverse() })
    }
    if (device)
      load().catch((e) => {
        if (alive) fail(e.message)
      })
    return () => {
      alive = false
    }
  }, [device, m, period, version, custom])
  return { r, error }
}
export function Overview({ data, net, go, user, open }: Shared) {
  const [period, set] = useState(24)
  const d =
    data.devices.find((x) => x.lifecycle_status === 'ACTIVE' && net[x.device_code]) ||
    data.devices.at(-1)
  const { r, error } = useSeries(d?.device_code, 'temperature', period, data)
  const total = data.devices.length,
    online = data.devices.filter((x) => net[x.device_code]?.value).length
  const tasks = data.tasks.filter((x) => x.is_active).length,
    unresolved = data.alerts.filter((x) => x.status !== 'RESOLVED')
  const stats = [
    [
      '设备总数',
      total,
      '在役 ' +
        data.devices.filter((x) => x.lifecycle_status === 'ACTIVE').length +
        '   /   维护中 ' +
        data.devices.filter((x) => x.lifecycle_status === 'MAINTENANCE').length +
        '   /   退役 ' +
        data.devices.filter((x) => x.lifecycle_status === 'RETIRED').length,
      Boxes,
      'blue',
      'devices',
    ],
    [
      '最新在线率',
      !total || net.error ? '—' : +((online / total) * 100).toFixed(1) + '%',
      net.error ? '读取失败' : online + ' / ' + total + ' 台上报在线',
      RadioTower,
      'green',
      'series',
    ],
    ['启用任务', tasks, '已配置 ' + data.tasks.length + ' 项监测任务', ScanLine, 'purple', 'tasks'],
    [
      '未闭环告警',
      unresolved.length,
      '其中严重 ' + unresolved.filter((x) => x.severity === 'CRITICAL').length + ' 条',
      TriangleAlert,
      'orange',
      'alerts',
    ],
  ] as const
  const peak = Math.max(1, ...data.summary.map((z) => z.alerts))
  return (
    <>
      <div className="stats">
        {stats.map(([name, v, caption, Icon, color, page]) => (
          <button key={page} className="stat" onClick={() => go(page)}>
            <span className="statTop">
              <i className={color}>
                <Icon size={20} />
              </i>
              {name}
              <em>{page === 'series' ? 'IoTDB' : 'MySQL'}</em>
            </span>
            <strong>{v}</strong>
            <small>{caption}</small>
          </button>
        ))}
      </div>
      <div className="split">
        <Panel
          title="环境温度趋势"
          sub={(d?.device_name || '暂无设备') + '   /   ' + (d?.device_code || '') + '   ·   IoTDB'}
          extra={
            <div className="switch">
              {[6, 24, 168].map((h) => (
                <button key={h} className={period === h ? 'on' : ''} onClick={() => set(h)}>
                  {h === 168 ? '7 天' : h + 'h'}
                </button>
              ))}
            </div>
          }
        >
          {!d ? (
            <Empty />
          ) : error ? (
            <Err msg={error} />
          ) : r ? (
            <>
              <div className="chartCaption">
                <b>{num(r.latest.temperature?.value)} °C</b>
                <span>均值 {num(r.avg)} °C</span>
                <span>{r.count} 个样本</span>
              </div>
              <Trend
                points={r.points}
                unit="°C"
                task={data.tasks.find((t) => t.device_id === d.id && t.metric === 'temperature')}
              />
            </>
          ) : (
            <Busy />
          )}
          <footer>
            <span>截至 {date(r?.latest.temperature?.time, true)}</span>
            <button className="link" onClick={() => go('series', d?.device_code)}>
              查看时序 <ArrowUpRight />
            </button>
          </footer>
        </Panel>
        <Panel title="区域风险分布" sub="按未闭环数量排序" extra={<em>MySQL</em>}>
          <div className="risk">
            <div className="legend">
              <span>未闭环</span>
              <span>已解决</span>
              <small>未闭环 / 历史总数</small>
            </div>
            {data.summary.map((z) => (
              <div className="bar" key={z.zone_id}>
                <span>{z.zone}</span>
                <div>
                  <i style={{ width: (z.pending / peak) * 100 + '%' }} />
                  <b style={{ width: ((z.alerts - z.pending) / peak) * 100 + '%' }} />
                </div>
                <span>
                  <b>{z.pending}</b> / {z.alerts}
                </span>
              </div>
            ))}
          </div>
          <footer>
            <span>{data.summary.length} 个区域</span>
            <button className="link" onClick={() => go('reports')}>
              查看统计 <ArrowUpRight />
            </button>
          </footer>
        </Panel>
      </div>
      <Panel
        title="近期未闭环告警"
        extra={
          <button className="link" onClick={() => go('alerts')}>
            全部告警 <ArrowUpRight />
          </button>
        }
      >
        <Table
          compact
          cols={['告警编号', '来源设备', '区域', '触发读数', '级别', '状态', '采样时间', '操作']}
          rows={unresolved.slice(0, 5).map((a) => [
            a.alert_code,
            a.device_name,
            a.zone,
            labels[a.metric as Metric] + ' ' + a.reading_value + ' ' + units[a.metric as Metric],
            <Tag value={a.severity} />,
            <Tag value={a.status} />,
            date(a.reading_time),
            <button className="link" onClick={() => open('alert', a)}>
              详情
            </button>,
          ])}
        />
      </Panel>
    </>
  )
}
export function Series({ data, focus, user, open }: Shared & { focus?: string }) {
  const [device, set] = useState(focus || data.devices.at(-1)?.device_code),
    [m, metric] = useState<Metric>('temperature'),
    [period, choose] = useState(168),
    [custom, apply] = useState<R>()
  const { r, error } = useSeries(device, m, period, data, custom)
  const d = data.devices.find((x) => x.device_code === device),
    t = data.tasks.find((x) => x.device_id === d?.id && x.metric === m)
  const u = units[m],
    latest = r?.latest[m]
  if (!d) return <Empty>请先接入设备</Empty>
  return (
    <>
      <section className="filters">
        <select
          aria-label="时序设备"
          value={device}
          onChange={(e) => {
            set(e.target.value)
            apply(undefined)
          }}
        >
          {data.devices.map((x) => (
            <option key={x.id} value={x.device_code}>
              {x.device_code}　{x.device_name}
            </option>
          ))}
        </select>
        <select aria-label="指标" value={m} onChange={(e) => metric(e.target.value as Metric)}>
          {metrics.map((k) => (
            <option key={k} value={k}>
              {labels[k]}
            </option>
          ))}
        </select>
        <div className="switch">
          {[6, 24, 168].map((h) => (
            <button
              key={h}
              className={!custom && period === h ? 'on' : ''}
              onClick={() => {
                apply(undefined)
                choose(h)
              }}
            >
              {h === 168 ? '7 天' : h + 'h'}
            </button>
          ))}
        </div>
        {['OPERATOR', 'ADMIN'].includes(user.role) && (
          <button className="primary right" onClick={() => open('reading', { ...d, metric: m })}>
            <Plus />
            写入读数
          </button>
        )}
        <form
          className="filterTime"
          onSubmit={(e) => {
            e.preventDefault()
            const f = new FormData(e.currentTarget)
            apply({ start: ms(String(f.get('start'))), end: ms(String(f.get('end'))) })
          }}
        >
          <input aria-label="起始时间" name="start" type="datetime-local" required />至
          <input name="end" aria-label="终止时间" type="datetime-local" required />
          <button>查询区间</button>
          <small>北京时间，快捷区间截止到最后采样</small>
        </form>
      </section>
      <Panel
        title={labels[m] + '变化趋势  /  ' + u}
        sub={'root.campus.' + device + '.' + m}
        extra={
          <div className="line">
            <em>IoTDB</em>
            <Tag value={r?.latest.online ? (r.latest.online.value ? 'ONLINE' : 'OFFLINE') : 'UNKNOWN'} />
          </div>
        }
      >
        {error ? (
          <Err msg={error} />
        ) : !r ? (
          <Busy />
        ) : (
          <>
            <div className="metrics">
              {[
                ['最新值', latest?.value],
                ['平均值 AVG', r.avg],
                ['最大值 MAX', r.max],
                ['最小值 MIN', r.min],
                ['样本 COUNT', r.count],
              ].map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{num(v)}</b>
                </div>
              ))}
            </div>
            <Trend points={r.points} task={t} unit={u} />
            <footer>
              最新采样 {date(latest?.time, true)}　{t?.is_active ? '已启用阈值监测' : '无启用的监测任务'}
              　{r.count > 5000 ? '图表与明细仅展示最新 5000 条，聚合涵盖全区间' : ''}
            </footer>
          </>
        )}
      </Panel>
      {r && (
        <Panel
          title="采样明细"
          extra={
            <button disabled={!r.count} onClick={() => exportCSV(r.points, device + '_' + m)}>
              <Download />
              导出 CSV
            </button>
          }
        >
          <Table
            cols={['采样时间（北京时间）', '毫秒时间戳', '设备编码', '指标', '数值', '单位']}
            rows={r.points
              .slice()
              .reverse()
              .map((p: R) => [date(p.time, true), p.time, device, labels[m], p.value, u])}
          />
        </Panel>
      )}
    </>
  )
}
