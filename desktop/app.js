import { createPlayer } from '../assets/src/pet/player.js'
import { createMachine } from '../assets/src/pet/machine.js'
import { createBubble } from '../assets/src/ui/bubble.js'
import { claudeUsage, codexUsage, deepseekUsage } from '../assets/src/ui/usage.js'
import { createPanel } from '../assets/src/ui/panel.js'
import { settings, loadSettings, saveSettings } from '../assets/src/core/settings.js'
import { createSfx } from '../assets/src/core/sfx.js'
import { buildHitMask } from '../assets/src/render/hit-test.js'
import { drunkLevel, drunkStage } from '../assets/src/shared/protocol.js'
import { INTERACT_BY_LEVEL } from '../assets/src/pet/lines.js'
import { pick } from '../assets/src/core/env.js'
import { createScoot } from '../assets/src/core/scoot.js'
import manifest from '../assets/src/pet/manifest.json'
import { createDialogueEditor } from './dialogues.js'
import { verify } from './verify.js'
import { contextChoices, contextOrder, contextTokens, createFollower, pickClaude, sources } from './follow.js'
import { checkRelease } from '../assets/src/shared/updates.js'
const RELEASE_API = 'https://api.github.com/repos/Danksteven117/dsh-fam-pet-claude-ver/releases/latest'
import { version } from './tauri.conf.json'

const { invoke } = window.__TAURI__.core
const pet = document.getElementById('pet')
Object.assign(settings, { bubbleScale: 125, sound: false })
loadSettings()
const follow = createFollower()
const sourceKey = 'fam-desktop-source'
const storedSource = localStorage.getItem(sourceKey)
settings.source = Object.hasOwn(sources, storedSource) ? storedSource : 'auto'
// Desktop-only switches live outside the shared settings schema.
const claudeOnlyKey = 'fam-claude-only'
settings.claudeOnly = localStorage.getItem(claudeOnlyKey) !== '0'
const quotaDrunkKey = 'fam-quota-drunk'
settings.quotaDrunk = localStorage.getItem(quotaDrunkKey) === '1'
const contextKey = 'fam-claude-context'
const storedContext = localStorage.getItem(contextKey)
settings.context = Object.hasOwn(contextChoices, storedContext) ? storedContext : 'auto'
settings.autostart = false
const anchorRect = () => pet.getBoundingClientRect()
let summaries = []
const usage = () => summaries
const bubble = createBubble({ anchorRect, settings, usage })
const sfx = createSfx(() => settings)
let percent = null
let status = '等待连接'
let failure = null
const player = createPlayer({
  stage: pet, manifest, baseUrl: './pet/',
  onEnd: () => machine.onClipEnd(),
  onFail: () => {
    failure = '动画解码失败，已显示静态图'
    showStatus()
  },
})
const machine = createMachine({
  player, manifest, getDrunkLevel: () => drunkLevel(percent), getContextPercent: () => percent,
})

