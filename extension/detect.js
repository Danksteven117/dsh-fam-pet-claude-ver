// Pure helpers shared by the content script and the Node tests.
// Only page state is read: whether a reply is streaming, the tab title, the
// conversation id in the URL and the account usage numbers. Never message text.
;(function (root) {
  const STOP = /^(stop|stop response|stop generating|停止|停止响应|停止生成|停止回答)$/i

  function isStopButton(el) {
    const label = el?.getAttribute?.('aria-label')
    return !!label && STOP.test(label.trim()) && !el.disabled
  }

  // claude.ai marks the message being written, and shows a stop button while
  // a reply streams. Either signal is enough; both are checked so that one
  // redesign does not break detection.
  function isStreaming(doc) {
    if (doc.querySelector('[data-is-streaming="true"]')) return true
    for (const button of doc.querySelectorAll('button[aria-label]')) {
      if (isStopButton(button)) return true
    }
    return false
  }

  function cleanTitle(title) {
    const text = String(title || '').replace(/\s*[-–—|·]\s*Claude\s*$/i, '').trim()
    if (!text || /^(claude|new chat|新对话|新聊天)$/i.test(text)) return null
    return text.slice(0, 120)
  }

  function conversationId(pathname) {
    return /\/chat\/([0-9a-f-]{36})/i.exec(pathname || '')?.[1] || null
  }

  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  function orgFromCookie(cookie) {
    const match = /(?:^|;\s*)lastActiveOrg=([^;]+)/.exec(cookie || '')
    const value = match && decodeURIComponent(match[1])
    return value && UUID.test(value) ? value : null
  }

  function orgFromList(list) {
    if (!Array.isArray(list)) return null
    const chat = list.find(o => UUID.test(o?.uuid || '') && (o.capabilities || []).includes('chat'))
    const any = list.find(o => UUID.test(o?.uuid || ''))
    return (chat || any)?.uuid || null
  }

  // Keep only the two windows the pet shows, in the shape the desktop parses.
  function pickUsage(json) {
    const pick = w => w && Number.isFinite(w.utilization)
      ? { utilization: w.utilization, resets_at: typeof w.resets_at === 'string' ? w.resets_at : null }
      : null
    const five_hour = pick(json?.five_hour)
    const seven_day = pick(json?.seven_day)
    return five_hour || seven_day ? { five_hour, seven_day } : null
  }

  root.FamDetect = { isStreaming, isStopButton, cleanTitle, conversationId, orgFromCookie, orgFromList, pickUsage }
})(globalThis)
