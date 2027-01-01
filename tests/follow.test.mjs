import test from 'node:test'
import assert from 'node:assert/strict'
import { createFollower } from '../desktop/follow.js'
import { desktopSnapshot } from '../lib/desktop.js'
import { codexUsage, deepseekUsage } from '../assets/src/ui/usage.js'

const idle = { running: false, used: 900, capacity: 1000 }
const busy = { ...idle, running: true }
const dsh = { running: false, percent: 23, compact: 1, tokens: 135, end: 0, ok: 0, fail: 0, errors: 0 }

test('自动模式可以只跟随 DSH，断开后清空醉度，重连不补播', () => {
  const follow = createFollower()
  const first = follow('auto', null, dsh)
  assert.equal(first.source, 'deepseek')
  assert.equal(first.snapshot.used, 23)
  assert.equal(first.snapshot.capacity, 100)
  assert.equal(follow('auto', null, { ...dsh, compact: 2 }).snapshot.action, 'compaction')
  assert.equal(follow('auto', null, null).snapshot, null)
  assert.equal(follow('auto', null, { ...dsh, compact: 3 }).snapshot.action, null)
})

test('自动跟随正在工作的一端，同时工作保持原选择，关闭后切到在线端', () => {
  const follow = createFollower()
  assert.equal(follow('auto', idle, null).source, 'codex')
  assert.equal(follow('auto', idle, { ...dsh, running: true }).source, 'deepseek')
  assert.equal(follow('auto', busy, { ...dsh, running: true }).source, 'deepseek')
  assert.equal(follow('auto', busy, dsh).source, 'codex')
  assert.equal(follow('auto', null, dsh).source, 'deepseek')
})

test('锁定来源时忽略另一端，切换不补播', () => {
  const follow = createFollower()
  assert.equal(follow('codex', null, dsh).snapshot, null)
  assert.equal(follow('deepseek', busy, null).snapshot, null)
  assert.equal(follow('deepseek', busy, dsh).snapshot.used, 23)
  assert.equal(follow('deepseek', busy, { ...dsh, tokens: 900 }).snapshot.action, 'drink')
  assert.equal(follow('codex', { ...busy, action: 'cheer' }, dsh).snapshot.action, null)
  assert.equal(follow('codex', idle, { ...dsh, compact: 2 }).snapshot.used, 900)
})

test('DSH 只发送标题、计费摘要和状态，省略正文、会话 ID 和错误原文', () => {
  const runtime = {
    workMode: 'thinking', spend: { tokensToday: 135, today: 2.33 }, tools: { ok: 0, fail: 0, lastFailMessage: 'private' },
    period: 'peak', balance: { ok: true, total: 5.88, currency: 'CNY', details: 'private' },
    errors: { count: 0 }, compaction: { seq: 1, sessionId: 'private' }, turnEndSeq: 0,
  }
  const status = desktopSnapshot(runtime, '23', encodeURIComponent('项目检查'))
  assert.deepEqual(status, { ...dsh, running: true, interrupted: false, title: '项目检查',
    today: 2.33, balance: 5.88, currency: 'CNY', signedOut: false, stale: false, period: 'peak' })
  assert.equal(deepseekUsage(status).metrics[2][1], '峰时')
  assert.equal(deepseekUsage({...status, period: 'valley'}).metrics[2][1], '谷时')
  assert.equal(deepseekUsage({...status, signedOut: true}).metrics[1][1], '未登录')
  assert.equal(desktopSnapshot(runtime, '23', '%broken').title, '')
  for (const bad of [undefined, '', 'nan', '-1', '101']) assert.equal(desktopSnapshot(runtime, bad).percent, null)
})

test('Codex 额度重置后不展示过期占比，零用量与无数据区分', () => {
  const data = {fiveHour: {used_percent: 0, resets_at: 1000}, week: {used_percent: 18, resets_at: 2000}}
  assert.equal(codexUsage(data, 0).metrics[0][1], '0%')
  assert.equal(codexUsage(data, 1000000).metrics[0][1], '—')
  assert.equal(codexUsage(data, 1000000).metrics[1][1], '18%')
  assert.equal(codexUsage({}).metrics[1][1], '—')
})

