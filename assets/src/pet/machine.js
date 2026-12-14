// dsh-fam-pet —— 动作状态机
//
// 模型：
//   · base：底层循环动作
//       - idle：严格按 DSH 激活会话的上下文使用量（%）切换，不乱切待机：
//           · < 30%（或未知） → lean    (FemmeSoule_Standby_B01)
//           · 30%–60%        → idle_b2 (FemmeSoule_Standby_B02)
//           · > 60%          → idle_c3 (FemmeSoule_Standby_C03)
//       - think：思考动态（低醉度 <30% 用 deal = Result_A2，高醉度 >=30% 用 deal_b = Result_B2）
//   · overlay：一次性动作（上下文压缩呕吐、出错呕吐、扫兴、欢呼、举杯、喝酒、邀杯互动、迎宾），播完回到 base
//       - compaction：随机播 Puke_01（puke）或 Puke_02（puke_b）
//       - 其余事件动作随醉度（0..4）按 Stage A → B → C 逐渐疯狂
//   · queue：overlay 正在播时来的新请求，按优先级排队（最多 3 条，同级只留一条）
//
// 优先级：compaction(110) > puke(100) > interrupt(85) > victory(80) > cheer(70) > drink(60) > interact(55) > bow(50)

const PRIORITY = {
  compaction: 110,
  puke: 100,
  interrupt: 85,
  victory: 80,
  cheer: 70,
  drink: 60,
  interact: 55,
  bow: 50,
}

// 同一动作的最小间隔，避免工具连挂/连成或单次 prune 多条工具结果时一直抽风。
const COOLDOWN = {
  compaction: 4000,
  puke: 14000,
  interrupt: 6000,
  victory: 10000,
  cheer: 9000,
  drink: 5500,
  interact: 1400,
  bow: 3000,
}

// —— 一次性事件动作池：每个位置按醉度 0..4 对应最贴合的 A/B/C GIF ——
const OVERLAY_POOLS = {
  // 上下文压缩：固定在 Puke_01 (puke) 与 Puke_02 (puke_b) 之间随机
  compaction: [
    ['puke', 'puke_b'],
    ['puke', 'puke_b'],
    ['puke', 'puke_b'],
    ['puke', 'puke_b'],
    ['puke', 'puke_b'],
  ],
  bow: [
    ['bow'],
    ['bow'],
    ['proposal_b', 'bow'],
    ['proposal_b', 'cheer_b'],
    ['cheer_c1', 'proposal_c'],
  ],
  interact: [
    ['proposal_a', 'accepted_a'],
    ['proposal_b', 'accepted_b'],
    ['victory', 'accepted_b', 'proposal_b'],
    ['proposal_c', 'accepted_c', 'victory_c'],
    ['proposal_c', 'accepted_c', 'cheer_c1', 'victory_c'],
  ],
  drink: [
    ['drink'],
    ['drink_a2', 'drink'],
    ['drink_b1', 'drink_b2'],
    ['drink_b2', 'drink_c1'],
    ['drink_c2', 'drink_c1'],
  ],
  cheer: [
    ['cheer'],
    ['cheer'],
    ['cheer_b'],
    ['cheer_c2', 'cheer_b'],
    ['cheer_c1', 'cheer_c2'],
  ],
  victory: [
    ['accepted_a'],
    ['accepted_b', 'victory'],
    ['victory', 'accepted_b'],
    ['victory_c', 'accepted_c'],
    ['victory_c', 'accepted_c'],
  ],
  interrupt: [
    ['cower_a'],
    ['cower_a'],
    ['cower_b'],
    ['puke_hold', 'cower_b'],
    ['puke_b', 'puke_hold'],
  ],
  puke: [
    ['puke', 'puke_hold'],
    ['puke_hold', 'puke'],
    ['puke_b', 'puke'],
    ['puke_c', 'puke_b'],
    ['puke_soul', 'puke_c'],
  ],
}

function clampLevel(level) {
  const n = Number(level) || 0
  return n < 0 ? 0 : n > 4 ? 4 : Math.floor(n)
}

/** 根据激活会话上下文使用量（%）决定待机片段：
 *  < 30 → Standby_B01 (lean)
 *  30..60 → Standby_B02 (idle_b2)
 *  > 60 → Standby_C03 (idle_c3)
 *  未知按 < 30 处理（新会话、还没拿到会话时都算「没什么上下文」）。
 */
export function idleClipForContext(percent) {
  const p = Number(percent)
  if (!Number.isFinite(p) || p < 30) return 'lean'
  if (p <= 60) return 'idle_b2'
  return 'idle_c3'
}