function say(pool) {
  if (!panel.isOpen && settings.bubble) bubble.show({
    text: failure || pick(dialogues.pool(pool)), tag: status, meter: percent,
  })
}
function showStatus() {
  panel.setTitleNote(failure || status)
}
function apply(snapshot, source = null) {
  const before = percent
  percent = snapshot?.capacity && snapshot.used != null
    ? Math.min(100, Math.round(100 * snapshot.used / snapshot.capacity)) : null
  status = snapshot ? (source ? sources[source] + ' · ' : '') + (snapshot.running ? '工作中' : '待机') + ' · ' +
    (percent === null ? '用量未知' : drunkStage(percent).label + ' ' + percent + '%' + (snapshot.quota ? '（额度）' : '')) :
    (source ? '等待 ' + sources[source] : '等待连接')
  showStatus()
  if (trip && (snapshot?.running || !(percent > 60))) stopScoot()
  machine.setBase(snapshot?.running ? 'think' : 'idle')
  if (before !== percent) machine.refreshContextLook()
  if (snapshot?.action && machine.fire(snapshot.action)) {
    stopScoot()
    if (['drink', 'cheer'].includes(snapshot.action)) sfx.play('clink')
    const pool = { cheer: 'turnEnd', interrupt: 'turnInterrupted', compaction: 'compaction', victory: 'toolSuccess', puke: 'toolFail' }[snapshot.action]
    if (pool) say(pool)
  }
}
let pollTimer, revision = 0, suspended = false, resumed = false
// 「刷新登录」: runs `claude -p "ok"` once, only on click. Never automatic.
let relogin = { busy: false, text: null, until: 0 }
let lastLimits = null, lastSession = null
async function refreshLogin() {
  if (relogin.busy || testing) return
  relogin = { busy: true, text: null, until: 0 }
  redrawClaude()
  try {
    await invoke('refresh_login')
    relogin = { busy: false, text: '已刷新', until: Date.now() + 8000 }
  } catch (error) {
    relogin = { busy: false, text: String(error), until: Date.now() + 20000 }
  }
  redrawClaude()
  poll()
}
function redrawClaude() {
  if (!summaries.length) return
  summaries = [claudeUsage(lastSession, lastLimits, Date.now(), relogin), ...summaries.slice(1)]
  if (panel.isOpen) panel.refreshUsage()
}
function samplePair(pair) {
  const [codex, dsh, session = null, limits = null, page = null] = pair
  // A Claude Code session or a claude.ai tab via the extension, whichever is
  // busier or more recent; quota-only chat tracking fills in when neither is.
  const claude = pickClaude(session, page)
  lastSession = claude
  lastLimits = limits
  summaries = [claudeUsage(claude, limits, Date.now(), relogin), deepseekUsage(dsh), codexUsage(codex)]
  if (panel.isOpen) panel.refreshUsage()
  const result = follow(settings.source, codex, dsh, claude, limits, Date.now(), { quotaDrunk: settings.quotaDrunk })
  // The（额度）mark is for a Claude Code session switched to quota; a claude.ai
  // tab is always measured by quota and keeps the plain label.
  if (result.snapshot?.quota && claude !== session) delete result.snapshot.quota
  if (resumed && result.snapshot) result.snapshot.action = null
  if (result.switched || resumed) {
    stopScoot()
    machine.clearActions()
    bubble.hide()
  }
  apply(result.snapshot, result.source)
  if (result.switched || resumed) machine.refreshContextLook()
  if (bubble.visible) {
    bubble.setTag(status, percent)
    bubble.follow()
  }
  resumed = false
}
async function poll() {
  if (suspended) return
  clearTimeout(pollTimer)
  const id = ++revision
  const pair = await invoke('sample').catch(() => [null, null, null, null, null])
  if (id !== revision) return
  samplePair(pair)
  pollTimer = setTimeout(poll, 1000)
}

function pauseRendering() {
  if (suspended) return
  suspended = true
  revision++
  clearTimeout(pollTimer)
  clearTimeout(settleTimer)
  stopScoot()
  bubble.hide()
  panel.close()
  machine.clearActions()
  player.pause()
}
function resumeRendering() {
  if (!suspended) return
  suspended = false
  resumed = true
  if (testing) machine.refreshContextLook()
  else poll()
  player.resume()
}
window.addEventListener('fam-pause', pauseRendering)
window.addEventListener('fam-resume', resumeRendering)
window.addEventListener('fam-settings', () => toggleMenu(true))
window.addEventListener('fam-tray-unavailable', () => {
  panel.element.querySelector('.hint').textContent = '系统托盘不可用，可右键醺儿设置或退出'
})
window.addEventListener('fam-home', async () => {
  clearTimeout(settleTimer)
  if (trip) await stopScoot()
  panel.close()
  await arrange(true)
})

let mask, flippedMask, offset = 0, onRight = true, flipped = false
let testing = false, resetting = false
const panel = createPanel({
  getSettings: () => settings, anchorRect, usage, desktop: true,
  titleNote: status,
  sourceLabels: sources,
  contextLabels: contextChoices,
  contextOrder,
  hint: '自动跟随正在工作的应用 · 设置自动保存',
  onLines: () => dialogues.open(),
  onChange(patch) {
    Object.assign(settings, patch)
    if (patch.claudeOnly != null) {
      if (!testing) {
        localStorage.setItem(claudeOnlyKey, patch.claudeOnly ? '1' : '0')
        invoke('claude_only', { enabled: patch.claudeOnly })
      }
      return
    }
    if (patch.context != null) {
      if (!testing) {
        localStorage.setItem(contextKey, patch.context)
        invoke('claude_context', { tokens: contextTokens(patch.context) })
        poll()
      }
      return
    }
    if (patch.quotaDrunk != null) {
      if (!testing) {
        localStorage.setItem(quotaDrunkKey, patch.quotaDrunk ? '1' : '0')
        poll()
      }
      return
    }
    if (patch.autostart != null) {
      if (testing) return
      invoke('autostart_set', { enabled: patch.autostart })
        .then(on => { settings.autostart = on })
        .catch(error => {
          settings.autostart = !patch.autostart
          message.textContent = String(error)
        })
        .finally(() => panel.sync())
      return
    }
    if (patch.source) {
      if (!testing) {
        localStorage.setItem(sourceKey, patch.source)
        poll()
      }
      return
    }
    if (patch.size != null || patch.bubbleScale != null) dimensionsChanged = true
    if (patch.topmost != null) invoke('topmost', { enabled: patch.topmost }).catch(() => {
      settings.topmost = !patch.topmost
      panel.sync()
      if (!testing) saveSettings()
    })
    if (patch.bubblePersist != null || patch.bubbleDwell != null) bubble.retime()
    if (!testing) saveSettings()
    paint()
    if (patch.sound || patch.volume != null) sfx.play('pop')
  },
  onAction(action) {
    if (action !== 'resetPosition') return
    resetting = true
    panel.close()
  },
  onSleep: () => invoke('doze'),
  onUsageAction: id => { if (id === 'relogin') refreshLogin() },
  onExit: () => invoke('quit'),
  onClose() {
    dialogues.hide()
    if (resetting || dimensionsChanged) arrange(resetting)
    else updateRegions()
    dimensionsChanged = false
    resetting = false
  },
})