test('Claude 作为第三来源：自动优先工作中的一端，锁定 Claude 时忽略其他端', () => {
  const claude = { running: false, used: 50000, capacity: 200000, title: '重构' }
  const follow = createFollower()
  assert.equal(follow('auto', null, null, claude).source, 'claude')
  assert.equal(follow('auto', busy, null, claude).source, 'codex')
  assert.equal(follow('auto', busy, null, { ...claude, running: true }).source, 'codex', '同时工作时保持原选择')
  assert.equal(follow('auto', idle, null, { ...claude, running: true }).source, 'claude')
  assert.equal(follow('auto', idle, dsh, { ...claude, action: 'drink' }).source, 'claude', '都空闲时跟随有新动作的一端')
  const locked = createFollower()
  assert.equal(locked('claude', busy, dsh, null).snapshot, null)
  const first = locked('claude', busy, dsh, { ...claude, action: 'cheer' })
  assert.equal(first.snapshot.used, 50000)
  assert.equal(first.snapshot.action, null, '切换不补播')
  assert.equal(locked('claude', busy, dsh, { ...claude, action: 'cheer' }).snapshot.action, 'cheer')
  // 旧调用方只传两端时行为不变
  assert.equal(createFollower()('auto', idle, null).source, 'codex')
})

test('Claude 额度不依赖会话在线，凭据问题显示提示而非过期数字', async () => {
  const { claudeUsage } = await import('../assets/src/ui/usage.js')
  const limits = { fiveHour: { used_percent: 42.46, resets_at: 2000 }, week: { used_percent: 9 } }
  const offline = claudeUsage(null, limits, 0)
  assert.equal(offline.online, true)
  assert.equal(offline.title, '聊天')
  assert.equal(offline.metrics[0][1], '42.5%')
  assert.equal(claudeUsage(null, limits, 3000000).metrics[0][1], '已重置')
  assert.deepEqual(claudeUsage({ title: 'x' }, { note: '需登录 Claude Code' }).metrics, [['额度', '请在终端运行 claude 登录']])
  assert.equal(claudeUsage(null, { note: '凭据过期' }).online, true, '凭据问题也要显示出来，才能点刷新登录')
  assert.equal(claudeUsage(null, { ...limits, note: '查询失败' }, 0).metrics.length, 3)
  assert.equal(claudeUsage(null, null).online, false)
})

test('Claude 聊天没有本地记录：额度上涨就喝一口，安静 3 分钟后干杯，醉度按 5 小时额度', async () => {
  const { chatSnapshot, CHAT_QUIET_MS } = await import('../desktop/follow.js')
  const now = 1_800_000_000_000
  const base = { fiveHour: { used_percent: 41.6, resets_at: now / 1000 + 3600 }, week: { used_percent: 9 }, activity: 2, activeAt: null }
  const follow = createFollower()
  const first = follow('auto', null, null, null, base, now)
  assert.equal(first.source, 'claude')
  assert.equal(first.snapshot.used, 42)
  assert.equal(first.snapshot.capacity, 100)
  assert.equal(first.snapshot.running, false)
  assert.equal(first.snapshot.action, null, '启动时不补播')
  const sip = { ...base, activity: 3, activeAt: now / 1000 }
  const drinking = follow('auto', null, null, null, sip, now + 1000)
  assert.equal(drinking.snapshot.action, 'drink')
  assert.equal(drinking.snapshot.running, true)
  assert.equal(follow('auto', null, null, null, sip, now + 2000).snapshot.action, null)
  const done = follow('auto', null, null, null, sip, now + CHAT_QUIET_MS + 1000)
  assert.equal(done.snapshot.action, 'cheer')
  assert.equal(done.snapshot.running, false)
  // 有 Claude Code 会话时以会话为准，但额度基线继续更新，之后不补播
  const session = { running: false, used: 1000, capacity: 200000 }
  assert.equal(follow('claude', null, null, session, { ...sip, activity: 4 }, now).snapshot.used, 1000)
  assert.equal(follow('claude', null, null, null, { ...sip, activity: 4 }, now).snapshot.action, null)
  assert.equal(chatSnapshot({ fiveHour: { used_percent: 50, resets_at: 1 } }, null, now).used, null, '额度过了重置时间不算醉度')
  assert.equal(chatSnapshot({ note: '需登录 Claude Code' }, null, now), null)
})

