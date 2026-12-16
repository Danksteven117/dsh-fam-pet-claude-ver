// Exercise the same player, assets and state machine as normal mode in a real WebView2.
import { createDialogueEditor } from './dialogues.js'
import { BUILTIN } from '../assets/src/pet/lines.js'

async function verifyLibrary() {
  // Simulate both sides without writing to user files or requiring DSH.
  const root = document.createElement('div')
  const files = {}
  const editor = createDialogueEditor(root, async (cmd, args) => {
    if (cmd === 'read_lines') return files[args.incoming ? 'incoming' : 'local'] ?? null
    files[args.target] = args.text
  })
  const press = async name => {
    root.querySelector('[data-do=' + name + ']').click()
    await sleep(0)
  }
  await editor.load()
  editor.open()
  const input = root.querySelector('textarea')
  input.value = '独立桌宠\n本地保存'
  input.dispatchEvent(new Event('input'))
  await press('save')
  await press('send')
  await press('confirm')
  if (JSON.parse(files.send).idle[1] !== '本地保存') return false
  files.incoming = JSON.stringify({ ...BUILTIN, idle: ['来自 DSH'] })
  await press('receive')
  await press('cancel')
  if (editor.pool('idle')[0] !== '独立桌宠') return false
  await press('receive')
  await press('confirm')
  await editor.load()
  if (editor.pool('idle')[0] !== '来自 DSH') return false
  await press('reset')
  await press('confirm')
  return editor.pool('idle') === BUILTIN.idle && !JSON.parse(files.local).idle
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
async function waitFor(check, label, attempts = 100) {
  for (let i = 0; i < attempts; i++) {
    if (check()) return
    await sleep(20)
  }
  throw Error(label)
}

export async function verify({ player, machine, manifest, apply, snapshot, mask, toggleMenu, bubble, panel, samplePair, settings, interact }) {
  settings.bubbleTitle = settings.bubbleUsage = true
  settings.bubblePersist = false
  settings.scoot = settings.bubble = true
  samplePair([
    { title: '修复窗口布局', used: 38, capacity: 100, fiveHour: {used_percent: 37}, week: {used_percent: 18}, running: false },
    { title: '整理项目文档', percent: 38, balance: 64.12, today: 4.66, tokens: 1500, period: 'valley', running: false },
    { title: '重构桌宠接入', used: 45, capacity: 100, running: false },
    { fiveHour: { used_percent: 52 }, week: { used_percent: 9 } },
  ])
  bubble.show({ text: '嘿嘿嘿！再来一杯！今晚什么规则都没有，我说了算。', tag: '待机 · 上头 38%', meter: 38, duration: 8000 })
  await sleep(300)
  const root = document.getElementById('dshfam-bubble')
  const card = root.querySelector('.panel')
  const body = root.querySelector('.text')
  const rect = card.getBoundingClientRect()
  const checkRows = el => ['重构桌宠接入', '52%', '9%', '整理项目文档', '修复窗口布局', '37%', '18%', '64.12', '4.66', '1.5K tokens', '谷时'].every(s => el.textContent.includes(s))
  const usage = checkRows(card)
  settings.bubbleTitle = false
  bubble.follow()
  const onlyUsage = !card.textContent.includes('整理项目文档') && card.textContent.includes('64.12')
  settings.bubbleTitle = true
  settings.bubbleUsage = false
  bubble.follow()
  const onlyTitle = card.textContent.includes('修复窗口布局') && !card.textContent.includes('37%')
  settings.bubbleUsage = true
  bubble.follow()
  const styled = getComputedStyle(card).backgroundImage.includes('gradient') &&
    getComputedStyle(body).color === 'rgb(255, 248, 251)' &&
    parseFloat(getComputedStyle(body).fontSize) >= 15 &&
    rect.x > 0 && rect.right < innerWidth && rect.top >= 0 && rect.bottom < document.getElementById('pet').getBoundingClientRect().top &&
    body.scrollWidth <= body.clientWidth
  const canvas = document.createElement('canvas')
  canvas.width = 80
  canvas.height = 66
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  const problems = []
  let decoded = 0
  for (const name of Object.keys(manifest.clips)) {
    player.play(name, { loop: true })
    const video = player.video
    await waitFor(() => video.error || (video.readyState >= 2 && video.currentTime > 0.06), name + ' stalled')
    if (video.error) throw Error(name + ': ' + video.error.message)
    decoded++
    ctx.clearRect(0, 0, 80, 66)
    ctx.drawImage(video, 0, 0, 80, 66)
    const data = ctx.getImageData(0, 0, 80, 66).data
    let opaque = 0, clear = 0
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 0) clear++
      if (data[i] > 245) opaque++
    }
    if (opaque < 50 || clear < 50) problems.push(name)
  }
  const states = []
  for (const used of [0, 30, 61]) {
    apply({ used, capacity: 100 })
    machine.refreshContextLook()
    states.push(player.name)
  }
  apply({ used: 75, capacity: 100, running: true })
  states.push(player.name)
  apply({ used: 10, capacity: 100, action: 'compaction' })
  states.push(machine.overlay)
  await waitFor(() => !machine.overlay, 'compaction did not finish')
  states.push(player.name)
  const anchor = () => {
    const r = document.getElementById('pet').getBoundingClientRect()
    return [window.screenX + r.left + r.width / 2, window.screenY + r.bottom, innerWidth, innerHeight]
  }
  const beforeOpen = anchor()
  await toggleMenu(true)
  await sleep(300)
  const whileOpen = anchor()
  const editor = panel.element
  const summary = checkRows(editor)
  const invoke = window.__TAURI__.core.invoke
  const buttons = Array.from(editor.querySelectorAll('.acts button'), button => button.textContent)
  editor.querySelector('.acts button').click()
  const linesPage = editor.querySelector('.line-editor')
  const library = await verifyLibrary() && linesPage.offsetHeight > 0 && linesPage.querySelector('select').options.length === 21 &&
    linesPage.querySelector('textarea').value.length > 0 && editor.scrollWidth <= editor.clientWidth + 1
  linesPage.querySelector('[data-do=back]').click()
  editor.querySelector('[aria-label="气泡会话名"]').click()
  editor.querySelector('[aria-label="气泡用量"]').click()
  const bounds = editor.getBoundingClientRect()
  const sliders = editor.querySelectorAll('input[type=range]')
  editor.scrollTop = editor.scrollHeight
  const actions = editor.querySelector('.acts').getBoundingClientRect()
  const controls = sliders.length === 6 && bounds.left >= 0 && bounds.right <= innerWidth &&
    bounds.bottom <= innerHeight && actions.top >= bounds.top && actions.bottom <= bounds.bottom &&
    editor.scrollWidth <= editor.clientWidth + 1
  editor.scrollTop = 0
  sliders[1].value = '0.75'
  sliders[1].dispatchEvent(new Event('input'))
  const updated = document.getElementById('pet').style.opacity === '0.75'
  const selector = editor.querySelector('[data-key=source]')
  selector.querySelector('[data-value=deepseek]').click()
  const selected = selector.querySelector('[aria-pressed=true]')?.textContent === 'DeepSeek'
  editor.querySelector('.acts button.primary').click()
  apply({ used: 10, capacity: 100, action: 'drink' })
  states.push(machine.overlay)
  bubble.show({ text: '干杯！', meter: 10 })
  await sleep(180)
  const afterClose = anchor()
  const privateBubble = !card.textContent.includes('修复窗口布局') && !card.textContent.includes('64.12')
  const lowered = await invoke('topmost', {enabled: false})
  const raised = await invoke('topmost', {enabled: true})
  await invoke('topmost', {enabled: settings.topmost})
  let paused = false, visibleAgain = false
  window.addEventListener('fam-pause', () => { paused = player.isPaused && player.video.paused }, { once: true })
  window.addEventListener('fam-verified-visible', () => { visibleAgain = true }, { once: true })
  await invoke('verify_sleep')
  await waitFor(() => visibleAgain, 'Native hide/show failed')
  // The native window can be visible before WebView2 presents the incoming clip.
  await waitFor(() => !player.isPaused && !player.video.paused, 'Playback did not resume')
  const resumed = !player.isPaused && !player.video.paused
  // 休眠: hidden with the process alive, then woken by a Claude window opening.
  let dozed = false, awake = false
  window.addEventListener('fam-pause', () => { dozed = player.isPaused && player.video.paused }, { once: true })
  window.addEventListener('fam-verified-awake', () => { awake = true }, { once: true })
  await invoke('verify_doze')
  await waitFor(() => awake, 'Sleep did not wake when Claude opened', 400)
  await waitFor(() => !player.isPaused && !player.video.paused, 'Playback did not resume after sleep')
  const woke = dozed && awake && !player.isPaused
  const stationary = beforeOpen.every((v,i) => whileOpen[i] === v && afterClose[i] === v)
  const summaryStayed = checkRows(editor)
  const scoot = await verifyScoot({ machine, interact, apply, samplePair, settings, anchor, toggleMenu, bubble })
  const updates = await verifyUpdates(panel, toggleMenu)
  const ok = updates && library && buttons.join(',') === '台词库,归位,休眠,退出,完成' && !panel.isOpen && scoot.ok && usage && onlyUsage && onlyTitle && summary && summaryStayed && privateBubble && !lowered && raised && paused && resumed && woke &&
    selected && stationary && styled && controls && updated && problems.length === 0 && mask.includes(0) && mask.includes(1) &&
    states.join(',') === 'lean,idle_b2,idle_c3,deal_b,compaction,lean,drink'
  return { ok, styled, controls, updated, selected, stationary, beforeOpen, whileOpen, afterClose, decoded, problems, states, runtime: navigator.userAgent,
    updates, library, usage, onlyUsage, onlyTitle, summary, privateBubble, lowered, raised, paused, resumed, visibleAgain, dozed, awake, woke, scoot, buttons,
    hasTitle: !!snapshot?.title, hasFiveHour: !!snapshot?.fiveHour, hasWeek: !!snapshot?.week,
    used: snapshot?.used, capacity: snapshot?.capacity, running: snapshot?.running }
}

