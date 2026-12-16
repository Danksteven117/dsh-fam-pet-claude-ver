// dsh-fam-pet —— 右键设置面板
//
// 只放「想马上调一下」的显示项：大小、透明度、气泡、吸附、镜像、音效。
// 余额阈值、闲时搭话、台词库这些低频项在 DSH 设置页里（ui/settings-page.js）。
//
// 面板本身是 fixed 定位的小卡片，贴着桌宠左右两侧弹；点在面板上不算拖拽（drag.js 会问 contains）。

import { clamp } from '../core/env.js'
import { createUsage, USAGE_CSS } from './usage.js'

const STYLE_ID = 'dshfam-panel-style'

export const PANEL_CSS = USAGE_CSS('#dshfam-panel') + `
#dshfam-panel{position:fixed;z-index:2147482010;width:236px;
  font:12px/1.45 ui-sans-serif,system-ui,"PingFang SC","Microsoft YaHei",sans-serif;
  color:#ecd9e6;background:linear-gradient(180deg,#2b1d33,#1a1120);
  border:2px solid #f0a2c0;border-radius:14px;
  box-shadow:0 4px 0 rgba(0,0,0,.5),0 16px 32px rgba(0,0,0,.45);
  padding:10px 12px 11px;overflow:auto;max-height:min(72vh,520px);
  color-scheme:dark;scrollbar-width:thin;scrollbar-color:#7d3f5c transparent}
#dshfam-panel::-webkit-scrollbar{width:10px}
#dshfam-panel::-webkit-scrollbar-track{background:transparent}
#dshfam-panel::-webkit-scrollbar-thumb{background:#6f3b55;border-radius:999px;
  border:2px solid transparent;background-clip:content-box}
#dshfam-panel::-webkit-scrollbar-thumb:hover{background:#a9507a;background-clip:content-box}
#dshfam-panel h4{margin:0 0 8px;font-size:12px;font-weight:700;color:#ffd3e4;
  display:flex;align-items:center;justify-content:space-between}
#dshfam-panel h4 em{font-style:normal;font-size:9.5px;color:#a9829a;font-weight:400}
#dshfam-panel .row{display:flex;align-items:center;gap:8px;margin:7px 0}
#dshfam-panel .row>label{flex:0 0 62px;color:#c9a7bb;font-size:11px}
#dshfam-panel .row>input[type=range]{flex:1;min-width:0;accent-color:#ff6f9e;height:16px}
#dshfam-panel .row>output{flex:0 0 38px;text-align:right;font:10.5px/1 ui-monospace,monospace;color:#ff9ec0}
#dshfam-panel .seg{display:flex;flex:1;gap:3px}
#dshfam-panel .seg button{flex:1;padding:3px 0;font-size:10.5px;cursor:pointer;
  background:#3a2438;color:#d8b9c9;border:1px solid #6b3f57;border-radius:6px}
#dshfam-panel .seg button[data-on="1"]{background:#8d2b52;color:#fff3f8;border-color:#f0a2c0}
#dshfam-panel .acts{display:flex;gap:6px;margin-top:10px}
#dshfam-panel .acts button{flex:1;padding:5px 0;font-size:11px;cursor:pointer;border-radius:7px;
  background:#3a2438;color:#eccfe0;border:1px solid #6b3f57}
#dshfam-panel .acts button:hover{background:#4b2c46}
#dshfam-panel .acts button.primary{background:#8d2b52;border-color:#f0a2c0;color:#fff3f8}
#dshfam-panel .switch{position:relative;flex:0 0 auto;box-sizing:border-box;
  width:44px;height:24px;margin-left:auto;cursor:pointer}
#dshfam-panel .switch input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
#dshfam-panel .switch .track{position:absolute;inset:0;border-radius:999px;
  background:#3a3243;box-shadow:inset 0 0 0 1px rgba(255,255,255,.08);transition:background .18s ease}
#dshfam-panel .switch .knob{position:absolute;top:3px;left:3px;width:18px;height:18px;border-radius:50%;
  background:#9a91a4;box-shadow:0 1px 2px rgba(0,0,0,.45);
  transition:left .18s ease,background .18s ease}
#dshfam-panel .switch input:checked ~ .track{background:#ff6f9e}
#dshfam-panel .switch input:checked ~ .knob{left:calc(100% - 21px);background:#fff}
#dshfam-panel .switch input:focus-visible ~ .track{outline:1px solid #ff9ec0;outline-offset:2px}
#dshfam-panel .row[data-disabled="1"]{opacity:.42}
#dshfam-panel .row[data-disabled="1"] input[type=range]{cursor:not-allowed}
#dshfam-panel .hint{font-size:11px;color:#b9a0ae;line-height:1.45;margin-top:8px}
#dshfam-panel .hint b{color:#ffc4da;font-weight:700}
#dshfam-panel button:focus-visible,#dshfam-panel input:focus-visible{
  outline:1px solid #ff9ec0;outline-offset:1px}
`