test('开启「醉度按 5 小时额度」：Code 会话改按 5 小时额度算醉度，动作和工作状态不变', () => {
  const now = 1_800_000_000_000
  const session = { running: true, used: 110_000, capacity: 400_000, action: 'drink', title: 'x' }
  const limits = { fiveHour: { used_percent: 4.4, resets_at: now / 1000 + 3600 }, week: { used_percent: 10 } }
  const on = { quotaDrunk: true }
  const s = createFollower()('claude', null, null, session, limits, now, on).snapshot
  assert.deepEqual([s.used, s.capacity, s.running, s.title], [4, 100, true, 'x'])
  assert.equal(createFollower()('claude', null, null, session, limits, now).snapshot.used, 110_000, '默认仍按上下文')
  const reset = { fiveHour: { used_percent: 80, resets_at: now / 1000 - 1 } }
  assert.equal(createFollower()('claude', null, null, session, reset, now, on).snapshot.used, 0, '窗口已重置算 0%')
  assert.equal(createFollower()('claude', null, null, session, { note: '凭据过期' }, now, on).snapshot.used, 110_000, '没有额度数据时退回上下文')
})

test('上下文窗口选项：自动在最前，固定值转成 token 数，未知值按自动；额度醉度带来源标记', async () => {
  const { contextChoices, contextOrder, contextTokens, quotaDrunk } = await import('../desktop/follow.js')
  assert.deepEqual(contextOrder, ['auto', '200000', '400000', '1000000'])
  assert.deepEqual(contextOrder.map(k => contextChoices[k]), ['自动', '200K', '400K', '1M'])
  assert.equal(contextTokens('auto'), null)
  assert.equal(contextTokens('400000'), 400000)
  assert.equal(contextTokens('1000000'), 1000000)
  assert.equal(contextTokens('123'), null)
  assert.equal(contextTokens(null), null)
  const now = 1_800_000_000_000
  const marked = quotaDrunk({ used: 9, capacity: 200000 }, { fiveHour: { used_percent: 46, resets_at: now / 1000 + 60 } }, now)
  assert.deepEqual([marked.used, marked.capacity, marked.quota], [46, 100, true])
  assert.equal(quotaDrunk({ used: 9, capacity: 200000 }, { note: '凭据过期' }, now).quota, undefined, '退回上下文时不标注')
})

test('「刷新登录」只在凭据过期时出现：点击后禁用，失败显示原因，成功显示已刷新；缺凭据只给提示', async () => {
  const { claudeUsage } = await import('../assets/src/ui/usage.js')
  const now = 1_800_000_000_000
  const expired = { note: '凭据过期' }
  assert.deepEqual(claudeUsage(null, expired, now).action, { id: 'relogin', label: '刷新登录' })
  assert.deepEqual(claudeUsage(null, expired, now, { busy: true }).action, { id: 'relogin', label: '刷新中…', disabled: true })
  const failed = claudeUsage(null, expired, now, { busy: false, text: '未找到 Claude Code 命令行', until: now + 1 })
  assert.deepEqual(failed.metrics, [['额度', '未找到 Claude Code 命令行']])
  assert.equal(failed.action.label, '刷新登录', '可以再试')
  assert.deepEqual(claudeUsage(null, expired, now, { text: '旧错误', until: now - 1 }).metrics, [['额度', '凭据过期']], '过期的提示不再显示')
  const missing = claudeUsage(null, { note: '需登录 Claude Code' }, now)
  assert.equal(missing.action, null)
  assert.deepEqual(missing.metrics, [['额度', '请在终端运行 claude 登录']])
  const done = claudeUsage(null, { fiveHour: { used_percent: 3 }, week: { used_percent: 9 } }, now, { text: '已刷新', until: now + 1 })
  assert.equal(done.action, null)
  assert.deepEqual(done.metrics.at(-1), ['', '已刷新'])
})

