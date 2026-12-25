import { useEffect, useState } from 'react'
import { Check, ChevronRight } from 'lucide-react'
import { labels, metrics, units, type Metric } from '../contracts/rules'
import {
  api,
  date,
  local,
  ms,
  Tag,
  Drawer,
  Err,
  options,
  names,
  Busy,
  type R,
  type Shared,
} from './shared'
type Props = Shared & { kind: string; row: R; close: () => void; refresh: () => Promise<void> }
const titles: R = {
  cancel: '取消工单',
  device: '设备',
  task: '任务',
  zone: '区域',
  user: '用户',
  reading: '写入读数',
  alert: '告警处理',
  order: '创建工单',
  work: '工单详情',
  delete: '删除确认',
  receipt: '写入回执',
}
export function Forms({ data, user, kind, row: r, open, go, close, refresh, notify }: Props) {
  const [error, fail] = useState(''),
    [busy, wait] = useState(false),
    [events, history] = useState<R[]>()
  const [link, setLink] = useState(
    Number(r.device_id || data.devices.find((d) => d.lifecycle_status === 'ACTIVE')?.id),
  )
  const [status, state] = useState(r.status)
  const edit = ['ADMIN', 'OPERATOR'].includes(user.role),
    admin = user.role === 'ADMIN',
    operator = admin || user.role === 'MAINTAINER'
  const title =
    (['device', 'task', 'zone', 'user'].includes(kind) ? (r.id ? '编辑' : '新增') : '') + titles[kind]
  const field = (
    k: string,
    label: string,
    def: any = '',
    required = true,
    type = 'text',
    extra: R = {},
  ) => (
    <label>
      {label}
      <input type={type} name={k} defaultValue={r[k] ?? def} required={required} {...extra} />
    </label>
  )
  const pick = (k: string, label: string, values: string[], def?: string) => (
    <label>
      {label}
      <select name={k} defaultValue={r[k] ?? def}>
        {options(values)}
      </select>
    </label>
  )
  const note = (k: string, label: string) => (
    <label>
      {label}
      <textarea name={k} required maxLength={500} placeholder="请填写说明，便于后续追溯" />
    </label>
  )
  const devices = (
    <label>
      选择设备
      <select
        name="device_id"
        value={link}
        required
        disabled={!!(kind === 'task' && r.id) || !!r.source_alert_id}
        onChange={(e) => setLink(Number(e.target.value))}
      >
        {data.devices
          .filter((d) => d.lifecycle_status !== 'RETIRED')
          .map((d) => (
            <option key={d.id} value={d.id}>
              {d.device_code}　{d.device_name}
            </option>
          ))}
      </select>
    </label>
  )
  const enabled = (
    <label className="check">
      <input name="is_active" type="checkbox" defaultChecked={r.is_active !== 0} />
      启用{kind === 'user' ? '账号' : '任务'}
    </label>
  )
  const submit = (label: string, action = '') => (
    <button type="submit" className="primary" value={action} disabled={busy}>
      {busy ? '正在提交…' : label}
      <ChevronRight />
    </button>
  )
  useEffect(() => {
    if (kind === 'alert')
      api('events/' + r.id)
        .then(history)
        .catch((e) => fail(e.message))
  }, [kind, r.id])
  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    wait(true)
    fail('')
    const action = (e.nativeEvent as SubmitEvent).submitter?.getAttribute('value')
    const p: R = Object.fromEntries(new FormData(e.currentTarget))
    for (const k of [
      'id',
      'zone_id',
      'sample_interval_seconds',
      'warning_min',
      'warning_max',
      'critical_min',
      'critical_max',
      'assignee_id',
      'source_alert_id',
      ...metrics,
    ]) {
      if (p[k] != null) p[k] = p[k] === '' ? null : Number(p[k])
    }
    try {
      let endpoint = kind,
        body: R = { ...p, id: r.id },
        msg = '已保存' + titles[kind]
      if (kind === 'device' || kind === 'zone') {
        for (const k of ['model', 'serial_no', 'installed_at', 'location'])
          if (p[k] === '') body[k] = null
      }
      if (kind === 'user' || kind === 'task') body.is_active = !!p.is_active
      if (kind === 'user' && !p.password) delete body.password
      if (kind === 'task') {
        body.device_id = link
        body.metric = p.metric || r.metric
      }
      if (kind === 'delete') {
        endpoint = 'remove'
        body = { id: r.id, kind: r.kind }
        msg = '已删除无关联记录'
      }
      if (kind === 'reading') {
        endpoint = 'ingest'
        body = { device_code: r.device_code, timestamp: ms(p.timestamp) }
        if (p.online !== '') body.online = p.online === 'true'
        metrics.forEach((k) => {
          if (p[k] != null) body[k] = p[k]
        })
      }
      if (kind === 'alert') {
        body.action = action
        msg = action === 'ack' ? '告警已确认' : '告警已解决'
      }
      if (kind === 'work' || kind === 'cancel') {
        endpoint = 'move'
        body.action = action
        msg = '工单状态已更新'
      }
      if (kind === 'order') {
        body = {
          ...p,
          device_id: link,
          source_alert_id: r.source_alert_id || p.source_alert_id || null,
          due_at: p.due_at ? ms(p.due_at) : null,
        }
        msg = '维护工单已创建'
      }
      const res = await api(endpoint, body)
      await refresh()
      if (kind === 'alert') {
        history(res.events)
        state(res.alert.status)
        e.target instanceof HTMLFormElement && e.target.reset()
        notify(msg)
      } else if (kind === 'reading') open('receipt', { ...res, body })
      else if (kind === 'work' || kind === 'order' || kind === 'cancel') {
        open('work', {
          ...res,
          device_code: data.devices.find((x) => x.id === res.device_id)?.device_code,
          display_name: data.users.find((x) => x.id === res.assignee_id)?.display_name,
        })
        notify(msg)
      } else {
        close()
        notify(msg)
      }
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  return (
    <Drawer title={title} close={close}>
      <form className="editor" onSubmit={send}>
        {kind === 'device' && (
          <>
            {field('device_code', '设备编码', '', true, 'text', {
              readOnly: !!r.id,
              placeholder: '例如 HC_NEW01',
              maxLength: 64,
            })}
            {field('device_name', '设备名称')}
            <div className="pair">
              <label>
                所属区域
                <select name="zone_id" defaultValue={r.zone_id}>
                  {data.zones.map((z) => (
                    <option value={z.id} key={z.id}>
                      {z.name}
                    </option>
                  ))}
                </select>
              </label>
              {field('device_type', '设备类型', '环境')}
            </div>
            <div className="pair">
              {field('model', '型号', '', false)}
              {field('serial_no', '序列号', '', false)}
            </div>
            {field('installed_at', '安装日期', '', false, 'date')}
            {pick('lifecycle_status', '生命周期', ['ACTIVE', 'MAINTENANCE', 'RETIRED'])}
            <small>
              退役会停用该设备的监测任务，并将设备档案设为只读。在线状态由 IoTDB 最近一次上报决定。
            </small>
          </>
        )}
        {kind === 'task' && (
          <>
            {devices}
            {field('task_name', '任务名称')}
            <div className="pair">
              <label>
                监测指标
                <select name="metric" defaultValue={r.metric} disabled={!!r.id}>
                  {metrics.map((k) => (
                    <option key={k} value={k}>
                      {labels[k]} ({units[k]})
                    </option>
                  ))}
                </select>
              </label>
              {field('sample_interval_seconds', '采样间隔（秒）', 300, true, 'number', { min: 1 })}
            </div>
            <h3>分级阈值</h3>
            <div className="pair">
              {[
                ['critical_min', '严重下限'],
                ['warning_min', '警告下限'],
                ['warning_max', '警告上限'],
                ['critical_max', '严重上限'],
              ].map(([k, l]) => (
                <div key={k}>
                  {field(k, l, '', false, 'number', { step: '.001', placeholder: '可选' })}
                </div>
              ))}
            </div>
            <small>从左到右、由上至下递增，至少填写一项。等于边界即触发，严重等级优先。</small>
            {enabled}
          </>
        )}
        {kind === 'zone' && (
          <>
            {field('code', '区域编码', '', true, 'text', { readOnly: !!r.id })}
            {field('name', '区域名称')}
            {field('location', '位置', '', false)}
          </>
        )}
        {kind === 'user' && (
          <>
            {field('username', '登录账号', '', true, 'text', { readOnly: !!r.id })}
            {field('display_name', '显示名称')}
            {pick('role', '角色', ['VIEWER', 'OPERATOR', 'MAINTAINER', 'ADMIN'])}
            {field('password', r.id ? '新密码（留空不变）' : '密码（至少十位）', '', !r.id, 'password', {
              minLength: 10,
            })}
            {enabled}
          </>
        )}
        {kind === 'reading' && (
          <>
            <div className="callout">
              <b>{r.device_name}</b>
              <small>root.campus.{r.device_code}</small>
            </div>
            {field('timestamp', '采样时间（北京时间）', local(Date.now()), true, 'datetime-local', {
              step: 1,
            })}
            <div className="pair">
              {metrics.map((k) => (
                <div key={k}>
                  {field(k, labels[k] + ' (' + units[k] + ')', '', false, 'number', {
                    step: '.001',
                    placeholder: k === r.metric ? '当前指标' : '可选',
                  })}
                </div>
              ))}
              <label>
                在线状态
                <select name="online">
                  <option value="">不上报</option>
                  <option value="true">在线</option>
                  <option value="false">离线</option>
                </select>
              </label>
            </div>
            <small>
              至少填写一个数值指标。写入后系统会按启用任务检查越限。相同时间的不同值会被拒绝。
            </small>
          </>
        )}
        {kind === 'receipt' && (
          <>
            <div className="callout">
              <Check size={18} /> IoTDB 已写入<b>{r.device}</b>
              <small>{date(r.timestamp, true)}　北京时间</small>
            </div>
            {metrics
              .filter((k) => r.body[k] != null)
              .map((k) => (
                <h3 key={k}>
                  {labels[k]}　{r.body[k]} {units[k]}
                </h3>
              ))}
            <h3>关联告警　{r.alerts.length} 条</h3>
            {r.alerts.map((a: R) => (
              <div className="callout" key={a.id}>
                <Tag value={a.severity} /> {a.alert_code}
                <p>{a.message}</p>
                {a.repeated && <small>已存在，未重复创建</small>}
              </div>
            ))}
            <button
              type="button"
              className="primary"
              onClick={() => {
                close()
                go('alerts')
              }}
            >
              进入告警中心
            </button>
          </>
        )}
        {kind === 'alert' && (
          <>
            <div className="callout">
              <div className="line">
                <Tag value={r.severity} />
                <Tag value={status} />
              </div>
              <b>
                {r.alert_code}　{r.device_name}
              </b>
              {r.task_name}　{r.reading_value} {units[r.metric as Metric]}
              <small>采样于 {date(r.reading_time, true)}</small>
            </div>
            <h3>处理时间线</h3>
            {!events ? (
              <Busy />
            ) : (
              <div className="timeline">
                {events.map((x) => (
                  <div key={x.id}>
                    <b>
                      {x.to_status === 'OPEN' ? '生成告警' : names[x.to_status]}　
                      {x.display_name || '监测系统'}
                    </b>
                    <small>{date(x.occurred_at, true)}</small>
                    <p>{x.note}</p>
                  </div>
                ))}
              </div>
            )}
            {edit && status !== 'RESOLVED' && (
              <>
                {note('note', status === 'OPEN' ? '确认说明' : '解决结果')}
                {status === 'OPEN' ? submit('确认告警', 'ack') : submit('解决告警', 'resolve')}
              </>
            )}
            {edit && !r.order_code && (
              <button
                type="button"
                onClick={() =>
                  open('order', {
                    source_alert_id: r.id,
                    device_id: r.device_id,
                    alert_code: r.alert_code,
                  })
                }
              >
                从告警创建工单
              </button>
            )}
            {r.order_code && <small>关联工单 {r.order_code}</small>}
          </>
        )}
        {kind === 'order' && (
          <>
            {devices}
            {r.source_alert_id ? (
              <div className="callout">来源告警　{r.alert_code}</div>
            ) : (
              <label>
                来源告警
                <select name="source_alert_id">
                  <option value="">无，计划维护</option>
                  {data.alerts
                    .filter((x) => x.device_id === link && !x.order_code)
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.alert_code}　{a.task_name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {field('title', '工单标题')}
            {pick('priority', '优先级', ['MEDIUM', 'HIGH', 'URGENT', 'LOW'])}
            {field('due_at', '截止时间（可选）', '', false, 'datetime-local')}
            {note('description', '维护内容')}
          </>
        )}
        {kind === 'work' && (
          <>
            <div className="callout">
              <Tag value={status} />　{r.order_code}
              <b>{r.title}</b>
              <small>
                {r.device_code}　{names[r.priority]}优先级
              </small>
            </div>
            <div className="facts">
              <p>承接人　{r.display_name || '待派单'}</p>
              <p>创建于　{date(r.opened_at, true)}</p>
              <p>截止于　{date(r.due_at, true)}</p>
              <p>{r.description}</p>
            </div>
            {r.result_note && (
              <div className="callout">
                <b>{status === 'COMPLETED' ? '维护结果' : '取消原因'}</b>
                {r.result_note}
                <small>{date(r.completed_at || r.updated_at, true)}</small>
              </div>
            )}
            <small>设备生命周期和告警独立管理。完工后请按现场复测结果更新设备档案和告警。</small>
            {admin && status === 'PENDING' && (
              <>
                <label>
                  指派维护人员
                  <select name="assignee_id">
                    {data.users
                      .filter((x) => x.role === 'MAINTAINER' && x.is_active)
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.display_name}
                        </option>
                      ))}
                  </select>
                </label>
                {submit('确认派单', 'assign')}
              </>
            )}
            {operator && status === 'ASSIGNED' && submit('开始处理', 'start')}
            {operator && status === 'IN_PROGRESS' && (
              <>
                {note('note', '维护结果')}
                {submit('完成工单', 'complete')}
              </>
            )}
            {admin && ['PENDING', 'ASSIGNED', 'IN_PROGRESS'].includes(status) && (
              <button type="button" className="danger" onClick={() => open('cancel', r)}>
                取消工单
              </button>
            )}
          </>
        )}
        {kind === 'cancel' && (
          <>
            {note('note', '取消原因')}
            {submit('确认取消', 'cancel')}
          </>
        )}
        {kind === 'delete' && (
          <>
            <div className="callout">
              <b>{r.task_name || r.device_name}</b>
              只允许删除没有历史关联的记录。已有历史请使用停用或退役。
            </div>
            {submit('确认删除')}
          </>
        )}
        <Err msg={error} />
        {['device', 'task', 'user', 'zone', 'reading', 'order'].includes(kind) &&
          submit(
            kind === 'reading' ? '提交读数' : kind === 'order' ? '提交工单' : '保存' + titles[kind],
          )}
      </form>
    </Drawer>
  )
}
