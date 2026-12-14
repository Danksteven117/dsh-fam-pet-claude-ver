// dsh-fam-pet —— 前端组合根
//
// 职责：DOM、位置/吸附/镜像/透明度、命中区、把「宿主状态事件」接到「动作 + 气泡 + 音效」。
// 行为约定：
//   · 位移² < 9 算点击，否则算拖拽；拖拽 1:1 跟手，松手滑向吸附位
//   · 一律 left/top 像素定位；位置存 localStorage['dshfam-pos']
//   · 页面隐藏时暂停动画、放宽轮询；回到前台立刻补一帧
//
// 模块：
//   core/env.js        常量 / 日志 / 小工具
//   core/settings.js   localStorage 设置与位置
//   core/sfx.js        WebAudio 合成音效
//   shared/protocol.js 前后端共享协议（醉度、设置归一化、金额格式）
//   pet/player.js      双 <video> 交叉淡化播放器
//   pet/machine.js     动作状态机
//   pet/lines.js       台词库（数据在 assets/lines.json）
//   render/hit-test.js 从海报 alpha 生成命中掩码
//   ui/bubble.js       墨水风气泡
//   ui/panel.js        右键设置面板
//   input/drag.js      点击 / 拖拽 / 右键
//   io/state.js        /state 轮询与事件差分

import {
  PREFIX, ASSET_BASE, BASE_WIDTH, STARTUP_DELAY, clamp, pick, log, warn,
} from './core/env.js'
import {
  settings, loadSettings, saveSettings, loadPos, savePos, loadSeen, saveSeen,
} from './core/settings.js'
import { defaultAnchoredPos, snapPosition, resolveAnchoredPos } from './core/position.js'
import { createScoot } from './core/scoot.js'
import { drunkLevel as drunkLevelOf, drunkStage } from './shared/protocol.js'
import { buildHitMask } from './render/hit-test.js'
import { createPlayer } from './pet/player.js'
import { createMachine } from './pet/machine.js'
import { BUILTIN, INTERACT_BY_LEVEL, mergeLines } from './pet/lines.js'
import { createBubble } from './ui/bubble.js'
import { createPanel } from './ui/panel.js'
import { deepseekUsage } from './ui/usage.js'
import { createDrag } from './input/drag.js'
import { createState } from './io/state.js'
import { createSfx } from './core/sfx.js'
import MANIFEST from './pet/manifest.json' with { type: 'json' }

const MARGIN = 14