/**
 * 从 sessions.list 的快照里挑出「现在这个会话」。
 *   1. 主视图正在展示的会话（retainedBy.mainView > 0）优先——用户正在看的那一个；
 *   2. 没有主视图会话时，跳过带 parentSessionId 的子代理会话，在其余会话里
 *      「正在跑的优先，否则取 updatedAt 最新的」。
 * 纯函数，方便单测。
 */
export function pickActiveSessionId(snapshot) {
  const ids = (snapshot && snapshot.ids) || []
  const byId = (snapshot && snapshot.byId) || {}
  const rows = []
  for (const id of ids) {
    const row = byId[id]
    if (row) rows.push(row)
  }
  const shown = rows.find(function (row) {
    return !!(row.retainedBy && Number(row.retainedBy.mainView) > 0)
  })
  if (shown) return String(shown.id)
  const mains = rows.filter(function (row) { return !row.parentSessionId })
  const pool = mains.length ? mains : rows
  for (const row of pool) if (row.running) return String(row.id)
  let best = null
  let bestAt = -1
  for (const row of pool) {
    const at = Number(row.updatedAt) || 0
    if (at > bestAt) {
      bestAt = at
      best = row.id
    }
  }
  return best === null ? null : String(best)
}

export function createMachine(opts) {
  const player = opts.player
  const manifest = opts.manifest
  const getDrunkLevel = opts.getDrunkLevel || function () { return 0 }
  const getContextPercent = opts.getContextPercent || function () { return null }
  const rand = opts.rand || Math.random
  // idle ↔ think 抖动时先攒一下再切片段，避免播放器频繁换层出现空窗（0 关闭防抖）。
  const baseSwitchMinMs = Math.max(0, Number(opts.baseSwitchMinMs) || 0)

  let base = 'idle'
  let baseTimer = 0
  let pendingClip = null
  let lastBaseClip = null
  let lastBaseClipAt = 0
  let overlay = null
  let overlayTimer = 0
  let queue = []
  let lastFired = Object.create(null)
  let disposed = false

  function clearOverlayTimer() {
    if (overlayTimer) {
      clearTimeout(overlayTimer)
      overlayTimer = 0
    }
  }

  function hasClip(name) {
    return !!(manifest && manifest.clips && manifest.clips[name])
  }

  function pickFrom(list) {
    const valid = list.filter(hasClip)
    const pool = valid.length ? valid : ['lean']
    const idx = Math.floor(rand() * pool.length) % pool.length
    return pool[idx]
  }

  /** 底层动作：待机严格跟激活会话上下文使用量，思考按醉度切 Result_A2 / Result_B2。 */
  function baseClip() {
    if (base === 'think') {
      const level = clampLevel(getDrunkLevel())
      const wanted = level >= 2 ? 'deal_b' : 'deal'
      return hasClip(wanted) ? wanted : 'deal'
    }
    const wanted = idleClipForContext(getContextPercent())
    return hasClip(wanted) ? wanted : 'idle_a'
  }

  /** 一次性事件动作解析：compaction 固定随机 Puke_01/Puke_02；>60% 待机点击固定 Standby_C01 (idle_c1)；其余按醉度选 A/B/C。 */
  function resolveOverlayClip(action, options) {
    if (action === 'compaction') {
      return pickFrom(['puke', 'puke_b'])
    }
    if (action === 'interact' && base === 'idle') {
      const pct = Number(getContextPercent())
      if (Number.isFinite(pct) && pct > 60 && hasClip('idle_c1')) {
        return 'idle_c1'
      }
    }
    const level = clampLevel(getDrunkLevel())
    if (action === 'drink' && options && options.heavy && level <= 1 && hasClip('drink_a2')) {
      return 'drink_a2'
    }
    if (action === 'puke' && options && options.soul && hasClip('puke_soul')) {
      return 'puke_soul'
    }
    const tiers = OVERLAY_POOLS[action]
    if (tiers) {
      const pool = tiers[level] || tiers[0]
      return pickFrom(pool)
    }
    return hasClip(action) ? action : 'lean'
  }

  function playBase() {
    if (disposed) return
    const clip = baseClip()
    const now = Date.now()
    // 距上次底层片段切换不足 minMs：先记下目标，等窗口过了再切，窗口内继续播旧片段。
    if (baseSwitchMinMs > 0 && lastBaseClip && clip !== lastBaseClip && now - lastBaseClipAt < baseSwitchMinMs) {
      pendingClip = clip
      if (!baseTimer) {
        baseTimer = setTimeout(function () {
          baseTimer = 0
          if (disposed) return
          const want = pendingClip
          pendingClip = null
          if (overlay || !want || want !== baseClip()) return
          lastBaseClip = want
          lastBaseClipAt = Date.now()
          player.play(want, { loop: true })
        }, baseSwitchMinMs - (now - lastBaseClipAt))
      }
      return
    }
    pendingClip = null
    if (baseTimer) {
      clearTimeout(baseTimer)
      baseTimer = 0
    }
    if (clip !== lastBaseClip) {
      lastBaseClip = clip
      lastBaseClipAt = now
    }
    // 同名且本来就在循环：player.play 会直接返回，不会打断正在播的那一遍。
    player.play(clip, { loop: true })
  }

  function onClipEnd() {
    clearOverlayTimer()
    if (disposed) return
    if (!overlay) {
      playBase()
      return
    }
    overlay = null
    const next = takeFromQueue()
    if (next) {
      startOverlay(next.name, next.options)
      return
    }
    playBase()
  }

  function takeFromQueue() {
    if (queue.length === 0) return null
    queue.sort(function (a, b) { return b.priority - a.priority })
    return queue.shift()
  }

  function startOverlay(action, options) {
    clearOverlayTimer()
    const clip = resolveOverlayClip(action, options)
    overlay = { name: action, clip: clip, priority: PRIORITY[action] || 50 }
    lastFired[action] = Date.now()
    const durationMs = options && Number(options.durationMs) > 0
      ? Number(options.durationMs)
      : (clip === 'idle_c1' ? 1050 : 0)
    if (durationMs > 0) {
      player.play(clip, { loop: true })
      overlayTimer = setTimeout(function () {
        overlayTimer = 0
        onClipEnd()
      }, durationMs)
    } else {
      player.play(clip, { loop: false })
      // 兜底：浏览器偶发漏掉 <video> 的 ended（播放被中断、解码卡住、元素报错），
      // 状态机会一直停在 overlay 上、画面留在空白层。按片段时长 + 1.2s 强制收尾。
      const meta = manifest && manifest.clips ? manifest.clips[clip] : null
      const fallbackMs = (meta && Number(meta.ms) > 0 ? Number(meta.ms) : 2000) + 1200
      overlayTimer = setTimeout(function () {
        overlayTimer = 0
        onClipEnd()
      }, fallbackMs)
    }
  }

  /** 请求播一个一次性动作。返回是否真的立刻开播。 */
  function fire(name, options) {
    if (disposed) return false
    if (!PRIORITY[name]) return false
    const opts = options || {}
    const now = Date.now()
    if (!opts.force && lastFired[name] && now - lastFired[name] < COOLDOWN[name]) return false

    const priority = PRIORITY[name]
    if (!overlay) {
      startOverlay(name, opts)
      return true
    }
    if (opts.force || priority >= overlay.priority) {
      startOverlay(name, opts)
      return true
    }
    // 排队：同名只留一条，队满就丢掉最不重要的
    for (const item of queue) if (item.name === name) return false
    queue.push({ name: name, priority: priority, options: opts })
    if (queue.length > 3) {
      queue.sort(function (a, b) { return b.priority - a.priority })
      queue.length = 3
    }
    return false
  }

  function setBase(mode) {
    const next = mode === 'think' ? 'think' : 'idle'
    if (next === base) return
    base = next
    if (overlay) return // overlay 播完自然会落到新的 base
    playBase()
  }

  /** 上下文使用量或醉度变化时刷新底层动作（有 overlay 在播时等播完自然切）。 */
  function refreshDrunkLook() {
    if (overlay) return
    playBase()
  }

  function start() {
    playBase()
  }

  function clearActions() {
    clearOverlayTimer()
    if (baseTimer) {
      clearTimeout(baseTimer)
      baseTimer = 0
    }
    pendingClip = null
    lastBaseClip = null
    lastBaseClipAt = 0
    queue = []
    overlay = null
  }

  function dispose() {
    disposed = true
    clearActions()
  }

  return {
    start,
    clearActions,
    fire,
    setBase,
    onClipEnd,
    refreshDrunkLook,
    refreshContextLook: refreshDrunkLook,
    dispose,
    get base() { return base },
    get overlay() { return overlay ? overlay.name : null },
    get overlayClip() { return overlay ? overlay.clip : null },
    get queued() { return queue.map(function (q) { return q.name }) },
  }
}
