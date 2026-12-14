// dsh-fam-pet —— 宿主：运行时状态、花费/醉度累计、持久化、余额轮询
//
// 前端每秒拉 /state；这里用计数器（而不是布尔）让前端能识别「事件发生了几次」，
// 轮询丢一帧也不会漏。持久化写到 $DSH_HOME/.dshfam.json（node_modules 可能只读）。

import fs from 'node:fs/promises'
import path from 'node:path'

import { bjDayKey, computePeriod } from './period.js'
import {
  SCHEMA_VERSION, SETTINGS_DEFAULTS, normalizeSettings,
  drunkPercent, drunkLevel, drunkStage,
} from '../assets/src/shared/protocol.js'

export const LOW_EXIT_RATIO = 1.2 // 退出阈值 = 阈值 * 1.2，带迟滞防抖
export const TOPUP_DELTA = 5      // 一次上涨超过 5 元 → 认为充值成功

export function createStore(opts) {
  const dshHome = opts.dshHome
  const configPath = path.join(dshHome, '.dshfam.json')

  const runtime = {
    seq: 0,
    period: computePeriod(),
    periodChangedAt: 0,
    periodSeq: 0,
    workMode: 'idle',      // 当前聚焦会话的 idle | thinking | outputting（无焦点时是全局汇总）
    workSince: Date.now(),
    outputUntil: 0,
    agentRunning: false,
    // —— 多会话：按会话记工作状态，只让聚焦会话驱动工作模式 ——
    focusSessionId: null,  // 前端当前正在看的主会话（X-Fam-Session）
    workSessions: {},      // sid → { running, mode, since }
    tools: { ok: 0, fail: 0, lastOkAt: 0, lastFailAt: 0, lastFailName: '', lastFailMessage: '' },
    errors: { count: 0, lastAt: 0, message: '' },
    compaction: { seq: 0, at: 0, sessionId: '', kind: '' },
    turnEndSeq: 0,
    turnEnd: null,
    topUpSeq: 0,
    topUpAt: 0,
    balance: null,         // { ok, stale, low, total, currency, fetchedAt, … }
    balancePolls: 0,
    lowStreak: 0,
    lastLow: false,
    lastTotal: null,
    // —— 计费（当日花费 / 本轮花费）——
    spend: {
      day: bjDayKey(),
      today: 0,
      tokensToday: 0,
      turn: null,
      turnAmount: 0,
      turnTokens: 0,
      lastTurn: null,
      focusTokens: 0,      // 聚焦会话的当日 token（别的会话/子代理不算）
      // 使用源拆分：key = provider + '\u0000' + model → { provider, model, cost, tokens }
      bySource: {},
    },
    // —— 醉度：喝的是你的 token，不是时间 ——
    drunk: { baseTokens: 0, lastPercent: 0, lastLevel: 0 },
    // —— 持久化设置 ——
    settings: { ...SETTINGS_DEFAULTS },
  }

  function bump() { runtime.seq = Date.now() }

  function setWork(mode) {
    if (runtime.workMode === mode) return
    runtime.workMode = mode
    runtime.workSince = Date.now()
    bump()
  }

  function sidKey(sid) {
    return sid === null || sid === undefined ? '' : String(sid)
  }

  function workEntry(sid) {
    const key = sidKey(sid)
    let w = runtime.workSessions[key]
    if (!w) w = runtime.workSessions[key] = { running: false, mode: 'idle', since: 0 }
    return w
  }

  /** 把各会话的 work/running 汇总成「当前应该展示」的那一份。 */
  function refreshWork() {
    const focus = runtime.focusSessionId
    let mode = 'idle'
    let running = false
    if (focus) {
      const w = runtime.workSessions[focus]
      if (w) {
        mode = w.mode
        running = w.running
      }
    } else {
      const list = Object.values(runtime.workSessions)
      running = list.some((w) => w.running)
      if (list.some((w) => w.mode === 'outputting')) mode = 'outputting'
      else if (list.some((w) => w.mode === 'thinking')) mode = 'thinking'
    }
    if (runtime.workMode !== mode) {
      runtime.workMode = mode
      runtime.workSince = Date.now()
      bump()
    }
    runtime.agentRunning = running
  }

  /** 前端每次轮询带来的「正在看的会话」。切会话时清掉焦点累计。 */
  function setFocusSession(sid) {
    const next = sid ? String(sid).slice(0, 200) : null
    if (runtime.focusSessionId === next) return false
    runtime.focusSessionId = next
    runtime.spend.focusTokens = 0
    refreshWork()
    bump()
    return true
  }

  /** 这个会话的事件是否应该影响桌宠；不知道事件来自哪个会话时按旧行为接受。 */
  function isFocused(sid) {
    const focus = runtime.focusSessionId
    if (!focus) return true
    const key = sidKey(sid)
    if (!key) return true
    return key === focus
  }

  function setWorkFor(sid, mode) {
    const w = workEntry(sid)
    if (w.mode !== mode) {
      w.mode = mode
      w.since = Date.now()
    }
    refreshWork()
  }

  function setRunningFor(sid, running) {
    workEntry(sid).running = !!running
    refreshWork()
  }

  function workModeOf(sid) {
    const w = runtime.workSessions[sidKey(sid)]
    return w ? w.mode : 'idle'
  }

  function rollDay() {
    const sp = runtime.spend
    const day = bjDayKey()
    if (sp.day === day) return false
    sp.day = day
    sp.today = 0
    sp.tokensToday = 0
    sp.bySource = {}
    sp.focusTokens = 0
    runtime.drunk.baseTokens = 0
    return true
  }

  /** 当天有效 token（扣掉手动「这杯不算」的基线）。 */
  function drunkTokens() {
    rollDay()
    return Math.max(0, runtime.spend.tokensToday - (Number(runtime.drunk.baseTokens) || 0))
  }

  /** 当前醉度快照（百分比 / 等级 / 阶段），/state 与设置页共用。 */
  function drunkSnapshot() {
    const tokens = drunkTokens()
    const k = Number(runtime.settings.drunkK) || SETTINGS_DEFAULTS.drunkK
    const percent = drunkPercent(tokens, k)
    const level = drunkLevel(percent)
    const stage = drunkStage(percent)
    runtime.drunk.lastPercent = percent
    runtime.drunk.lastLevel = level
    return { percent, level, stage: stage.id, stageLabel: stage.label, tokens, k }
  }

  // ————————————————————— 计费 / 醉度 —————————————————————
  function noteSpend(cost, tokens, turn, source, sid) {
    const sp = runtime.spend
    rollDay()
    if (typeof turn === 'number' && turn !== sp.turn) {
      if (sp.turn !== null) {
        sp.lastTurn = {
          turn: sp.turn,
          amount: Number(sp.turnAmount.toFixed(6)),
          tokens: sp.turnTokens,
        }
      }
      sp.turn = turn
      sp.turnAmount = 0
      sp.turnTokens = 0
    }
    sp.today += cost
    sp.tokensToday += tokens
    if (isFocused(sid)) sp.focusTokens += tokens
    sp.turnAmount += cost
    sp.turnTokens += tokens
    // 使用源（provider + model）按当日累计，供气泡脚注显示
    try {
      const provider = String((source && source.provider) || '').trim() || '未知'
      const model = String((source && source.model) || '').trim() || '未知'
      if (!sp.bySource || typeof sp.bySource !== 'object') sp.bySource = {}
      const key = provider + '\u0000' + model
      let rec = sp.bySource[key]
      if (!rec) rec = sp.bySource[key] = { provider, model, cost: 0, tokens: 0 }
      rec.cost += cost
      rec.tokens += tokens
    } catch (err) { /* 使用源统计失败不影响总额 */ }
    bump()
    scheduleSave()
  }

  /** 「这杯不算」：把当前 token 数记作基线，醉度归零。 */
  function resetDrunk() {
    rollDay()
    runtime.drunk.baseTokens = runtime.spend.tokensToday
    runtime.drunk.lastPercent = 0
    runtime.drunk.lastLevel = 0
    bump()
    scheduleSave()
  }

  // ————————————————————— 配置持久化 —————————————————————
  let configSaveTimer = null
  let configQueue = Promise.resolve()

  function configPayload() {
    const snap = drunkSnapshot()
    return {
      version: SCHEMA_VERSION,
      settings: runtime.settings,
      spend: { day: runtime.spend.day, today: runtime.spend.today, tokensToday: runtime.spend.tokensToday },
      drunk: { baseTokens: runtime.drunk.baseTokens, percent: snap.percent, level: snap.level, stage: snap.stage },
      savedAt: new Date().toISOString(),
    }
  }

  function writeConfigNow(settingsPatch) {
    configQueue = configQueue.then(() => writeConfig(settingsPatch))
    return configQueue
  }

  async function writeConfig(settingsPatch) {
    try {
      await fs.mkdir(dshHome, { recursive: true })
      const tmp = configPath + '.tmp'
      const payload = configPayload()
      if (settingsPatch) payload.settings = normalizeSettings(settingsPatch, runtime.settings)
      await fs.writeFile(tmp, JSON.stringify(payload, null, 2), 'utf8')
      await fs.rename(tmp, configPath)
      if (settingsPatch) Object.assign(runtime.settings, payload.settings)
      return true
    } catch (err) {
      console.warn('[fam-pet] 写配置失败：' + String((err && err.message) || err))
      return false
    }
  }

  function scheduleSave() {
    if (configSaveTimer) return
    configSaveTimer = setTimeout(() => { configSaveTimer = null; writeConfigNow() }, 1500)
  }

  async function loadConfig() {
    try {
      const raw = await fs.readFile(configPath, 'utf8')
      const cfg = JSON.parse(raw)
      const s = cfg && cfg.settings
      if (s && typeof s === 'object') {
        Object.assign(runtime.settings, normalizeSettings(s, runtime.settings))
      }
      const sp = cfg && cfg.spend
      if (sp && sp.day === bjDayKey()) {
        runtime.spend.today = Number(sp.today) || 0
        runtime.spend.tokensToday = Number(sp.tokensToday) || 0
        const d = cfg && cfg.drunk
        if (d && Number.isFinite(Number(d.baseTokens))) {
          runtime.drunk.baseTokens = Math.max(0, Number(d.baseTokens))
        }
      }
    } catch (err) { /* 首次启动 / 文件不存在 / 内容损坏：沿用默认值 */ }
  }

  // ————————————————————— 余额轮询 —————————————————————
  // 失败保留旧值并标 stale，绝不把失败当 0。
  const numOr = (v) => { const n = Number(v); return Number.isFinite(n) ? n : null }
  function walletSum(list, currency) {
    return list
      .filter((w) => w && String(w.currency || 'CNY') === currency && numOr(w.balance) !== null)
      .reduce((sum, w) => sum + Number(w.balance), 0)
  }

  async function pollBalance(account) {
    if (!account || typeof account.getBalance !== 'function') {
      runtime.balance = {
        ok: false, stale: true, low: false, total: null, currency: 'CNY',
        fetchedAt: Date.now(), reason: 'no-account-service',
      }
      return
    }
    let result = null
    try {
      result = await account.getBalance({
        version: String(process.env.DSH_CLIENT_VERSION || process.env.DSH_VERSION || '') || 'unknown',
        locale: 'zh_CN',
        timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
      })
    } catch (err) {
      runtime.balance = {
        ...(runtime.balance || {}), ok: false, stale: true, fetchedAt: Date.now(),
        reason: 'getBalance error: ' + String((err && err.message) || err).slice(0, 120),
      }
      return
    }
    if (!result) {
      // 未登录：保留上一次的 low（不清零），只标记 signedOut
      runtime.balance = {
        ok: false, stale: false, low: !!runtime.lastLow, total: null, currency: 'CNY',
        fetchedAt: Date.now(), signedOut: true,
      }
      return
    }
    if (result.status !== 'ready') {
      runtime.balance = {
        ...(runtime.balance || {}), ok: false, stale: true, fetchedAt: Date.now(),
        reason: 'status=' + String(result.status),
      }
      return
    }

    const normal = Array.isArray(result.value) ? result.value : []
    const bonus = Array.isArray(result.bonusWallets) ? result.bonusWallets : []
    const all = normal.concat(bonus).filter((w) => w && numOr(w.balance) !== null)
    if (all.length === 0) {
      runtime.balance = {
        ...(runtime.balance || {}), ok: false, stale: true, fetchedAt: Date.now(), reason: 'no-wallets',
      }
      return
    }
    const currency = String((all.find((w) => String(w.currency) === 'CNY') || all[0]).currency || 'CNY')
    const recharge = walletSum(normal, currency)
    const bonusSum = walletSum(bonus, currency)
    const total = Number((recharge + bonusSum).toFixed(6))

    runtime.balancePolls++
    // 低余额判定：进入用单次读数（< T 立即算低），退出用迟滞（>= T*1.2）。
    // 不能用「连续 2 次才算低」：插件重载后 streak 归零，第一次读数会被判成 low=false，
    // 前端就会误弹一次「余额恢复」。
    const threshold = Number(runtime.settings && runtime.settings.lowThreshold)
    const lowThreshold = Number.isFinite(threshold) && threshold >= 0 ? threshold : 10
    const prevLow = !!runtime.lastLow
    const low = prevLow ? total < lowThreshold * LOW_EXIT_RATIO : total < lowThreshold
    runtime.lastLow = low

    // 充值成功：相对上次读数上涨超过阈值；或从「不足」恢复
    const recovered = runtime.lastTotal !== null && (total - runtime.lastTotal) >= TOPUP_DELTA
    const recoveredFromLow = prevLow && !low
    if (recovered || recoveredFromLow) {
      runtime.topUpSeq++
      runtime.topUpAt = Date.now()
      bump()
    }
    runtime.lastTotal = total

    runtime.balance = {
      ok: true, stale: false, low,
      total, recharge: Number(recharge.toFixed(6)), bonus: Number(bonusSum.toFixed(6)),
      currency, fetchedAt: Date.now(),
    }
    bump()
  }

  return {
    runtime,
    dshHome,
    configPath,
    bump,
    setWork,
    setFocusSession,
    isFocused,
    setWorkFor,
    setRunningFor,
    workModeOf,
    noteSpend,
    resetDrunk,
    drunkSnapshot,
    drunkTokens,
    rollDay,
    configPayload,
    writeConfigNow,
    scheduleSave,
    loadConfig,
    pollBalance,
  }
}
