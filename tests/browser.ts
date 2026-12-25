import { chromium } from 'playwright'
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import assert from 'node:assert/strict'
import 'dotenv/config'
const url = 'http://127.0.0.1:' + (process.env.PORT || 3100)
const mac = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || (existsSync(mac) ? mac : undefined),
})
const page = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  timezoneId: 'Asia/Shanghai',
  locale: 'zh-CN',
})
page.setDefaultTimeout(6000)
const data: any = {
  time: new Date(),
  version: browser.version(),
  normalErrors: [],
  expected: [],
  screens: [],
  widths: {},
}
let negative = false
function problem(msg: string) {
  ;(negative ? data.expected : data.normalErrors).push(msg)
  console.log(msg)
}
page.on('pageerror', (e) => problem(e.message))
page.on('console', (m) => {
  if (m.type() === 'error') problem(m.text())
})
page.on('requestfailed', (r) => problem(r.url() + ' ' + r.failure()?.errorText))
page.on('response', (r) => {
  if (!r.ok()) problem(r.url() + ' ' + r.status())
})
const button = (name: string) => page.getByRole('button', { name, exact: true }).first()
const click = async (name: string) => button(name).click()
const fill = (name: string, value: string) => page.locator('[name="' + name + '"]').fill(value)
const visible = (s: string) => page.getByText(s, { exact: false }).first().waitFor({ state: 'visible' })
async function shot(name: string, full = false) {
  await page.waitForLoadState('networkidle')
  await page.waitForTimeout(140)
  const width = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth])
  data.widths[name] = width
  assert.equal(width[0], width[1], name + ' 页横向溢出')
  await page.screenshot({ path: 'screenshots/' + name + '.png', fullPage: full, animations: 'disabled' })
  data.screens.push(name)
  console.log('PASS', name)
}
const nav = async (n: string) => page.locator('nav button').filter({ hasText: n }).click()
const search = async (s: string) => page.getByPlaceholder('搜索名称或编号').fill(s)
const row = (s: string) => page.locator('tbody tr').filter({ hasText: s }).first()
const act = async (s: string, b: string) => row(s).getByRole('button', { name: b, exact: true }).click()
const screen = async (n: string) => {
  await page.setViewportSize({ width: 375, height: 812 })
  await shot(n, true)
  await page.setViewportSize({ width: 1440, height: 960 })
}
const close = async () => click('关闭')
const code = process.env.DEMO_CODE || 'HC_LAB07'
data.device = code
mkdirSync('screenshots', { recursive: true })
try {
  await page.goto(url)
  await visible('登录监测台')
  await shot('00-login')
  await fill('username', 'admin')
  await fill('password', 'CampusDemo!26')
  await click('登录')
  await visible('个样本')
  await shot('01-overview')
  await screen('22-mobile-overview')
  if (process.env.PREVIEW) process.exitCode = 0
  else {
    await nav('业务查询')
    for (let i = 1; i <= 5; i++) {
      await page
        .locator('.tabs button')
        .nth(i - 1)
        .click()
      await click('执行查询')
      await visible('本次 SQL')
      if (i === 2) {
        const [download] = await Promise.all([page.waitForEvent('download'), click('导出 CSV')])
        data.export = download.suggestedFilename()
        assert.equal(await download.failure(), null)
      }
      await shot(i + 12 + '-Q' + i, true)
    }
    await click('权限实测')
    await visible('DENY')
    await shot('21-permissions', true)
    await nav('时序分析')
    await visible('采样明细')
    await shot('07-series')
    await screen('22-mobile-series')
    await nav('设备管理')
    async function device(c: string) {
      await click('新增设备')
      await fill('device_code', c)
      await fill('device_name', '实验室温控仪')
      await fill('model', 'TH-2026')
      await click('保存设备')
      await visible(c)
    }
    await device(code + '_TMP')
    await act(code + '_TMP', '编辑')
    await fill('device_name', '临时复测仪')
    await click('保存设备')
    await visible('临时复测仪')
    await act(code + '_TMP', '删除')
    await click('确认删除')
    await visible('已删除无关联记录')
    negative = true
    await search('HC_001')
    await act('HC_001', '删除')
    await click('确认删除')
    await visible('已有时序历史')
    await shot('03-protected')
    await close()
    negative = false
    await search('')
    await device(code)
    await shot('02-device')
    await nav('监测任务')
    await click('新增任务')
    await page.locator('[name=device_id]').selectOption({ index: 0 })
    await fill('task_name', '实验室温度保护')
    for (const [k, v] of Object.entries({
      critical_min: 5,
      warning_min: 10,
      warning_max: 32,
      critical_max: 30,
    }))
      await fill(k, String(v))
    negative = true
    await click('保存任务')
    await visible('请至少设置一个阈值')
    await shot('05-invalid')
    negative = false
    await fill('critical_max', '40')
    await click('保存任务')
    await visible('实验室温度保护')
    await shot('04-task')
    await nav('设备管理')
    await act(code, '时序')
    await visible('采样明细')
    await click('写入读数')
    await fill('temperature', '45.75')
    await page.locator('[name=online]').selectOption('true')
    await click('提交读数')
    await visible('写入回执')
    await visible('达到严重阈值')
    const readback = await page.request.post(url + '/api/series', {
      data: {
        device_code: code,
        metric: 'temperature',
        start: Date.now() - 3_600_000,
        end: Date.now() + 60_000,
      },
    })
    assert.equal(readback.status(), 200)
    const series = await readback.json()
    assert.equal(series.count, 1)
    assert.equal(series.latest.temperature.value, 45.75)
    writeFileSync('evidence/point.json', JSON.stringify({ code, ...series }, null, 2))
    await shot('06-write')
    await click('进入告警中心')
    await search(code)
    await visible('实验室温度保护')
    await shot('08-alert')
    await act('实验室温度保护', '处理详情')
    await visible('生成告警')
    await fill('note', '已核对现场仪表，安排复检')
    await click('确认告警')
    await visible('解决结果')
    await shot('09-ack')
    await fill('note', '清理通风口后复测为 24 °C')
    await click('解决告警')
    await visible('清理通风口后')
    await shot('10-resolved')
    await click('从告警创建工单')
    await fill('title', '实验室风道复检')
    await fill('description', '检查风道并复核温控仪探头')
    await click('提交工单')
    await visible('确认派单')
    await shot('12a-pending')
    await click('确认派单')
    await visible('开始处理')
    await shot('12b-assigned')
    await click('开始处理')
    await visible('完成工单')
    await shot('12c-progress')
    await fill('note', '滤网已更换，探头误差小于 0.2 °C')
    await click('完成工单')
    await visible('滤网已更换')
    await shot('12d-completed')
    await close()
    await nav('维护工单')
    await visible('实验室风道复检')
    await screen('22-mobile-orders')
    await click('退出登录')
    await visible('登录监测台')
    await fill('username', 'viewer')
    await fill('password', 'CampusDemo!26')
    await click('登录')
    await visible('个样本')
    await nav('设备管理')
    assert.equal(await button('新增设备').count(), 0)
    await nav('时序分析')
    await visible('采样明细')
    assert.equal(await button('写入读数').count(), 0)
    assert.deepEqual(data.normalErrors, [])
    data.complete = true
  }
} catch (e) {
  await page.screenshot({ path: 'browser-failure.png' })
  console.log((await page.locator('body').innerText()).slice(-500))
  throw e
} finally {
  if (!process.env.PREVIEW) writeFileSync('evidence/browser.json', JSON.stringify(data, null, 2))
  await browser.close()
}