export function startPet(mountContainer, options) {
  const startOpts = options || {}
  const contextSource = startOpts.contextSource || null
  // 热启用 / 重复挂载：先把上一实例收干净
  if (window.__dshFamPet && typeof window.__dshFamPet.dispose === 'function') {
    try { window.__dshFamPet.dispose() } catch (err) {}
  }
  window.__dshFamPet = { phase: 'boot' }

  loadSettings()
  const seen = loadSeen()

  const canvas = MANIFEST.canvas || { w: 640, h: 558 }
  const assetBase = ASSET_BASE
  const version = MANIFEST.version || '1'

  // ————————————————————— DOM —————————————————————
  const host = document.createElement('div')
  host.id = 'dsh-fam-pet'
  host.style.cssText = [
    'position:fixed', 'left:0', 'top:0',
    'z-index:2147482000', 'pointer-events:none',
    'user-select:none', '-webkit-user-select:none', 'opacity:0',
    'will-change:left,top,opacity', 'transition:opacity .4s ease',
    'filter:drop-shadow(0 10px 18px rgba(0,0,0,.42))',
  ].join(';')

  const stage = document.createElement('div')
  stage.id = 'dsh-fam-pet-stage'
  stage.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;transform-origin:50% 100%'
  host.appendChild(stage)

  const note = document.createElement('div')
  note.style.cssText = 'display:none;position:absolute;left:0;bottom:-18px;width:100%;'
    + 'font:10.5px/1.4 ui-sans-serif,system-ui,sans-serif;color:#ff9ab6;text-align:center'
  host.appendChild(note)

  // 底边柔化：素材在帧底被切平，这里用遮罩化掉那道硬边
  const maskStyle = document.createElement('style')
  maskStyle.id = 'dshfam-mask-style'
  maskStyle.textContent = '#dsh-fam-pet-stage{-webkit-mask-image:linear-gradient(to bottom,#000 90%,transparent 100%);'
    + 'mask-image:linear-gradient(to bottom,#000 90%,transparent 100%)}'
  document.head.appendChild(maskStyle)

  function mount() {
    if (document.getElementById('dsh-fam-pet')) return
    const parent = mountContainer || document.body
    if (parent) parent.appendChild(host)
  }
  if (document.body) mount()
  else document.addEventListener('DOMContentLoaded', mount, { once: true })

  function fail(text) {
    window.__dshFamPet.phase = 'failed'
    window.__dshFamPet.error = text
    note.textContent = text
    note.style.display = 'block'
    host.style.opacity = '1'
    warn(text)
  }

  const pet = { pos: null, anchor: { h: 'right', v: 'bottom' }, rx: 1, ry: 1, flipped: false }
  let running = false

  // ————————————————————— 播放器 / 状态机 —————————————————————
  const player = createPlayer({
    stage: stage,
    manifest: MANIFEST,
    baseUrl: assetBase,
    version: version,
    onEnd: function () { machine.onClipEnd() },
    onFail: function (src) { warn('动画加载失败：' + src) },
  })

  let defaults = BUILTIN
  let overrides = {}
  let lines = mergeLines(defaults)
  let linesRevision = 0
  let refreshing = false
  function updateDialogues(cfg) {
    if (!cfg?.settings || (cfg.linesRevision || 0) < linesRevision) return
    linesRevision = cfg.linesRevision || 0
    overrides = cfg.settings.dialogues || {}
    lines = mergeLines(defaults, overrides)
  }
  function onLinesSaved(event) { updateDialogues(event.detail) }
  window.addEventListener('dshfam-lines-saved', onLinesSaved)
  let lastState = null
  let activeContext = contextSource && typeof contextSource.getSnapshot === 'function'
    ? contextSource.getSnapshot()
    : { sessionId: null, percent: null, usedTokens: null, contextWindow: null }
  log('上下文源 ' + (contextSource ? '已接入' : '未接入')
    + ' · 初始占用 ' + (activeContext.percent === null ? '未知' : activeContext.percent + '%'))

  function contextPercent() {
    return activeContext && Number.isFinite(activeContext.percent) ? activeContext.percent : null
  }

  /** 醉度直接取当前激活会话的上下文使用量（0–100%）。 */
  function drunkPercentNow() {
    const p = contextPercent()
    return p === null ? 0 : p
  }

  function drunkLevel() {
    return drunkLevelOf(drunkPercentNow())
  }

  const machine = createMachine({
    player: player,
    manifest: MANIFEST,
    getDrunkLevel: drunkLevel,
    getContextPercent: contextPercent,
    baseSwitchMinMs: 400,
  })

  let prevCtxSessionId = activeContext && activeContext.sessionId ? activeContext.sessionId : null
  let prevDrunkLevel = drunkLevel()

  const unsubContext = contextSource && typeof contextSource.subscribe === 'function'
    ? contextSource.subscribe(function (next) {
      activeContext = next || { sessionId: null, percent: null, usedTokens: null, contextWindow: null }
      // 醉度与待机动作跟着「激活会话的上下文占用」走，这个数看不到就会以为她卡住了，所以打一行
      log('会话上下文（醉度） ' + (activeContext.percent === null ? '未知' : activeContext.percent + '%')
        + (activeContext.sessionId ? '' : '（无激活会话）'))
      const nextSid = activeContext.sessionId || null
      const nextLevel = drunkLevel()
      const sameSession = !!(nextSid && nextSid === prevCtxSessionId)
      const rose = sameSession && nextLevel > prevDrunkLevel
      prevCtxSessionId = nextSid
      prevDrunkLevel = nextLevel

      if (!running) return
      if (rose) {
        sfx.play('hic')
        const pct = drunkPercentNow()
        const stageLabel = drunkStage(pct).label
        if (nextLevel >= 4) {
          machine.fire('puke', { soul: true, force: true })
          if (settings.bubble) {
            say('blackout', { tag: '呕心吐魂 · ' + pct.toFixed(0) + '%', meter: pct, force: true })
          }
        } else {
          machine.refreshContextLook()
          if (nextLevel >= 2 && settings.bubble) {
            say('drunk', { tag: stageLabel + ' · ' + pct.toFixed(0) + '%', meter: pct })
          }
        }
        return
      }
      machine.refreshContextLook()
    })
    : null

  const sfx = createSfx(function () { return settings })

  // ————————————————————— 尺寸 / 位置 / 吸附 —————————————————————
  function size() {
    return Math.round(BASE_WIDTH * (Number(settings.size) || 1))
  }

  function box() {
    const w = size()
    return { w: w, h: Math.round(w * (canvas.h / canvas.w)) }
  }

  function viewport() {
    return { w: window.innerWidth, h: window.innerHeight }
  }

  function defaultPos() {
    return defaultAnchoredPos(viewport(), box(), MARGIN)
  }

  function clampPos(x, y) {
    const vp = viewport()
    const b = box()
    return {
      x: clamp(x, -b.w * 0.25, vp.w - b.w * 0.75),
      y: clamp(y, -b.h * 0.2, vp.h - b.h * 0.55),
    }
  }

  function applyPosition() {
    if (!pet.pos) return
    host.style.left = Math.round(pet.pos.x) + 'px'
    host.style.top = Math.round(pet.pos.y) + 'px'
  }

  function resolveFlip() {
    const vp = viewport()
    const b = box()
    const cx = (pet.pos ? pet.pos.x : 0) + b.w / 2
    let flip = false
    if (settings.mirror === 'always') flip = true
    else if (settings.mirror === 'auto') flip = cx > vp.w / 2
    if (flip === pet.flipped) return
    pet.flipped = flip
    stage.style.transform = flip ? 'scaleX(-1)' : 'none'
  }

  function applyOpacity() {
    host.style.opacity = String(clamp(Number(settings.opacity) || 1, 0.2, 1))
  }

  function commitPlacement(placed, persist) {
    pet.pos = { x: placed.x, y: placed.y }
    pet.anchor = placed.anchor
    pet.rx = placed.rx
    pet.ry = placed.ry
    applyPosition()
    resolveFlip()
    if (persist) {
      savePos({
        x: pet.pos.x,
        y: pet.pos.y,
        flipped: pet.flipped,
        anchor: pet.anchor,
        rx: pet.rx,
        ry: pet.ry,
      })
    }
  }

  function reflowPosition(persist) {
    const cur = pet.pos
      ? { x: pet.pos.x, y: pet.pos.y, anchor: pet.anchor, rx: pet.rx, ry: pet.ry }
      : null
    const placed = resolveAnchoredPos(cur, viewport(), box(), settings.snapStrength, MARGIN)
    commitPlacement(placed, !!persist)
  }

  function layout() {
    const b = box()
    host.style.width = b.w + 'px'
    host.style.height = b.h + 'px'
    applyPosition()
    resolveFlip()
    applyOpacity()
  }

  /** 松手后吸附：横竖各按「1/4 区 × 吸附强度」判定，记录四边锚点与比例。 */
  function settle() {
    const cur = pet.pos || defaultPos()
    const placed = snapPosition(cur.x, cur.y, viewport(), box(), settings.snapStrength, MARGIN)
    host.style.transition = 'left .2s ease, top .2s ease, opacity .35s ease'
    commitPlacement(placed, true)
  }

  // ————————————————————— 命中区 —————————————————————
  let hitMask = null

  function hitTest(clientX, clientY) {
    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return false
    let nx = (clientX - rect.left) / rect.width
    const ny = (clientY - rect.top) / rect.height
    if (!hitMask) return true
    if (pet.flipped) nx = 1 - nx
    return hitMask.hit(nx, ny)
  }

  // ————————————————————— 台词 —————————————————————
  // 一轮任务里事件很密（每次工具成功都会来一发），所以：
  //   · 气泡被关掉就彻底不出声（动作和音效照旧），别让「关闭」变成摆设；
  //   · 上一条还没到 1.6 秒就先别再换，免得一闪一闪；
  //   · 要紧的（出错、余额、收杯）可以 force 插队，但 force 也有 4 秒底线，
  //     失败连击时不会变成每秒弹一句。
  let lastSayAt = 0
  let lastForceAt = 0

  function say(pool, options) {
    const opts = options || {}
    if (!settings.bubble) return null
    const now = Date.now()
    if (opts.force) {
      if (now - lastForceAt < 4000) return null
    } else if (bubble.visible && now - lastSayAt < 1600) {
      return null
    }
    const list = pickPool(pool)
    if (!list || list.length === 0) return null
    const text = pick(list)
    lastSayAt = now
    if (opts.force) lastForceAt = now
    bubble.show(Object.assign({ text: text }, opts))
    if (opts.sound !== false) sfx.play('pop')
    return text
  }

  function pickPool(name) {
    const level = clamp(drunkLevel(), 0, 4)
    if (name === 'interact') {
      const stagePool = INTERACT_BY_LEVEL[level]
      const stageLines = lines[stagePool] || []
      const extra = level >= 4 ? (lines.interactWasted || []) : []
      // 让当前醉度阶段的台词权重更高，点她时能立刻听出越喝越疯的语气变化
      const merged = [].concat(stageLines, stageLines, extra, lines.interact || [])
      return merged.length ? merged : lines.idle
    }
    if (name === 'idle') {
      if (level >= 4) return [].concat(lines.blackout || [], lines.drunk || [])
      if (level >= 2) return [].concat(lines.drunk || [], lines.idle || [])
    }
    if (name === 'turnEnd' && lines.happy && lines.happy.length && Math.random() < 0.35) {
      return lines.happy
    }
    if ((name === 'toolFail' || name === 'turnInterrupted') && lines.sad && lines.sad.length && Math.random() < 0.3) {
      return lines.sad
    }
    return lines[name] || lines.idle
  }

  function statusTag() {
    const stageLabel = drunkStage(drunkPercentNow()).label
    const percent = contextPercent()
    return percent === null ? stageLabel : stageLabel + ' ' + percent.toFixed(0) + '%'
  }

  function showBill(extraText) {
    if (!settings.bubble) return
    const text = extraText || pick(pickPool('idle')) || '……'
    lastSayAt = Date.now()
    bubble.show({
      text: text,
      tag: statusTag(),
      meter: drunkPercentNow(),
    })
    sfx.play('pop')
  }

  /** 第一次装好时教一次：拖我、右键我。只播一次，记在 localStorage 里。 */
  function teachOnce() {
    if (seen.teachDone || !settings.bubble) return
    seen.teachDone = Date.now()
    saveSeen(seen)
    lastSayAt = Date.now()
    lastForceAt = Date.now()
    bubble.show({
      text: '欢迎误入万魔殿，亲爱的♡ 拖着我就能随便挪；右键点我能调大小、音效和报账；想改我的台词和阈值，去「DSH 设置 → 梵·醺儿」吧？',
      tag: '欢迎光临万魔殿',
    })
    sfx.play('pop')
  }

  // ————————————————————— 气泡 / 面板 —————————————————————
  function anchorRect() {
    const r = host.getBoundingClientRect()
    if (!r.width) return null
    return r
  }

  function usage() {
    const s = lastState
    return [deepseekUsage(s && {
      title: activeContext?.title, today: s.spend?.today, tokens: s.spend?.tokensToday,
      balance: s.balance?.ok ? s.balance.total : null, currency: s.balance?.currency,
      signedOut: s.balance?.signedOut, stale: s.balance?.stale, period: s.period,
    })]
  }
  const bubble = createBubble({
    usage,
    settings: settings,
    anchorRect: anchorRect,
  })

  const panel = createPanel({
    usage,
    getSettings: function () { return settings },
    onChange: function (patch) { applySettings(patch) },
    onAction: function (action) {
      if (action === 'bill') showBill()
      else if (action === 'resetPosition') resetPosition()
    },
    anchorRect: anchorRect,
  })

  function applySettings(patch) {
    const sizeChanged = !!(patch && patch.size !== undefined)
    Object.assign(settings, patch)
    saveSettings()
    if (sizeChanged) {
      stopScoot(true)
      host.style.transition = 'opacity .35s ease'
    }
    layout()
    if (sizeChanged) reflowPosition(true)
    panel.sync()
    if (bubble.visible) bubble.follow()
    if (patch && ('bubblePersist' in patch || 'bubbleDwell' in patch)) bubble.retime()
    if (!settings.bubble) bubble.hide()
  }

  function resetPosition() {
    stopScoot(true)
    host.style.transition = 'left .22s ease, top .22s ease, opacity .35s ease'
    commitPlacement(defaultPos(), true)
    if (bubble.visible) bubble.follow()
    if (panel.isOpen) panel.place()
  }

  // ————————————————————— 交互 —————————————————————
  let scootRaf = 0
  function stopScoot(restoreTransform) {
    if (scootRaf) {
      cancelAnimationFrame(scootRaf)
      scootRaf = 0
    }
    if (restoreTransform) {
      stage.style.transform = pet.flipped ? 'scaleX(-1)' : 'none'
    }
  }

  /** >60% 待机点击：一拱一拱慢吞吞地从一侧蠕动到另一侧，气泡顺滑跟随。返回移动耗时 ms。 */
  function scootAcrossScreen() {
    stopScoot(true)
    const vp = viewport()
    const b = box()
    const cur = pet.pos || defaultPos()
    const startX = cur.x
    const startY = cur.y
    const onRight = startX + b.w / 2 >= vp.w / 2
    const nextH = onRight ? 'left' : 'right'
    const targetPlaced = resolveAnchoredPos(
      { x: startX, y: startY, anchor: { h: nextH, v: pet.anchor ? pet.anchor.v : 'bottom' }, rx: nextH === 'left' ? 0 : 1, ry: pet.ry },
      vp, b, settings.snapStrength, MARGIN
    )
    const targetX = targetPlaced.x
    const motion = createScoot(targetX - startX)
    const t0 = performance.now()

    host.style.transition = 'opacity .35s ease'

    function step(now) {
      scootRaf = 0
      if (!running || (drag && drag.isDragging())) {
        stopScoot(true)
        return
      }
      const { progress, transform, done } = motion.frame(now - t0)
      pet.pos = { x: startX + (targetX - startX) * progress, y: startY }
      applyPosition()
      stage.style.transform = transform

      if (bubble.visible) bubble.follow()

      if (!done) {
        scootRaf = requestAnimationFrame(step)
      } else {
        commitPlacement(targetPlaced, true)
        stage.style.transform = pet.flipped ? 'scaleX(-1)' : 'none'
        if (bubble.visible) bubble.follow()
      }
    }

    scootRaf = requestAnimationFrame(step)
    return motion.duration
  }

  function showInteractBubble() {
    if (!settings.bubble) return
    showBill(pick(pickPool('interact')))
  }

  let lastClickAt = 0
  function onClick() {
    const now = Date.now()
    if (now - lastClickAt < 260) return
    lastClickAt = now
    ensureAudio()
    const ctxPct = contextPercent()
    if (machine.base === 'idle' && settings.scoot !== false && ctxPct !== null && ctxPct > 60) {
      // >60% 待机点击：触发 Standby_C01 并慢吞吞蠕动到屏幕另一侧
      const moveMs = scootAcrossScreen()
      machine.fire('interact', { force: true, durationMs: moveMs + 120 })
      showInteractBubble()
      // 蠕动用掉大半气泡时长：延长到落地后还能读 2 秒多
      bubble.extend(moveMs + 2500)
      return
    }
    if (!settings.bubble) {
      // 关掉气泡后，点她只“演”不“说”：随机一个小动作 + 碰杯声
      const acts = ['interact', 'cheer', 'drink', 'victory', 'bow']
      machine.fire(acts[Math.floor(Math.random() * acts.length)])
      return
    }
    // 用户主动点她：第一下就直接出对应醉度台词 + 峰/谷价标签 + 进度条与账单
    machine.fire('interact')
    showInteractBubble()
  }

  function ensureAudio() { sfx.play('clink') }

  const drag = createDrag({
    hitTest: hitTest,
    pet: pet,
    host: host,
    clampPos: clampPos,
    applyPosition: applyPosition,
    settle: settle,
    followBubble: function () { bubble.follow() },
    refreshBubble: function () { if (bubble.visible) bubble.follow() },
    onClick: onClick,
    openPanel: function () { panel.show() },
    closePanel: function () { panel.close() },
    panelIsOpen: function () { return panel.isOpen },
    insidePanel: function (t) { return panel.contains(t) },
    isRunning: function () { return running },
  })

  // ————————————————————— 宿主事件 → 动作 / 台词 —————————————————————
  let lastBillAt = 0
  let lastThinkSayAt = 0
  let lastChatAt = Date.now()

  // Keep polling while the desktop owns the character. Pause the existing
  // player and input handlers rather than creating a second set on resume.
  let desktopActive = null
  let lastDesktopAt = 0
  function setDesktopActive(active) {
    if (active) lastDesktopAt = Date.now()
    if (active === desktopActive) return
    desktopActive = active
    running = !active
    host.style.display = active ? 'none' : ''
    window.__dshFamPet.phase = active ? 'desktop' : 'running'
    if (active) {
      drag.cancelDrag()
      stopScoot(true)
      panel.close()
      bubble.hide()
      machine.clearActions()
      player.pause()
      return
    }
    layout()
    reflowPosition(false)
    lastChatAt = Date.now()
    machine.setBase(lastState?.work?.mode && lastState.work.mode !== 'idle' ? 'think' : 'idle')
    machine.start()
    if (document.hidden) player.pause()
    else if (player.isPaused) player.resume()
  }

  const state = createState({
    contextPercent,
    contextTitle: () => activeContext?.title,
    contextSession: () => (activeContext && activeContext.sessionId) || '',
    onState: function (s) {
      lastState = s
      if (linesRevision && s.linesRevision > linesRevision && !refreshing) {
        refreshing = true
        state.loadConfig().then(updateDialogues).finally(() => { refreshing = false })
      }
      setDesktopActive(s.desktopActive === true)
      if (panel.isOpen) panel.refreshUsage()
      if (bubble.visible) bubble.follow()
      if (running) machine.setBase(s.work && s.work.mode === 'idle' ? 'idle' : 'think')
    },
    onUnavailable: function () {
      if (Date.now() - lastDesktopAt > 7000) setDesktopActive(false)
    },
    onEvent: onHostEvent,
  })

  function onHostEvent(type, payload) {
    if (!running) return
    const now = Date.now()

    if (type === 'work') {
      const nextMode = payload.mode === 'idle' ? 'idle' : 'think'
      machine.setBase(nextMode)
      // 从空闲切进思考（开始洗酒杯）时偶尔丢一句挑衅/催选杯的台词
      if (nextMode === 'think' && payload.prev === 'idle' && now - lastThinkSayAt > 45000 && Math.random() < 0.35) {
        if (say('think', { tag: '洗酒杯中' })) lastThinkSayAt = now
      }
      return
    }

    if (type === 'toolOk') {
      machine.fire('victory')
      // 工具成功太多，气泡只偶尔冒一句，别刷屏
      if (Math.random() < 0.18) say('toolSuccess')
      return
    }

    if (type === 'toolFail') {
      machine.fire('puke')
      say('toolFail', { tag: '酒诡失手', force: true })
      return
    }

    if (type === 'error') {
      machine.fire('puke')
      say('error', { tag: '烈酒炸杯', force: true })
      return
    }

    if (type === 'compaction') {
      // 如果明确知道当前激活会话，忽略后台子会话的压缩事件
      const activeSid = activeContext && activeContext.sessionId
      if (activeSid && payload && payload.sessionId && payload.sessionId !== activeSid) return
      machine.fire('compaction')
      say('compaction', { tag: '上下文压缩', force: true })
      return
    }

    if (type === 'turnEnd') {
      const kind = String((payload && payload.kind) || 'completed')
      if (kind.indexOf('interrupt') !== -1 || kind.indexOf('abort') !== -1 || kind.indexOf('error') !== -1) {
        machine.fire('interrupt')
        say('turnInterrupted', { tag: '扫兴打断', force: true })
      } else {
        machine.fire('cheer')
        say('turnEnd', { tag: '干杯收局', force: true })
      }
      return
    }

    if (type === 'topUp') {
      machine.fire('cheer')
      say('credited', { tag: '硬币到账', meter: drunkPercentNow(), force: true })
      return
    }

    if (type === 'lowBalance') {
      if (seen.lowBalanceAt) return
      seen.lowBalanceAt = now
      saveSeen(seen)
      machine.fire('interrupt')
      say('lowBalance', { tag: '余额见底', force: true })
      return
    }

    if (type === 'balanceRecovered') {
      delete seen.lowBalanceAt
      saveSeen(seen)
      return
    }

    if (type === 'period') {
      const isPeak = payload.period === 'peak'
      say(isPeak ? 'peakTime' : 'valleyTime', {
        tag: isPeak ? '峰价 · 贵酒' : '谷价 · 畅饮',
        force: true,
      })
      return
    }

    if (type === 'spend') {
      // 每喝一口：动作 + 声音；单次大额烧 token 触发烈酒上头动作；报账气泡有节流
      if (payload.deltaTokens > 120) {
        if (machine.fire('drink', { heavy: payload.deltaTokens >= 50000 })) sfx.play('clink')
      }
      if (now - lastBillAt > 30000 && settings.bubble) {
        lastBillAt = now
        showBill()
      }
      return
    }

    if (type === 'drunkUp') {
      // 醉度已切换为跟随激活会话的上下文使用量，由 contextSource 订阅实时触发，这里不再按当日累计 token 触发
      return
    }
  }

  // ————————————————————— 闲时闲聊 —————————————————————
  const chatTimer = setInterval(function () {
    if (!running || !settings.bubble || panel.isOpen) return
    const minutes = Number(settings.idleChatterMinutes) || 0
    const chance = Number(settings.idleChatterChance)
    if (minutes <= 0) return
    const gap = minutes * 60000
    if (Date.now() - lastChatAt < gap) return
    if (Math.random() > (Number.isFinite(chance) ? chance : 0.5)) return
    lastChatAt = Date.now()
    if (bubble.visible) return
    const lv = drunkLevel()
    say(lv >= 4 ? 'blackout' : lv >= 2 ? 'drunk' : 'idle')
  }, 30000)

  // ————————————————————— 视口 / 可见性 —————————————————————
  let resizeRaf = 0
  let resizeSaveTimer = 0
  function onResize() {
    if (!running) return
    if (!resizeRaf) {
      resizeRaf = requestAnimationFrame(function () {
        resizeRaf = 0
        if (!running) return
        stopScoot(true)
        host.style.transition = 'opacity .35s ease'
        layout()
        reflowPosition(false)
        if (bubble.visible) bubble.follow()
        if (panel.isOpen) panel.place()
      })
    }
    clearTimeout(resizeSaveTimer)
    resizeSaveTimer = setTimeout(function () {
      resizeSaveTimer = 0
      if (!running) return
      reflowPosition(true)
    }, 220)
  }
  window.addEventListener('resize', onResize)

  function onVisibility() {
    if (document.hidden) {
      drag.cancelDrag()
      player.pause()
      state.setIntervalMs(5000)
    } else {
      if (running) player.resume()
      state.setIntervalMs(1000)
      state.poll()
    }
  }
  document.addEventListener('visibilitychange', onVisibility)

  // ————————————————————— 开屏 —————————————————————
  let startupTimer = 0
  let bootReflowRaf = 0

  function boot() {
    try {
      const stored = loadPos()
      const placed = resolveAnchoredPos(stored, viewport(), box(), settings.snapStrength, MARGIN)
      layout()
      commitPlacement(placed, !stored || !stored.anchor)
      // Don't briefly show a second pet before the first presence check.
      host.style.display = 'none'
      state.start()
      // 窗口刚打开/恢复最大化时视口尺寸可能延后一帧才稳定，补一次贴边重排
      bootReflowRaf = requestAnimationFrame(function () {
        bootReflowRaf = 0
        if (!running) return
        layout()
        reflowPosition(false)
      })
      // 命中区：从海报 alpha 生成
      buildHitMask(assetBase + (MANIFEST.poster || 'poster.png') + '?v=' + version).then(function (mask) {
        hitMask = mask
        log('命中区就绪', mask.cols + 'x' + mask.rows, '覆盖率', mask.coverage && mask.coverage.toFixed(2))
      })
      // 台词库：静态资源，改完刷新即可生效
      state.loadLines().then(function (remote) {
        if (remote && typeof remote === 'object') {
          defaults = mergeLines(BUILTIN, remote)
          lines = mergeLines(defaults, overrides)
          log('台词库已更新', Object.keys(remote).length + ' 池')
        }
      })
      // 宿主设置（台词库覆盖、阈值）与开屏打招呼
      state.loadConfig().then(function (cfg) {
        if (cfg && cfg.settings) {
          updateDialogues(cfg)
          if (Number.isFinite(Number(cfg.settings.idleChatterMinutes))) {
            settings.idleChatterMinutes = Number(cfg.settings.idleChatterMinutes)
          }
          if (Number.isFinite(Number(cfg.settings.idleChatterChance))) {
            settings.idleChatterChance = Number(cfg.settings.idleChatterChance)
          }
        }
      })
      startupTimer = setTimeout(function () {
        if (!running) return
        // 正在干活时不用鞠躬打招呼，她忙得过来才理你
        const busy = lastState && lastState.work && lastState.work.mode !== 'idle'
        if (busy) return
        machine.fire('bow')
        teachOnce()
      }, STARTUP_DELAY)
      log('启动完成 ·', Object.keys(MANIFEST.clips).length, '段动作 · 尺寸', settings.size)
    } catch (err) {
      fail('桌宠加载失败：' + String((err && err.message) || err))
    }
  }

  function dispose() {
    running = false
    window.__dshFamPet.phase = 'disposed'
    if (startupTimer) clearTimeout(startupTimer)
    if (bootReflowRaf) cancelAnimationFrame(bootReflowRaf)
    if (resizeRaf) cancelAnimationFrame(resizeRaf)
    if (resizeSaveTimer) clearTimeout(resizeSaveTimer)
    stopScoot(true)
    clearInterval(chatTimer)
    if (typeof unsubContext === 'function') {
      try { unsubContext() } catch (err) {}
    }
    try { state.dispose() } catch (err) {}
    try { drag.dispose() } catch (err) {}
    try { panel.dispose() } catch (err) {}
    try { bubble.dispose() } catch (err) {}
    try { machine.dispose() } catch (err) {}
    try { player.dispose() } catch (err) {}
    try { sfx.dispose() } catch (err) {}
    window.removeEventListener('resize', onResize)
    window.removeEventListener('dshfam-lines-saved', onLinesSaved)
    document.removeEventListener('visibilitychange', onVisibility)
    if (maskStyle.parentNode) maskStyle.parentNode.removeChild(maskStyle)
    if (host.parentNode) host.parentNode.removeChild(host)
  }

  // 调试/验收用的把手
  window.__dshFamPet = {
    phase: 'booting',
    clips: Object.keys(MANIFEST.clips),
    play: function (name) { return machine.fire(name) },
    showBill: showBill,
    say: say,
    openPanel: function () { panel.show() },
    closePanel: function () { panel.close() },
    resetPosition: resetPosition,
    get settings() { return settings },
    setSettings: function (patch) { applySettings(patch || {}) },
    get machine() {
      return { base: machine.base, overlay: machine.overlay, queued: machine.queued, clip: player.name }
    },
    get position() { return pet.pos && { x: pet.pos.x, y: pet.pos.y, flipped: pet.flipped, anchor: pet.anchor, rx: pet.rx, ry: pet.ry } },
    get hitMask() { return hitMask && { cols: hitMask.cols, rows: hitMask.rows, coverage: hitMask.coverage } },
    hitTest: hitTest,
    get lastState() { return lastState },
    get context() { return activeContext },
    get drunk() {
      const p = drunkPercentNow()
      const st = drunkStage(p)
      return { percent: p, level: drunkLevel(), stage: st.id, stageLabel: st.label, source: 'active-session-context' }
    },
    get lines() { return lines },
    dispose: dispose,
  }

  boot()
  return dispose
}