async function verifyUpdates(panel, toggleMenu) {
  const original = window.fetch
  const output = panel.element.querySelector('.updates output')
  try {
    window.fetch = async () => ({ ok: true, json: async () => ({ tag_name: 'v999.0.0' }) })
    window.dispatchEvent(new Event('fam-updates'))
    await waitFor(() => output.textContent.includes('v999.0.0'), 'Tray update check failed')
    if (!panel.isOpen || !output.offsetHeight) return false
    window.fetch = async () => ({ ok: false })
    panel.element.querySelector('.updates button').click()
    await waitFor(() => output.textContent.includes('检查失败'), 'Update error missing')
    return true
  } finally {
    window.fetch = original
    await toggleMenu(false)
  }
}

async function verifyScoot({ machine, interact, apply, samplePair, settings, anchor, toggleMenu, bubble }) {
  settings.sound = false
  settings.bubble = true
  const start = anchor()
  for (const [used, running] of [[60, false], [75, true]]) {
    apply({ used, capacity: 100, running })
    await interact()
    await sleep(120)
    if (machine.overlayClip === 'idle_c1' || anchor()[0] !== start[0]) throw Error('Unexpected scoot')
    machine.clearActions()
  }
  const cross = async () => {
    await interact()
    if (machine.overlayClip !== 'idle_c1') throw Error('Missing scoot clip')
    await sleep(450)
    const during = anchor()[0]
    const talking = bubble.visible
    await waitFor(() => !machine.overlay, 'Scoot timeout', 260)
    return { during, talking, end: anchor() }
  }
  settings.source = 'codex'
  samplePair([{ used: 61, capacity: 100, running: false }, null])
  const left = await cross()
  settings.source = 'deepseek'
  samplePair([null, { percent: 71, running: false }])
  settings.bubble = false
  const right = await cross()
  await interact()
  await sleep(600)
  await toggleMenu(true)
  await sleep(150)
  const stopped = anchor()
  await sleep(300)
  await toggleMenu(false)
  const cancelled = machine.overlayClip !== 'idle_c1' && anchor()[0] === stopped[0] && stopped[0] < start[0]
  await interact()
  await sleep(380)
  apply({ used: 75, capacity: 100, running: true })
  await sleep(150)
  const workingAt = anchor()[0]
  await sleep(300)
  const working = machine.base === 'think' && !machine.overlay && anchor()[0] === workingAt && workingAt < stopped[0]
  const ok = left.talking && !right.talking && cancelled && working &&
    start[0] > left.during && left.during > left.end[0] && left.end[0] < right.during && right.during < right.end[0] &&
    Math.abs(start[0] - right.end[0]) <= 1 && start[1] === left.end[1] && start[1] === right.end[1]
  return { ok, left, right, cancelled, stopped, working }
}