const dialogues = createDialogueEditor(panel.element, invoke)
const updates = document.createElement('div')
updates.className = 'updates'
updates.innerHTML = '<span></span><button>检查更新</button><button>发布页</button><output aria-live="polite"></output>'
updates.querySelector('span').textContent = 'v' + version
panel.element.append(updates)
const [check, release] = updates.querySelectorAll('button')
const message = updates.querySelector('output')
async function checkUpdates() {
  updates.scrollIntoView({ block: 'nearest' })
  if (check.disabled) return
  check.disabled = true
  message.textContent = '正在查询 GitHub…'
  try {
    message.textContent = await checkRelease(version, fetch, RELEASE_API)
  } catch {
    message.textContent = '检查失败，请稍后重试或查看发布页'
  } finally {
    check.disabled = false
    if (panel.isOpen) updates.scrollIntoView({ block: 'nearest' })
  }
}
check.onclick = checkUpdates
release.onclick = () => invoke('open_release').catch(() => { message.textContent = '无法打开浏览器' })
window.addEventListener('fam-updates', async () => {
  await toggleMenu(true)
  checkUpdates()
})

function paint() {
  flipped = settings.mirror === 'always' || (settings.mirror === 'auto' && onRight)
  pet.style.transform = 'translateX(-50%)' + (flipped ? ' scaleX(-1)' : '')
  pet.style.left = 'calc(50% + ' + offset + 'px)'
  pet.style.width = Math.round(268 * settings.size) + 'px'
  pet.style.opacity = String(settings.opacity)
  if (panel.isOpen) {
    panel.element.style.left = onRight ? '14px' : 'auto'
    panel.element.style.right = onRight ? 'auto' : '14px'
    panel.element.style.top = '50%'
  }
  bubble.follow()
  return updateRegions()
}

let pending = Promise.resolve(), dimensionsChanged = false
function arrange(reset = false, snap = 0) {
  pending = pending.catch(console.error).then(async () => {
    const width = 330 + Math.max(360, Math.round(268 * settings.size) + 20)
    const height = Math.max(672, Math.round(220 * settings.size + 312 + Math.max(0, settings.bubbleScale - 125) * 2))
    const position = await invoke('arrange', { width, height, offset, reset, snap })
    offset = position[0]
    onRight = position[1]
    await paint()
  })
  return pending
}

function rect(element, pixels = []) {
  const { x, y, width, height } = element.getBoundingClientRect()
  return { x, y, width, height, mask: pixels }
}
function updateRegions() {
  const areas = [rect(pet, flipped ? flippedMask : mask)]
  if (panel.isOpen) areas.push(rect(panel.element))
  return invoke('regions', { areas })
}
// A source can connect or disconnect while the menu stays open.
new ResizeObserver(() => {
  if (panel.isOpen) updateRegions()
}).observe(panel.element)
async function toggleMenu(open) {
  if (!open) {
    panel.close()
    return pending
  }
  if (trip) await stopScoot()
  if (suspended) return
  // 常驻气泡时菜单不把她的话盖掉
  if (!settings.bubblePersist) bubble.hide()
  clearTimeout(settleTimer)
  panel.show()
  return paint()
}
let trip = null
function stopScoot() {
  if (!trip) return
  cancelAnimationFrame(trip.raf)
  trip = null
  if (machine.overlayClip === 'idle_c1') machine.onClipEnd()
  // Restore the menu reserve on the appropriate side, keeping the pet anchored.
  return arrange()
}

