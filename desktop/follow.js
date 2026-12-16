export const sources = { auto: '自动', claude: 'Claude', deepseek: 'DeepSeek', codex: 'Codex' }
// Claude context window choices in the panel; 'auto' leaves it to the desktop side.
export const contextChoices = { auto: '自动', 200000: '200K', 400000: '400K', 1000000: '1M' }
// Integer-like keys sort first in Object.keys, so the order is spelled out.
export const contextOrder = ['auto', '200000', '400000', '1000000']
export function contextTokens(value) {
  return value !== 'auto' && Object.hasOwn(contextChoices, value) ? Number(value) : null
}
// Preference when several sources are equally eligible and none was followed yet.
const ORDER = ['deepseek', 'claude', 'codex']

function dshAction(now, last) {
  if (!last) return null
  if (now.compact > last.compact) return 'compaction'
  if (now.fail > last.fail || now.errors > last.errors) return 'puke'
  if (now.end > last.end) return now.interrupted ? 'interrupt' : 'cheer'
  if (now.ok > last.ok) return 'victory'
  if (now.tokens - last.tokens > 120) return 'drink'
  return null
}

// Chat (web or Desktop) leaves no local transcript. Rising account limits are
// the only signal: a rise is a drink, a quiet spell after one ends the turn.
// Without a Code session, she gets drunk on the 5-hour limit instead of context.
// Two OAuth polls apart, so one quiet poll does not end a turn.
export const CHAT_QUIET_MS = 6 * 60 * 1000
export function chatSnapshot(limits, lastLimits, now = Date.now()) {
  const five = limits?.fiveHour
  if (!five && !limits?.week) return null
  const expired = five?.resets_at && five.resets_at * 1000 <= now
  const used = Number.isFinite(five?.used_percent) && !expired ? Math.round(five.used_percent) : null
  const running = !!limits.activeAt && now - limits.activeAt * 1000 < CHAT_QUIET_MS
  let action = null
  if (lastLimits) {
    if ((limits.activity || 0) > (lastLimits.activity || 0)) action = 'drink'
    else if (!running && lastLimits.running) action = 'cheer'
  }
  return { title: 'Claude 聊天', used, capacity: used === null ? null : 100, running, action }
}

// Optional setting: a Claude Code session gets drunk on the 5-hour limit
// (Claude's "current session" usage) instead of its context. A window past its
// reset time counts as 0%; with no quota data at all, context still applies.
export function quotaDrunk(claude, limits, now = Date.now()) {
  const five = limits?.fiveHour
  if (!claude || !five) return claude
  const expired = five.resets_at && five.resets_at * 1000 <= now
  const used = expired ? 0 : Number.isFinite(five.used_percent) ? Math.round(five.used_percent) : null
  return used === null ? claude : { ...claude, used, capacity: 100, quota: true }
}

// A Claude Code session and a claude.ai tab can both be live (Claude Desktop
// keeps running in the background). Follow the one that is writing; when both
// or neither are, follow the one with the latest activity.
export function pickClaude(session, page) {
  if (!session || !page) return session || page || null
  if (!!page.running !== !!session.running) return page.running ? page : session
  return (page.activeAt || 0) > (session.activeAt || 0) ? page : session
}

// Update every baseline even while a source is inactive. Never replay its past actions.
export function createFollower() {
  let previous = null
  let lastDSH = null
  let lastLimits = null
  return function follow(mode, codex, dsh, claude = null, limits = null, now = Date.now(), opts = {}) {
    const action = dsh && dshAction(dsh, lastDSH)
    const chat = chatSnapshot(limits, lastLimits, now)
    lastLimits = limits && { activity: limits.activity || 0, running: !!chat?.running }
    const online = {
      deepseek: dsh ? { running: dsh.running, action } : null,
      // A live Claude Code session is richer; chat only fills in without one.
      claude: (opts.quotaDrunk ? quotaDrunk(claude, limits, now) : claude) || chat,
      codex: codex || null,
    }
    let source = mode
    if (mode === 'auto') {
      // Prefer apps that are working; when all are idle, prefer one with a new action.
      let pool = ORDER.filter(key => online[key])
      const busy = pool.filter(key => online[key].running)
      if (busy.length) pool = busy
      else {
        const acting = pool.filter(key => online[key].action)
        if (acting.length) pool = acting
      }
      source = pool.includes(previous) ? previous : pool[0] || null
    }
    const live = source && online[source] ? source : null
    const switched = previous !== live
    lastDSH = dsh
    previous = live
    if (!live) return { source, switched, snapshot: null }
    const snapshot = live === 'deepseek'
      ? { used: dsh.percent, capacity: 100, running: dsh.running, action }
      : { ...online[live] }
    if (switched) snapshot.action = null
    return { source, switched, snapshot }
  }
}
