// Forwards claude.ai tab state to the desktop pet. The pet only accepts
// requests that come from a browser extension, on this machine.
//
// Two kinds of report:
// - "state" from each page's content script: title, generating, usage.
// - "tabs" from here: the full list of claude.ai tabs. This is what tells the
//   pet a Claude page is open, so an idle tab in the background (whose timers
//   Chrome slows down) or one discarded by Memory Saver still counts.
importScripts('tabs.js')

const PET = 'http://127.0.0.1:48217'
const ALARM = 'fam-tabs'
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

// The worker can be stopped at any time, so the list is queried afresh before
// every report instead of kept in memory. `sent` only avoids repeating an
// unchanged list on busy tab events; after a restart it is empty and the list
// is simply sent again.
let sent = null
async function sendTabs(force = false) {
  const tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' }).catch(() => null)
  if (!tabs) return
  const ids = FamTabs.claudeTabIds(tabs)
  if (!force && FamTabs.sameIds(ids, sent)) return
  sent = ids
  await post({ type: 'tabs', tabs: ids })
}

let queued = null
function tabsChanged() {
  clearTimeout(queued)
  queued = setTimeout(() => sendTabs(), 250)
}

function keepAlive() {
  chrome.alarms.get(ALARM).then(alarm => {
    if (!alarm) chrome.alarms.create(ALARM, { periodInMinutes: 0.5 })
  }).catch(() => {})
}

chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === 'status') {
    reply(last)
    return
  }
  if (message?.type !== 'state' || !sender.tab?.id) return
  post({ ...message, tab: sender.tab.id })
})

// Tab events fire without URLs for sites outside the extension's access, so
// any change triggers a fresh query rather than reading the event.
chrome.tabs.onCreated.addListener(tabsChanged)
chrome.tabs.onUpdated.addListener(tabsChanged)
chrome.tabs.onReplaced.addListener(tabsChanged)
chrome.windows.onRemoved.addListener(tabsChanged)
chrome.tabs.onRemoved.addListener(tab => {
  post({ type: 'closed', tab })
  tabsChanged()
})

// Every 30 s regardless of activity: silence tells the pet Chrome is gone.
chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === ALARM) sendTabs(true)
})

chrome.runtime.onStartup.addListener(() => {
  keepAlive()
  sendTabs(true)
})

// Tabs opened before the extension was installed or updated have no content
// script yet (or an orphaned old one). Inject into them so no reload is needed.
chrome.runtime.onInstalled.addListener(async () => {
  keepAlive()
  sendTabs(true)
  const tabs = await chrome.tabs.query({ url: 'https://claude.ai/*' }).catch(() => [])
  for (const tab of tabs) {
    chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['detect.js', 'content.js'] }).catch(() => {})
  }
})

// Each time the worker starts (it is stopped when idle).
keepAlive()
sendTabs(true)
