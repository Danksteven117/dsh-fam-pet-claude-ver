// Runs on claude.ai. Reports reply start/end, the tab title and account usage
// to the background worker, which forwards them to the pet on 127.0.0.1.
;(function () {
  // A copy left from before an extension update can still be running here;
  // stop it so only this one reports.
  try { globalThis.__famContent?.stop() } catch {}
  const D = globalThis.FamDetect
  const HEARTBEAT_MS = 5000
  const USAGE_VISIBLE_MS = 60 * 1000
  const USAGE_HIDDEN_MS = 5 * 60 * 1000

  let streaming = false
  let interrupted = false
  let usage = null
  let usageAt = 0
  let org = null
  let alive = true
  let timers = []

  function send(event = null) {
    if (!alive) return
    const message = {
      type: 'state',
      title: D.cleanTitle(document.title),
      conversation: D.conversationId(location.pathname),
      streaming,
      visible: document.visibilityState === 'visible',
      event,
      usage,
    }
    try {
      chrome.runtime.sendMessage(message).catch(() => {})
    } catch {
      // The extension was reloaded or removed: this copy of the script is orphaned.
      stop()
    }
  }

  async function json(url) {
    const response = await fetch(url, { credentials: 'include', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10000) })
    if (!response.ok) throw Object.assign(new Error(String(response.status)), { status: response.status })
    return response.json()
  }

  async function refreshUsage(force = false) {
    const wait = document.visibilityState === 'visible' ? USAGE_VISIBLE_MS : USAGE_HIDDEN_MS
    if (!force && Date.now() - usageAt < wait) return
    usageAt = Date.now()
    try {
      org ||= D.orgFromCookie(document.cookie) || D.orgFromList(await json('/api/organizations'))
      if (!org) return
      const picked = D.pickUsage(await json(`/api/organizations/${org}/usage`))
      if (picked) {
        usage = picked
        send()
      }
    } catch (error) {
      if (error.status === 403 || error.status === 404) org = null
    }
  }

  function check() {
    const now = D.isStreaming(document)
    if (now === streaming) return
    streaming = now
    if (now) {
      interrupted = false
      send('start')
    } else {
      send(interrupted ? 'interrupt' : 'end')
      interrupted = false
      // The finished reply has just been counted; read the new numbers.
      setTimeout(() => refreshUsage(true), 3000)
    }
  }

  let queued = false
  const observer = new MutationObserver(() => {
    if (queued) return
    queued = true
    setTimeout(() => { queued = false; check() }, 250)
  })

  function onClick(event) {
    const button = event.target?.closest?.('button')
    if (streaming && D.isStopButton(button)) interrupted = true
  }
  function onKey(event) {
    if (streaming && event.key === 'Escape') interrupted = true
  }

  function stop() {
    alive = false
    observer.disconnect()
    timers.forEach(clearInterval)
    timers = []
    document.removeEventListener('click', onClick, true)
    document.removeEventListener('keydown', onKey, true)
  }

  globalThis.__famContent = { stop }
  observer.observe(document.documentElement, {
    subtree: true, childList: true, attributes: true,
    attributeFilter: ['data-is-streaming', 'aria-label', 'disabled'],
  })
  document.addEventListener('click', onClick, true)
  document.addEventListener('keydown', onKey, true)
  document.addEventListener('visibilitychange', () => { send(); refreshUsage() })
  timers.push(setInterval(() => { check(); send() }, HEARTBEAT_MS))
  timers.push(setInterval(() => refreshUsage(), 15 * 1000))
  check()
  send()
  refreshUsage(true)
})()
