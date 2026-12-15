// Forwards claude.ai tab state to the desktop pet. The pet only accepts
// requests that come from a browser extension, on this machine.
const PET = 'http://127.0.0.1:48217'
let last = { at: 0, ok: false, state: null }

async function post(body) {
  try {
    const response = await fetch(`${PET}/v1/claude-web`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    last = { at: Date.now(), ok: response.ok, state: body.type === 'state' ? body : last.state }
  } catch {
    last = { at: Date.now(), ok: false, state: body.type === 'state' ? body : last.state }
  }
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === 'status') {
    reply(last)
    return
  }
  if (message?.type !== 'state' || !sender.tab?.id) return
  post({ ...message, tab: sender.tab.id })
})

chrome.tabs.onRemoved.addListener(tab => post({ type: 'closed', tab }))
