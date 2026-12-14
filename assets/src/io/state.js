// dsh-fam-pet —— 宿主状态轮询
//
// 宿主每秒被问一次 /state，这里把它「翻译」成有语义的事件：
//   · 纯当前值（work / balance / drunk）→ 直接喂给 onState 做渲染
//   · 计数器（tools.ok、errors.count、turnEnd.seq、topUpSeq、periodSeq）→ 做差分，
//     差出新值就发一次事件；轮询丢一帧也不会漏事件。
// 页面切到后台时把间隔放宽到 5 秒，回到前台立刻补一次。

import { STATE_URL, CONFIG_URL, log, warn } from '../core/env.js'

const POLL_ACTIVE_MS = 1000
const POLL_HIDDEN_MS = 5000
const FETCH_TIMEOUT_MS = 4000

async function fetchJson(url, init) {
  const ctrl = typeof AbortController === 'function' ? new AbortController() : null
  const timer = ctrl ? setTimeout(function () { ctrl.abort() }, FETCH_TIMEOUT_MS) : 0
  try {
    const res = await fetch(url, Object.assign({ cache: 'no-store', signal: ctrl ? ctrl.signal : undefined }, init || {}))
    if (!res.ok) throw new Error('HTTP ' + res.status)
    return await res.json()
  } finally {
    if (timer) clearTimeout(timer)
  }
}

export function createState(deps) {
  const onState = deps.onState || function () {}
  const onUnavailable = deps.onUnavailable || function () {}
  const onEvent = deps.onEvent || function () {}

  let prev = null
  let timer = 0
  let interval = POLL_ACTIVE_MS
  let inflight = false
  let lastState = null
  let disposed = false
  let failStreak = 0

  function diff(s) {
    // Resume from a clean baseline. Never replay events from the desktop session.
    if (s.desktopActive || (prev && prev.desktopActive)) {
      prev = s
      return
    }
    if (!prev) {
      // 首帧只做「已知情况的播报」，不补播历史事件
      if (s.balance && s.balance.ok && s.balance.low) onEvent('lowBalance', s)
      prev = s
      return
    }
    if (s.work && prev.work && s.work.mode !== prev.work.mode) {
      onEvent('work', { mode: s.work.mode, prev: prev.work.mode })
    }
    if (s.tools && prev.tools) {
      if (s.tools.ok > prev.tools.ok) onEvent('toolOk', s.tools)
      if (s.tools.fail > prev.tools.fail) onEvent('toolFail', s.tools)
    }
    if (s.errors && prev.errors && s.errors.count > prev.errors.count) {
      onEvent('error', s.errors)
    }
    if (s.compaction && prev.compaction && s.compaction.seq > prev.compaction.seq) {
      onEvent('compaction', s.compaction)
    }
    if (s.turnEnd && prev.turnEnd && s.turnEnd.seq > prev.turnEnd.seq) {
      onEvent('turnEnd', s.turnEnd)
    }
    if (s.topUpSeq > prev.topUpSeq) onEvent('topUp', s)
    if (s.periodSeq > prev.periodSeq) onEvent('period', { period: s.period, prev: prev.period })

    const wasLow = !!(prev.balance && prev.balance.ok && prev.balance.low)
    const isLow = !!(s.balance && s.balance.ok && s.balance.low)
    if (!wasLow && isLow) onEvent('lowBalance', s)
    if (wasLow && !isLow) onEvent('balanceRecovered', s)

    // 优先用宿主按「当前会话」累计的 tokensFocus，别的会话/子代理花钱不会让桌宠喝酒。
    const curSpend = s.spend.focusTokens !== undefined ? s.spend.focusTokens : s.spend.tokensToday
    const prevSpend = prev.spend.focusTokens !== undefined ? prev.spend.focusTokens : prev.spend.tokensToday
    const dTokens = (curSpend || 0) - (prevSpend || 0)
    if (dTokens > 0) onEvent('spend', { deltaTokens: dTokens, spend: s.spend })

    const wasLevel = (prev.drunk && prev.drunk.level) || 0
    const isLevel = (s.drunk && s.drunk.level) || 0
    if (isLevel > wasLevel) onEvent('drunkUp', { level: isLevel, from: wasLevel, drunk: s.drunk })

    prev = s
  }

  async function poll() {
    if (disposed || inflight) return
    inflight = true
    try {
      // The active-session projection lives in the web client, not in store.drunk.
      const pct = deps.contextPercent?.()
      const headers = Number.isFinite(pct) ? { 'X-Fam-Context': String(Math.round(pct)) } : {}
      const title = deps.contextTitle?.()
      if (title) headers['X-Fam-Title'] = encodeURIComponent(Array.from(title).slice(0, 120).join(''))
      // 告诉宿主「现在在看哪个会话」：宿主只让这个会话的事件驱动桌宠。
      const sid = deps.contextSession?.()
      headers['X-Fam-Session'] = sid ? encodeURIComponent(String(sid)) : ''
      const s = await fetchJson(STATE_URL, { headers })
      if (disposed) return
      failStreak = 0
      lastState = s
      onState(s)
      diff(s)
    } catch (err) {
      if (disposed) return
      failStreak++
      onUnavailable()
      if (failStreak === 1) warn('拉 /state 失败（宿主未就绪？）', err && err.message)
    } finally {
      inflight = false
    }
  }

  function schedule() {
    if (timer) clearInterval(timer)
    timer = setInterval(poll, interval)
  }

  function setIntervalMs(ms) {
    if (interval === ms) return
    interval = ms
    if (!disposed) schedule()
  }

  function start() {
    poll()
    schedule()
    log('开始轮询宿主状态，间隔 ' + interval + 'ms')
  }

  async function loadConfig() {
    try {
      return await fetchJson(CONFIG_URL)
    } catch (err) {
      warn('拉 /config 失败', err && err.message)
      return null
    }
  }

  async function putConfig(patch) {
    return fetchJson(CONFIG_URL, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
  }

  async function loadLines() {
    // 台词库以静态资源形式提供 → 改完刷新页面就生效，不用重新构建插件
    try {
      return await fetchJson('/dsh-fam/assets/lines.json')
    } catch (err) {
      return null
    }
  }

  function dispose() {
    disposed = true
    if (timer) clearInterval(timer)
    timer = 0
  }

  return {
    start,
    poll,
    dispose,
    setIntervalMs,
    loadConfig,
    putConfig,
    loadLines,
    get state() { return lastState },
  }
}