function ensureStyle() {
  if (document.getElementById(STYLE_ID)) return
  const el = document.createElement('style')
  el.id = STYLE_ID
  el.textContent = PANEL_CSS
  document.head.appendChild(el)
}

function el(tag, css, props) {
  const node = document.createElement(tag)
  if (css) node.style.cssText = css
  if (props) Object.assign(node, props)
  return node
}

export function createPanel(opts) {
  const getSettings = opts.getSettings
  const onChange = opts.onChange
  const onAction = opts.onAction
  const anchorRect = opts.anchorRect
  const mirrorText = opts.mirrorText || { auto: '自动', always: '总是', never: '从不' }

  ensureStyle()

  const root = el('div', null)
  root.id = 'dshfam-panel'
  root.style.display = 'none'

  const title = el('h4', null)
  title.textContent = '梵·醺儿'
  const titleNote = el('em', null)
  titleNote.textContent = opts.titleNote || '万魔殿吧台'
  title.appendChild(titleNote)
  root.appendChild(title)
  root.setAttribute('role', 'dialog')
  root.setAttribute('aria-label', '梵·醺儿设置')

  const renderUsage = opts.usage && createUsage(root, 'panel', opts.onUsageAction)
  function refreshUsage() {
    if (renderUsage) renderUsage(opts.usage())
  }
  const controls = {}

  function slider(key, label, min, max, step, format) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const input = el('input')
    input.type = 'range'
    input.setAttribute('aria-label', label)
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    const out = el('output')
    input.addEventListener('input', function () {
      const v = Number(input.value)
      out.value = format ? format(v) : String(v)
      onChange({ [key]: v })
    })
    row.appendChild(lab)
    row.appendChild(input)
    row.appendChild(out)
    root.appendChild(row)
    controls[key] = { input, out, format, row }
    return row
  }

  function toggle(key, label) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const wrap = el('label', null)
    wrap.className = 'switch'
    const input = el('input')
    input.type = 'checkbox'
    input.setAttribute('aria-label', label)
    input.addEventListener('change', function () {
      onChange({ [key]: !!input.checked })
      sync()
    })
    const track = el('span', null)
    track.className = 'track'
    const knob = el('span', null)
    knob.className = 'knob'
    wrap.appendChild(input)
    wrap.appendChild(track)
    wrap.appendChild(knob)
    row.appendChild(lab)
    row.appendChild(wrap)
    root.appendChild(row)
    controls[key] = { input }
    return row
  }

  function segmented(key, label, options, names = mirrorText) {
    const row = el('div', '')
    row.className = 'row'
    const lab = el('label', null)
    lab.textContent = label
    const seg = el('div', '')
    seg.className = 'seg'
    seg.dataset.key = key
    const buttons = {}
    for (const value of options) {
      const b = el('button')
      b.type = 'button'
      b.textContent = names[value] || value
      b.dataset.value = value
      b.addEventListener('click', function () { onChange({ [key]: value }); sync() })
      seg.appendChild(b)
      buttons[value] = b
    }
    row.appendChild(lab)
    row.appendChild(seg)
    root.appendChild(row)
    controls[key] = { buttons }
    return row
  }

  if (opts.sourceLabels) segmented('source', '状态跟随', Object.keys(opts.sourceLabels), opts.sourceLabels)
  slider('size', '大小', 0.5, 2.2, 0.05, function (v) { return Math.round(v * 100) + '%' })
  slider('opacity', '透明度', 0.25, 1, 0.05, function (v) { return Math.round(v * 100) + '%' })
  slider('bubbleScale', '气泡大小', 50, 200, 5, function (v) { return v + '%' })
  slider('bubbleDwell', '气泡驻留', 0, 20, 1, function (v) { return v === 0 ? '自动' : v + 's' })
  slider('snapStrength', '吸附强度', 0, 200, 10, function (v) { return v === 0 ? '关' : v + '%' })
  slider('volume', '音量', 0, 1, 0.05, function (v) { return Math.round(v * 100) + '%' })
  toggle('bubble', '显示气泡')
  if (opts.usage) {
    toggle('bubbleTitle', '气泡会话名')
    toggle('bubbleUsage', '气泡用量')
  }
  toggle('bubblePersist', '常驻气泡')
  toggle('sound', '音效')
  toggle('scoot', '移动彩蛋')
  if (opts.desktop) {
    toggle('topmost', '始终置顶')
    toggle('claudeOnly', '仅随 Claude 显示')
    toggle('quotaDrunk', '醉度按 5 小时额度')
    if (opts.contextLabels) segmented('context', '上下文窗口', opts.contextOrder || Object.keys(opts.contextLabels), opts.contextLabels)
    toggle('autostart', '开机自启')
  }
  // 「常驻气泡」与「气泡驻留时长」互斥：常驻开着时滑杆禁用，关掉恢复
  function syncDwellLock() {
    const dwell = controls.bubbleDwell
    const persist = controls.bubblePersist
    if (!dwell || !persist) return
    const locked = !!persist.input.checked
    dwell.input.disabled = locked
    dwell.row.dataset.disabled = locked ? '1' : '0'
    dwell.out.value = locked ? '常驻' : dwell.format(Number(dwell.input.value))
  }
  if (controls.bubblePersist && controls.bubbleDwell) {
    controls.bubblePersist.input.addEventListener('change', syncDwellLock)
    syncDwellLock()
  }

  segmented('mirror', '镜像', ['auto', 'always', 'never'])

  const acts = el('div', '')
  acts.className = 'acts'
  if (opts.onLines) {
    const edit = el('button')
    edit.type = 'button'
    edit.textContent = '台词库'
    edit.addEventListener('click', opts.onLines)
    acts.appendChild(edit)
  }
  if (!opts.desktop) {
    const bBill = el('button')
    bBill.type = 'button'
    bBill.textContent = '报账'
    bBill.addEventListener('click', function () { onAction('bill') })
    acts.appendChild(bBill)
  }
  const bResetPos = el('button')
  bResetPos.type = 'button'
  bResetPos.textContent = '归位'
  bResetPos.addEventListener('click', function () { onAction('resetPosition') })
  const bDone = el('button')
  bDone.type = 'button'
  bDone.className = 'primary'
  bDone.textContent = '完成'
  bDone.addEventListener('click', function () { close() })
  acts.appendChild(bResetPos)
  if (opts.desktop && opts.onSleep) {
    const doze = el('button')
    doze.type = 'button'
    doze.textContent = '休眠'
    doze.title = '藏到托盘，打开 Claude 时自动出现'
    doze.addEventListener('click', function () { close(); opts.onSleep() })
    acts.appendChild(doze)
  }
  if (opts.onExit) {
    const exit = el('button')
    exit.type = 'button'
    exit.textContent = '退出'
    exit.addEventListener('click', opts.onExit)
    acts.appendChild(exit)
  }
  acts.appendChild(bDone)
  root.appendChild(acts)

  const hint = el('div', '')
  hint.className = 'hint'
  if (opts.hint) hint.textContent = opts.hint
  else hint.innerHTML = '余额阈值、闲时搭话和台词库在 <b>DSH 设置 → 梵·醺儿</b> 里调哦，亲爱的。'
  root.appendChild(hint)

  function sync() {
    refreshUsage()
    const s = getSettings()
    for (const key of ['size', 'opacity', 'bubbleScale', 'bubbleDwell', 'snapStrength', 'volume']) {
      const c = controls[key]
      if (!c) continue
      c.input.value = String(s[key])
      c.out.value = c.format ? c.format(Number(s[key])) : String(s[key])
    }
    for (const key of ['bubble', 'bubbleTitle', 'bubbleUsage', 'bubblePersist', 'sound', 'scoot', 'topmost', 'claudeOnly', 'quotaDrunk', 'autostart']) {
      const c = controls[key]
      if (!c) continue
      c.input.checked = !!s[key]
    }
    syncDwellLock()
    for (const key of ['mirror', 'source', 'context']) {
      const seg = controls[key]
      if (!seg) continue
      for (const value of Object.keys(seg.buttons)) {
        seg.buttons[value].dataset.on = s[key] === value ? '1' : '0'
        seg.buttons[value].setAttribute('aria-pressed', String(s[key] === value))
      }
    }
  }

  let open = false

  function place() {
    const rect = anchorRect()
    if (!rect) return
    const box = root.getBoundingClientRect()
    const gap = 14
    let left = rect.right + gap
    if (left + box.width > window.innerWidth - 8) left = rect.left - gap - box.width
    left = clamp(left, 8, Math.max(8, window.innerWidth - box.width - 8))
    let top = rect.top + rect.height / 2 - box.height / 2
    top = clamp(top, 8, Math.max(8, window.innerHeight - box.height - 8))
    root.style.left = Math.round(left) + 'px'
    root.style.top = Math.round(top) + 'px'
  }

  function show() {
    if (!root.parentNode) (document.body || document.documentElement).appendChild(root)
    root.style.display = 'block'
    open = true
    sync()
    place()
  }

  function close() {
    const wasOpen = open
    open = false
    root.style.display = 'none'
    if (wasOpen && opts.onClose) opts.onClose()
  }

  function togglePanel() {
    if (open) close()
    else show()
  }

  function contains(target) {
    return !!(root && target && root.contains(target))
  }

  function dispose() {
    if (root.parentNode) root.parentNode.removeChild(root)
  }

  return {
    show,
    close,
    toggle: togglePanel,
    contains,
    sync,
    refreshUsage,
    place,
    dispose,
    setTitleNote(text) { titleNote.textContent = text },
    get element() { return root },
    get isOpen() { return open },
  }
}