test('用量区只在面板里渲染刷新按钮，并把点击交给桌面版', async () => {
  const { createUsage } = await import('../assets/src/ui/usage.js')
  const made = []
  const node = tag => {
    const n = { tag, children: [], listeners: {}, set textContent(v) { if (v === '') this.children = []; else this.text = v }, get textContent() { return this.text || '' },
      appendChild(c) { this.children.push(c); made.push(c); return c }, addEventListener(t, f) { this.listeners[t] = f } }
    return n
  }
  globalThis.document = { createElement: node }
  const clicks = []
  const rows = [{ label: 'Claude', online: true, title: 't', metrics: [['额度', '凭据过期']], action: { id: 'relogin', label: '刷新登录' } }]
  createUsage(node('div'), 'panel', id => clicks.push(id))(rows)
  const button = made.find(n => n.tag === 'button')
  assert.equal(button.text, '刷新登录')
  button.listeners.click()
  assert.deepEqual(clicks, ['relogin'])
  made.length = 0
  createUsage(node('div'), 'bubble', id => clicks.push(id))(rows, {})
  assert.equal(made.some(n => n.tag === 'button'), false, '气泡里不放按钮')
  delete globalThis.document
})

test('Code 会话和网页同时在线时：谁在生成跟谁，都空闲或都在生成时跟最近有动静的', async () => {
  const { pickClaude } = await import('../desktop/follow.js')
  const session = { title: 'Code', running: false, activeAt: 1000 }
  const page = { title: '网页', running: false, activeAt: 2000 }
  assert.equal(pickClaude(session, null), session)
  assert.equal(pickClaude(null, page), page)
  assert.equal(pickClaude(null, null), null)
  assert.equal(pickClaude(session, page), page, '网页更近')
  assert.equal(pickClaude({ ...session, activeAt: 3000 }, page).title, 'Code', 'Code 更近')
  assert.equal(pickClaude(session, { ...page, running: true, activeAt: 1 }).title, '网页', '网页在生成')
  assert.equal(pickClaude({ ...session, running: true }, page).title, 'Code', 'Code 在生成')
  assert.equal(pickClaude({ ...session, running: true, activeAt: 5000 }, { ...page, running: true }).title, 'Code', '都在生成看谁更近')
  assert.equal(pickClaude({ running: false }, { running: false }).running, false, '缺时间戳时退回会话')
})

test('额度刷新倒计时：5 小时窗口显示在百分比后，每周只作悬停提示；过期或缺时间不显示', async () => {
  const { claudeUsage, countdown } = await import('../assets/src/ui/usage.js')
  const now = 1_800_000_000_000, at = sec => now / 1000 + sec
  assert.equal(countdown(at(110 * 60), now), '1小时50分后刷新')
  assert.equal(countdown(at(50 * 60), now), '50分后刷新')
  assert.equal(countdown(at(2 * 3600), now), '2小时后刷新')
  assert.equal(countdown(at(49 * 60 + 1), now), '50分后刷新', '向上取整，不会提前显示少一分钟')
  assert.equal(countdown(at(30), now), '即将刷新')
  assert.equal(countdown(at(3 * 86400 + 5 * 3600), now), '3天5小时后刷新')
  assert.equal(countdown(at(2 * 86400), now), '2天后刷新')
  assert.equal(countdown(at(-5), now), null)
  assert.equal(countdown(null, now), null)
  const row = claudeUsage(null, { fiveHour: { used_percent: 5, resets_at: at(110 * 60) }, week: { used_percent: 4, resets_at: at(3 * 86400) } }, now)
  assert.deepEqual(row.metrics[0], ['5 小时已用', '5%', '1小时50分后刷新', '1小时50分后刷新'])
  assert.deepEqual(row.metrics[1], ['每周已用', '4%', '3天后刷新'])
  const stale = claudeUsage(null, { fiveHour: { used_percent: 5, resets_at: at(-1) }, week: { used_percent: 4 } }, now)
  assert.deepEqual(stale.metrics[0], ['5 小时已用', '已重置', null, null])
})