async function scootAcrossScreen() {
  clearTimeout(settleTimer)
  const active = trip = { raf: 0 }
  await pending
  if (trip !== active) return
  const route = await invoke('scoot_path', { offset })
  if (trip !== active) return
  if (!route) return stopScoot()
  const [start, y, end, scale, toRight] = route
  const from = offset
  const to = (toRight ? 1 : -1) * Math.abs(from)
  const motion = createScoot((end - start) / scale + to - from)
  machine.fire('interact', { force: true, durationMs: motion.duration + 120 })
  flipped = toRight
  await updateRegions()
  if (trip !== active) return
  if (bubble.visible) bubble.extend(motion.duration + 2500)
  const began = performance.now()
  async function step(now) {
    if (trip !== active) return
    const { progress, transform, done } = motion.frame(now - began)
    offset = from + (to - from) * progress
    pet.style.left = 'calc(50% + ' + offset + 'px)'
    pet.style.transform = 'translateX(-50%) ' + transform
    bubble.follow()
    const box = anchorRect()
    const x = Math.round(start + (end - start) * progress)
    await invoke('scoot_frame', { x, y, bounds: [box.x, box.y, box.width, box.height] })
    if (trip !== active) return
    if (done) {
      trip = null
      onRight = toRight
      await paint()
    } else schedule()
  }
  function schedule() {
    active.raf = requestAnimationFrame(now => step(now).catch(() => {
      if (trip === active) stopScoot()
    }))
  }
  schedule()
}

function interact() {
  if (panel.isOpen) return toggleMenu(false)
  if (suspended || trip) return
  sfx.play('pop')
  say(INTERACT_BY_LEVEL[drunkLevel(percent)])
  if (machine.base === 'idle' && settings.scoot !== false && percent > 60) return scootAcrossScreen().catch(stopScoot)
  machine.fire('interact')
}

let down, settleTimer
function settleAfterDrag() {
  clearTimeout(settleTimer)
  const x = window.screenX, y = window.screenY
  settleTimer = setTimeout(() => {
    if (x !== window.screenX || y !== window.screenY) return settleAfterDrag()
    if (!panel.isOpen) arrange(false, settings.snapStrength)
  }, 450)
}
pet.onpointerdown = event => {
  if (event.button !== 0) return
  down = { x: event.screenX, y: event.screenY }
  pet.setPointerCapture(event.pointerId)
}
pet.onpointermove = async event => {
  if (!down || !(event.buttons & 1)) return
  if (Math.hypot(event.screenX - down.x, event.screenY - down.y) < 3) return
  down = null
  pet.releasePointerCapture(event.pointerId)
  // Finish re-anchoring before Windows takes over the drag.
  if (trip) await stopScoot()
  if (!suspended) invoke('drag').then(settleAfterDrag)
}
pet.onpointercancel = pet.onlostpointercapture = () => { down = null }
pet.onpointerup = event => {
  if (down && event.button === 0) interact()
  down = null
}
document.oncontextmenu = event => {
  if (event.target.closest?.('.line-editor')) return
  event.preventDefault()
  toggleMenu(!panel.isOpen)
}
document.onkeydown = event => {
  if (event.key === 'Escape' && !event.isComposing && !dialogues.back()) toggleMenu(false)
}

async function start() {
  await dialogues.load()
  const shape = await buildHitMask('./pet/' + manifest.poster)
  mask = Array.from({ length: 64 * 52 }, (_, i) =>
    Number(shape.hit((i % 64 + 0.5) / 64, (Math.floor(i / 64) + 0.5) / 52)))
  flippedMask = mask.map((_, i) => mask[i - (i % 64) + 63 - (i % 64)])
  await arrange(true)
  window.addEventListener('resize', () => trip ? stopScoot() : paint())
  await invoke('topmost', { enabled: settings.topmost })
  const first = await invoke('sample')
  const snapshot = first[2] || first[0]
  samplePair(first)
  machine.start()
  testing = await invoke('ready')
  if (testing) {
    const result = await verify({ player, machine, manifest, apply, snapshot, mask, toggleMenu, bubble, panel, samplePair, settings, interact })
    await invoke('report', { result })
    return
  }
  invoke('claude_only', { enabled: settings.claudeOnly })
  invoke('claude_context', { tokens: contextTokens(settings.context) })
  settings.autostart = await invoke('autostart_get').catch(() => false)
  pollTimer = setTimeout(poll, 1000)
  machine.fire('bow')
  say('idle')
}
start().catch(async error => {
  console.error(error)
  await invoke('report', { result: { ok: false, error: String(error) } })
  await invoke('quit')
})
