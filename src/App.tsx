import { useEffect, useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  LayoutDashboard,
  Boxes,
  Activity,
  SlidersHorizontal,
  BellRing,
  Wrench,
  Database,
  Settings2,
  Menu,
  LogOut,
  RefreshCw,
  ArrowRight,
  LockKeyhole,
  ChevronRight,
} from 'lucide-react'
import { api, type Data, type R, Err, Busy, date, names } from './shared'
import { Series, Overview } from './Charts'
import { Listing, Reports, Admin } from './Lists'
import { Forms } from './Forms'
import './app.css'
const nav = [
  ['overview', '运行总览', LayoutDashboard, '园区设备与环境监测'],
  ['devices', '设备管理', Boxes, '设备档案与生命周期'],
  ['tasks', '监测任务', SlidersHorizontal, '指标、采样间隔与告警阈值'],
  ['series', '时序分析', Activity, '设备采样与区间聚合'],
  ['alerts', '告警中心', BellRing, '异常读数追溯与处理'],
  ['orders', '维护工单', Wrench, '派单、处理与结果归档'],
  ['reports', '业务查询', Database, '五类预定义 SQL 报表'],
  ['admin', '区域与账号', Settings2, '区域档案与访问控制'],
] as const
function Brand() {
  return (
    <div className="brand">
      <img src="/mark.svg" alt="" />
      衡测<span>Campus Sentinel</span>
    </div>
  )
}
function Login({ done }: { done: () => Promise<void> }) {
  const [msg, fail] = useState(''),
    [busy, set] = useState(false)
  return (
    <div className="login">
      <div className="cover">
        <Brand />
        <div className="welcome">
          <span>园区运维平台</span>
          <h1>
            设备运行与环境
            <br />
            智能监测系统
          </h1>
          <p>从传感器采样，到告警复核与维护记录。</p>
        </div>
        <svg viewBox="0 0 760 340" preserveAspectRatio="none" aria-hidden="true">
          {Array.from({ length: 26 }, (_, j) => (
            <path
              key={j}
              d={Array.from({ length: 153 }, (_, i) => {
                const x = i * 5,
                  y =
                    185 +
                    Math.sin(x / 110 + j * 0.09) * 64 +
                    Math.sin(x / 51 - j * 0.035) * 30 +
                    Math.cos(x / 27) * 5 +
                    j * 3.1
                return (i ? 'L' : 'M') + x + ' ' + y
              }).join(' ')}
              fill="none"
              stroke="#73efd0"
              strokeOpacity={0.65 - j * 0.017}
            />
          ))}
        </svg>
        <div className="coverfoot">MySQL　　 Apache IoTDB</div>
      </div>
      <div className="auth">
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            set(true)
            try {
              await api('login', Object.fromEntries(new FormData(e.currentTarget)))
              await done()
            } catch (e: any) {
              fail(e.message)
            } finally {
              set(false)
            }
          }}
        >
          <img src="/mark.svg" width={44} alt="衡测" />
          <h2>登录监测台</h2>
          <p>使用园区账号访问工作台</p>
          <label>
            账号
            <input name="username" autoComplete="username" placeholder="输入登录账号" required />
          </label>
          <label>
            密码
            <input
              type="password"
              name="password"
              autoComplete="current-password"
              placeholder="输入密码"
              required
            />
          </label>
          <Err msg={msg} />
          <button className="primary" disabled={busy}>
            {busy ? '正在登录' : '登录'}
            <ArrowRight />
          </button>
          <small>
            <LockKeyhole size={13} /> 访问权限由管理员分配
          </small>
        </form>
      </div>
    </div>
  )
}
function App() {
  const [user, login] = useState<R | null>(),
    [data, set] = useState<Data>(),
    [net, online] = useState<R>({}),
    [error, fail] = useState(''),
    [page, show] = useState('overview'),
    [focus, select] = useState<string>(),
    [modal, toggle] = useState<{ name: string; row: R }>(),
    [mobile, menu] = useState(false),
    [toast, msg] = useState(''),
    [time, stamp] = useState(0),
    [busy, wait] = useState(false)
  const timer = useRef<any>(null)
  function notify(s: string) {
    clearTimeout(timer.current)
    msg(s)
    timer.current = setTimeout(() => msg(''), 3500)
  }
  async function refresh() {
    fail('')
    wait(true)
    try {
      const [d, o] = await Promise.all([api('data'), api('online').catch((e) => ({ error: e.message }))])
      set(d)
      online(o)
      stamp(Date.now())
    } catch (e: any) {
      fail(e.message)
    } finally {
      wait(false)
    }
  }
  async function session() {
    try {
      const u = await api('session')
      login(u)
      if (u) {
        show(u.role === 'MAINTAINER' ? 'orders' : 'overview')
        await refresh()
      }
    } catch (e: any) {
      fail(e.message)
    }
  }
  function reset() {
    login(null)
    set(undefined)
    toggle(undefined)
    msg('')
    menu(false)
    select(undefined)
  }
  useEffect(() => {
    session()
    window.addEventListener('expired', reset)
    return () => window.removeEventListener('expired', reset)
  }, [])
  if (user === undefined)
    return error ? (
      <>
        <Err msg={error} />
        <button onClick={session}>重试</button>
      </>
    ) : (
      <Busy />
    )
  if (!user) return <Login done={session} />
  const pages = nav.filter(
    ([k]) =>
      (k !== 'admin' || user.role === 'ADMIN') &&
      (user.role !== 'MAINTAINER' || ['orders', 'alerts', 'devices', 'series'].includes(k)),
  )
  const selected = pages.find((p) => p[0] === page) || pages[0]
  function go(p: string, device?: string) {
    select(device)
    show(p)
    menu(false)
    toggle(undefined)
    window.scrollTo(0, 0)
  }
  function open(name: string, row: R = {}) {
    toggle({ name, row })
  }
  const shared = { data: data!, user, net, notify, open, go }
  return (
    <div className="shell">
      {mobile && <div className="veil" onClick={() => menu(false)} />}
      <nav className={mobile ? 'visible' : ''}>
        <Brand />
        <div className="navLabel">工作空间</div>
        {pages.map(([k, label, Icon]) => (
          <button key={k} className={page === k ? 'active' : ''} onClick={() => go(k)}>
            <Icon />
            {label}
            {k === 'alerts' && !!data?.alerts.some((x) => x.status === 'OPEN') && (
              <span>{data.alerts.filter((x) => x.status === 'OPEN').length}</span>
            )}
          </button>
        ))}
        <div className="account">
          <div className="avatar">{user.display_name.slice(0, 1)}</div>
          <div>
            {user.display_name}
            <small>{names[user.role]}</small>
          </div>
          <button
            className="icon"
            aria-label="退出登录"
            onClick={async () => {
              await api('logout', {})
              reset()
            }}
          >
            <LogOut />
          </button>
        </div>
      </nav>
      <main>
        <div className="top">
          <button className="icon mobile" aria-label="打开菜单" onClick={() => menu(true)}>
            <Menu />
          </button>
          <span>衡测园区</span>
          <ChevronRight size={14} />
          <b>{selected[1]}</b>
          <span className="right">北京时间　{date(time, true)}</span>
          <button aria-label="刷新数据" className="icon" onClick={refresh} disabled={busy}>
            <RefreshCw className={busy ? 'spin' : ''} />
          </button>
        </div>
        <article>
          <div className="intro">
            <div>
              <h1>{selected[1]}</h1>
              <p>{selected[3]}</p>
            </div>
            <div className="line">
              <em className={error ? 'down' : 'live'}>MySQL</em>
              <em className={net.error ? 'down' : 'live'}>IoTDB</em>
            </div>
          </div>
          <Err msg={error || net.error} />
          {!data ? (
            !error && <Busy />
          ) : (
            <>
              {page === 'overview' ? (
                <Overview {...shared} />
              ) : page === 'series' ? (
                <Series {...shared} focus={focus} />
              ) : page === 'reports' ? (
                <Reports {...shared} />
              ) : page === 'admin' ? (
                <Admin {...shared} />
              ) : (
                <Listing {...shared} page={page} key={page} />
              )}
              {modal && (
                <Forms
                  key={modal.name + modal.row.id + modal.row.status}
                  {...shared}
                  refresh={refresh}
                  kind={modal.name}
                  row={modal.row}
                  close={() => toggle(undefined)}
                />
              )}
            </>
          )}
        </article>
      </main>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
