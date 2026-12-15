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
  assert.deepEqual(claudeUsage({ title: 'x' }, { note: '需登录 Claude Code' }).metrics, [['额度', '需登录 Claude Code']])
  assert.equal(claudeUsage(null, { note: '凭据过期' }).online, false)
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
