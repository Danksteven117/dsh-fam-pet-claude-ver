import { createConnection } from 'node:net'

// The pipe carries the same allowlisted fields with or without a browser.
export function desktopSnapshot(runtime, context, encodedTitle) {
  const percent = /^\d{1,3}$/.test(context) && Number(context) <= 100 ? Number(context) : null
  let title = ''
  try { title = Array.from(decodeURIComponent(encodedTitle || '')).slice(0, 120).join('') } catch {}
  const balance = runtime.balance
  return {
    title,
    today: Number.isFinite(runtime.spend.today) ? runtime.spend.today : null,
    balance: balance?.ok && Number.isFinite(balance.total) ? balance.total : null,
    currency: balance?.currency === 'USD' ? 'USD' : 'CNY',
    signedOut: !!balance?.signedOut,
    stale: !!balance?.stale,
    period: ['peak', 'valley'].includes(runtime.period) ? runtime.period : null,
    percent,
    running: runtime.agentRunning || runtime.workMode !== 'idle',
    tokens: runtime.spend.tokensToday,
    ok: runtime.tools.ok,
    fail: runtime.tools.fail,
    errors: runtime.errors.count,
    compact: runtime.compaction.seq,
    end: runtime.turnEndSeq,
    interrupted: /interrupt|abort|error/i.test(runtime.turnEnd?.kind || ''),
  }
}

export function probeDesktop(pipe, snapshot, connect) {
  const dial = connect || createConnection
  return new Promise((resolve) => {
    const socket = dial(pipe)
    let reply = ''
    const timer = setTimeout(() => finish(false), 350)
    function finish(active) {
      clearTimeout(timer)
      try { socket.destroy() } catch (err) {}
      resolve(active)
    }
    socket.on('error', () => finish(false))
    socket.once('close', () => finish(false))
    socket.on('data', (bytes) => {
      reply += bytes.toString()
      if (reply.includes('\n') || reply.length > 32) {
        if (reply !== 'fam-pet/1\n') return finish(false)
        if (!snapshot) return finish(true)
        // Send only the fields selected above. Older EXEs
        // already close after the greeting and still own the overlay.
        resolve(true)
        socket.end(JSON.stringify(snapshot) + '\n')
      }
    })
  })
}

// 桌面端一次只挂一个监听实例：两个页面同时探测时，晚到的那次会拿到 ENOENT
// （实测约 220ms），旧逻辑会立刻判定「桌面版不在」，浏览器里的桌宠就闪出来一次。
//
// 三条防线：
//   1. 同一进程里只允许一个探测在飞，并发的 /state 共用结果；
//   2. 最近还在线时，失败后小步重试一小段时间（覆盖对方的读取窗口）；
//   3. 短暂失败不立刻翻脸：holdMs 内仍视为在线，桌面版真退出后才恢复。
const HOLD_MS = 3000
const RETRY_BUDGET_MS = 300
const RETRY_STEP_MS = 40
const ENGAGED_MS = 10000

export function createDesktopProbe(options) {
  const opts = options || {}
  const connect = opts.connect || createConnection
  const now = opts.now || Date.now
  const sleep = opts.sleep || function (ms) { return new Promise(function (resolve) { setTimeout(resolve, ms) }) }
  const holdMs = Number.isFinite(opts.holdMs) ? opts.holdMs : HOLD_MS
  const retryBudgetMs = Number.isFinite(opts.retryBudgetMs) ? opts.retryBudgetMs : RETRY_BUDGET_MS

  let inflight = null
  let lastActiveAt = 0

  async function probe(pipe, snapshot) {
    const engaged = now() - lastActiveAt < ENGAGED_MS
    const deadline = now() + (engaged ? retryBudgetMs : 0)
    for (;;) {
      if (await probeDesktop(pipe, snapshot, connect)) {
        lastActiveAt = now()
        return true
      }
      if (now() >= deadline) break
      await sleep(RETRY_STEP_MS)
    }
    return now() - lastActiveAt < holdMs
  }

  function active(snapshot) {
    if (process.platform !== 'win32') return Promise.resolve(false)
    const pipe = '\\\\.\\pipe\\dsh-fam-pet-v1-' + (process.env.USERNAME || '')
    if (!inflight) {
      inflight = probe(pipe, snapshot).finally(function () { inflight = null })
    }
    return inflight
  }

  return { active, reset: function () { lastActiveAt = 0 } }
}

const defaultProbe = createDesktopProbe()

export async function desktopActive(snapshot) {
  return defaultProbe.active(snapshot)
}

export function createDesktopBridge(store, active = desktopActive, now = Date.now) {
  const runtime = store.runtime
  let page
  return {
    fromPage(context, title) {
      const data = desktopSnapshot(runtime, context, title)
      page = { at: now(), focus: runtime.focusSessionId, title: data.title,
        percent: data.percent, compact: data.compact, tokens: runtime.spend.focusTokens }
      return active(data)
    },
    async tick() {
      // Background tabs normally poll every 5s. The EXE expires the feed after 12s.
      if (page && now() - page.at < 5500) return
      store.rollDay()
      const data = desktopSnapshot(runtime)
      if (page && page.focus === runtime.focusSessionId) {
        data.title = page.title
        if (page.compact !== data.compact || page.tokens !== runtime.spend.focusTokens) page.percent = null
        data.percent = page.percent
      }
      return active(data)
    },
  }
}
