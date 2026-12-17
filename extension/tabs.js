// Pure helpers for the background worker's claude.ai tab list (also used by
// the Node tests). A tab counts while it exists with a claude.ai URL, whether
// it is idle, in the background, frozen or discarded by Chrome's Memory Saver.
;(function (root) {
  function isClaudeUrl(url) {
    try {
      const u = new URL(url)
      return u.protocol === 'https:' && u.hostname === 'claude.ai'
    } catch {
      return false
    }
  }

  // Sorted, unique ids of claude.ai tabs. A tab still loading has only a
  // pendingUrl; it counts too.
  function claudeTabIds(tabs) {
    const ids = (tabs || [])
      .filter(t => t && Number.isInteger(t.id) && t.id >= 0 && isClaudeUrl(t.url || t.pendingUrl || ''))
      .map(t => t.id)
    return [...new Set(ids)].sort((a, b) => a - b)
  }

  function sameIds(a, b) {
    return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((id, i) => id === b[i])
  }

  root.FamTabs = { isClaudeUrl, claudeTabIds, sameIds }
})(globalThis)
