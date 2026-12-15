export const sources = { auto: '自动', claude: 'Claude', deepseek: 'DeepSeek', codex: 'Codex' }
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

// Update every baseline even while a source is inactive. Never replay its past actions.
export function createFollower() {
  let previous = null
  let lastDSH = null
  return function follow(mode, codex, dsh, claude = null) {
    const action = dsh && dshAction(dsh, lastDSH)
    const online = {
      deepseek: dsh ? { running: dsh.running, action } : null,
      claude: claude || null,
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
