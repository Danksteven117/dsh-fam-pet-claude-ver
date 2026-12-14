// 状态机测试：上下文驱动待机（B01/B02/C03）、上下文压缩呕吐（Puke_01/Puke_02 随机）、事件渐进疯癫、打断/排队/冷却
// 跑法：node --test "tests/*.test.mjs"

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { createMachine, idleClipForContext, pickActiveSessionId } from '../assets/src/pet/machine.js'
import { createScoot } from '../assets/src/core/scoot.js'
import { INTERACT_BY_LEVEL, BUILTIN } from '../assets/src/pet/lines.js'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets', 'src', 'pet', 'manifest.json'), 'utf8'))

function fakePlayer() {
  return {
    calls: [],
    name: null,
    looping: false,
    play(name, options) {
      this.calls.push({ name: name, loop: !!(options && options.loop) })
      this.name = name
      this.looping = !!(options && options.loop)
      return true
    },
    get isLooping() { return this.looping },
  }
}

function build(opts) {
  const player = opts && opts.player ? opts.player : fakePlayer()
  const machine = createMachine({
    player: player,
    manifest: MANIFEST,
    getDrunkLevel: (opts && opts.getDrunkLevel) || function () { return 0 },
    getContextPercent: (opts && opts.getContextPercent) || function () { return null },
    rand: (opts && opts.rand) || function () { return 0 },
    baseSwitchMinMs: opts && opts.baseSwitchMinMs,
  })
  return { player, machine }
}

test('待机片段按激活会话上下文使用量切换：<30 Standby_B01 / 30..60 Standby_B02 / >60 Standby_C03', () => {
  assert.equal(idleClipForContext(null), 'lean')
  assert.equal(idleClipForContext(0), 'lean')
  assert.equal(idleClipForContext(29), 'lean')
  assert.equal(idleClipForContext(30), 'idle_b2')
  assert.equal(idleClipForContext(45), 'idle_b2')
  assert.equal(idleClipForContext(60), 'idle_b2')
  assert.equal(idleClipForContext(61), 'idle_c3')
  assert.equal(idleClipForContext(95), 'idle_c3')
})

test('启动后底层是循环动作，且随上下文使用量实时切 B01 → B02 → C03 → B01', () => {
  let ctxPct = 10
  const { player, machine } = build({ getContextPercent: () => ctxPct })
  machine.start()
  assert.equal(player.calls.length, 1)
  assert.equal(player.calls[0].loop, true)
  assert.equal(player.name, 'lean')
  assert.equal(machine.overlay, null)

  ctxPct = 45
  machine.refreshContextLook()
  assert.equal(player.name, 'idle_b2')

  ctxPct = 75
  machine.refreshContextLook()
  assert.equal(player.name, 'idle_c3')

  ctxPct = 18
  machine.refreshContextLook()
  assert.equal(player.name, 'lean')
  machine.dispose()
})

test('触发上下文压缩时在 Puke_01 (puke) 与 Puke_02 (puke_b) 间随机，播完回落到当前上下文待机', () => {
  let ctxPct = 72
  let r = 0
  const { player, machine } = build({
    getContextPercent: () => ctxPct,
    rand: () => r,
  })
  machine.start()
  assert.equal(player.name, 'idle_c3')

  // rand=0 → Puke_01 (puke)
  assert.equal(machine.fire('compaction'), true)
  assert.equal(player.name, 'puke')
  assert.equal(player.isLooping, false)
  assert.equal(machine.overlay, 'compaction')
  // 压缩后上下文回落到 20%，播完回到 Standby_B01 (lean)
  ctxPct = 20
  machine.onClipEnd()
  assert.equal(machine.overlay, null)
  assert.equal(player.name, 'lean')

  // rand=0.9 → Puke_02 (puke_b)
  r = 0.9
  assert.equal(machine.fire('compaction', { force: true }), true)
  assert.equal(player.name, 'puke_b')
  machine.onClipEnd()
  assert.equal(player.name, 'lean')
  machine.dispose()
})

test('切到 think 底层按上下文醉度切思考1/2（<30% Result_A2 / >=30% Result_B2），切回 idle 换回来', () => {
  let ctxPct = 15
  const { player, machine } = build({
    getContextPercent: () => ctxPct,
    getDrunkLevel: () => (ctxPct >= 30 ? 2 : 0),
  })
  machine.start()
  machine.setBase('think')
  assert.equal(player.name, 'deal')
  assert.equal(player.isLooping, true)
  ctxPct = 45
  machine.refreshContextLook()
  assert.equal(player.name, 'deal_b')
  machine.setBase('idle')
  assert.equal(player.name, 'idle_b2')
  machine.dispose()
})

test('一次性动作会打断底层，播完回到底层', () => {
  const { player, machine } = build()
  machine.start()
  const idleClip = player.name
  assert.equal(machine.fire('puke'), true)
  assert.equal(player.name, 'puke')
  assert.equal(player.isLooping, false)
  assert.equal(machine.overlay, 'puke')
  machine.onClipEnd()
  assert.equal(machine.overlay, null)
  assert.equal(player.name, idleClip, '应当回到原来的底层动作')
  machine.dispose()
})

test('同一动作有冷却：连点不会连着吐；force 可在满醉呕心吐魂时强行触发', () => {
  const { player, machine } = build()
  machine.start()
  assert.equal(machine.fire('puke'), true)
  machine.onClipEnd()
  assert.equal(machine.fire('puke'), false, '冷却期内应当拒绝')
  assert.equal(machine.fire('puke', { soul: true, force: true }), true, 'force 应绕过冷却')
  assert.equal(player.name, 'puke_soul')
  machine.dispose()
})

test('低优先级请求排队，等高优先级播完再上', () => {
  const { player, machine } = build()
  machine.start()
  assert.equal(machine.fire('cheer'), true)   // 70
  assert.equal(machine.fire('bow'), false)    // 50 < 70，排队
  assert.deepEqual(machine.queued.includes('bow'), true)
  assert.equal(player.name, 'cheer')
  machine.onClipEnd()
  assert.equal(player.name, 'bow', '排队的那条应当接着播')
  machine.onClipEnd()
  assert.equal(machine.overlay, null)
  machine.dispose()
})

test('高优先级请求直接打断当前动作（compaction 优先级高于一切）', () => {
  const { player, machine } = build()
  machine.start()
  machine.fire('bow')      // 50
  assert.equal(player.name, 'bow')
  machine.fire('puke')     // 100
  assert.equal(player.name, 'puke', '呕吐应当打断鞠躬')
  machine.fire('compaction') // 110
  assert.equal(machine.overlay, 'compaction', '上下文压缩应当打断普通呕吐')
  machine.dispose()
})

test('未知动作名被忽略', () => {
  const { machine } = build()
  machine.start()
  assert.equal(machine.fire('nope'), false)
  assert.equal(machine.overlay, null)
  machine.dispose()
})

test('随醉度 0→2→4 逐渐疯狂：事件动作按 Stage A → B → C 升级', () => {
  let level = 0
  const { player, machine } = build({ getDrunkLevel: () => level })
  machine.start()

  // Stage A (level 0)
  machine.fire('drink', { force: true })
  assert.equal(player.name, 'drink')
  machine.fire('drink', { heavy: true, force: true })
  assert.equal(player.name, 'drink_a2')
  machine.fire('cheer', { force: true })
  assert.equal(player.name, 'cheer')
  machine.fire('interact', { force: true })
  assert.equal(player.name, 'proposal_a')
  machine.fire('interrupt', { force: true })
  assert.equal(player.name, 'cower_a')
  machine.onClipEnd()

  // Stage B (level 2)
  level = 2
  machine.fire('drink', { force: true })
  assert.equal(player.name, 'drink_b1')
  machine.fire('cheer', { force: true })
  assert.equal(player.name, 'cheer_b')
  machine.fire('victory', { force: true })
  assert.equal(player.name, 'victory')
  machine.fire('puke', { force: true })
  assert.equal(player.name, 'puke_b')
  machine.onClipEnd()

  // Stage C (level 4 — 狂醉画风崩坏)
  level = 4
  machine.fire('drink', { force: true })
  assert.equal(player.name, 'drink_c2')
  machine.fire('cheer', { force: true })
  assert.equal(player.name, 'cheer_c1')
  machine.fire('victory', { force: true })
  assert.equal(player.name, 'victory_c')
  machine.fire('interact', { force: true })
  assert.equal(player.name, 'proposal_c')
  machine.fire('puke', { force: true })
  assert.equal(player.name, 'puke_soul')
  machine.dispose()
})

test('点击台词阶段表与 5 个醉度等级一一对齐，且 compaction 与各池都有内置台词', () => {
  assert.deepEqual(INTERACT_BY_LEVEL, [
    'interactSober', 'interactTipsy', 'interactDrunk', 'interactWasted', 'blackout',
  ])
  for (const key of [...INTERACT_BY_LEVEL, 'compaction']) {
    assert.ok(Array.isArray(BUILTIN[key]) && BUILTIN[key].length >= 4, '缺少台词池：' + key)
  }
})

test('蠕动靠近边缘不越界，左右移动节奏一致且始终面向目的地', () => {
  for (const [distance, duration] of [[120, 2200], [1000, 2800], [3600, 4200]]) {
    const left = createScoot(-distance)
    const right = createScoot(distance)
    assert.equal(left.duration, duration)
    assert.equal(right.duration, duration)
    let last = left.frame(-1).progress
    assert.equal(last, 0)
    for (let t = 0; t < duration; t += 16) {
      const a = left.frame(t)
      const b = right.frame(t)
      assert.equal(a.progress, b.progress)
      assert.ok(last <= a.progress && a.progress < 1)
      assert.match(a.transform, /scale\(\d/)
      assert.match(b.transform, /scale\(-/)
      last = a.progress
    }
    assert.equal(left.frame(duration).progress, 1)
    assert.equal(right.frame(duration + 50).done, true)
  }
})

test('>60% 待机状态下点击触发 Standby_C01 (idle_c1)，思考状态下点击仍走常规互动', () => {
  let ctxPct = 75
  const { player, machine } = build({
    getContextPercent: () => ctxPct,
    getDrunkLevel: () => 3,
  })
  machine.start()
  assert.equal(player.name, 'idle_c3')

  // 待机点击 → Standby_C01 (idle_c1) 循环播放，播完回落到 idle_c3
  assert.equal(machine.fire('interact', { force: true, durationMs: 1050 }), true)
  assert.equal(player.name, 'idle_c1')
  assert.equal(player.isLooping, true)
  machine.onClipEnd()
  assert.equal(player.name, 'idle_c3')

  // 思考状态点击 → 仍走常规 interact (proposal_c)
  machine.setBase('think')
  assert.equal(player.name, 'deal_b')
  assert.equal(machine.fire('interact', { force: true }), true)
  assert.equal(player.name, 'proposal_c')
  assert.equal(player.isLooping, false)
  machine.dispose()
})

test('dispose 之后不再接受动作', () => {
  const { player, machine } = build()
  machine.start()
  const before = player.calls.length
  machine.dispose()
  assert.equal(machine.fire('puke'), false)
  assert.equal(player.calls.length, before)
})

test('上下文未知归到 <30（lean），三个区间边界准确', () => {
  assert.equal(idleClipForContext(null), 'lean')
  assert.equal(idleClipForContext(undefined), 'lean')
  assert.equal(idleClipForContext(NaN), 'lean')
  assert.equal(idleClipForContext(0), 'lean')
  assert.equal(idleClipForContext(29.9), 'lean')
  assert.equal(idleClipForContext(30), 'idle_b2')
  assert.equal(idleClipForContext(60), 'idle_b2')
  assert.equal(idleClipForContext(60.1), 'idle_c3')
})

test('会话快照里挑「现在这个」：running 优先，其次 updatedAt 最新', () => {
  // 真实快照形状：{ ids, byId:{ [id]: { id, running, updatedAt, projectionValues, ... } }, phase, projectionsBySession }
  const snap = {
    ids: ['a', 'b', 'c'],
    byId: {
      a: { id: 'a', running: false, updatedAt: 100 },
      b: { id: 'b', running: false, updatedAt: 900 },
      c: { id: 'c', running: false, updatedAt: 500 },
    },
    phase: 'ready',
    projectionsBySession: {},
  }
  assert.equal(pickActiveSessionId(snap), 'b')
  snap.byId.a.running = true
  assert.equal(pickActiveSessionId(snap), 'a', '正在跑的会话优先')
  assert.equal(pickActiveSessionId({ ids: [], byId: {} }), null)
  assert.equal(pickActiveSessionId(null), null)
})

test('单次动作漏掉 ended：按片段时长 + 1.2s 兜底回到待机', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { player, machine } = build()
  machine.start()
  player.calls.length = 0
  assert.equal(machine.fire('puke'), true)
  const clip = player.name
  assert.equal(machine.overlay, 'puke')
  assert.equal(player.looping, false)
  const wait = MANIFEST.clips[clip].ms + 1200
  t.mock.timers.tick(wait - 1)
  assert.equal(machine.overlay, 'puke', '没到时长不该提前收尾')
  t.mock.timers.tick(1)
  assert.equal(machine.overlay, null, '兜底到点必须回到待机')
  assert.equal(player.name, idleClipForContext(null))
  machine.dispose()
})

test('兜底收尾之后，排队的动作会接着播', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { player, machine } = build()
  machine.start()
  assert.equal(machine.fire('puke'), true)
  assert.equal(machine.fire('cheer'), false)
  assert.equal(player.name.startsWith('puke'), true)
  const wait = MANIFEST.clips[player.name].ms + 1200
  t.mock.timers.tick(wait)
  assert.equal(machine.overlay, 'cheer', '队列里的动作要在兜底收尾后接上')
  machine.dispose()
})

test('激活会话：主视图会话优先；没有主视图时跳过子代理会话', () => {
  const snap = {
    ids: ['main', 'sub', 'other'],
    byId: {
      main: { id: 'main', running: false, updatedAt: 100, retainedBy: { mainView: 1 } },
      sub: { id: 'sub', running: true, updatedAt: 900, parentSessionId: 'main' },
      other: { id: 'other', running: true, updatedAt: 950 },
    },
  }
  assert.equal(pickActiveSessionId(snap), 'main', '用户正在看的会话优先，哪怕别的会话在跑')
  snap.byId.main.retainedBy = {}
  assert.equal(pickActiveSessionId(snap), 'other', '主视图没有会话时，子代理不抢占')
  assert.equal(pickActiveSessionId({ ids: ['sub'], byId: { sub: snap.byId.sub } }), 'sub', '只有子代理时仍能退回')
})

test('base 切换有最小间隔：窗口内保留旧片段，窗口后切到最新目标', async () => {
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  const { player, machine } = build({ baseSwitchMinMs: 80, getContextPercent: function () { return 10 } })
  machine.start()
  assert.equal(player.name, 'lean')
  await sleep(100)
  machine.setBase('think')
  assert.equal(player.name, 'deal', '窗口外立即切到思考片段')
  machine.setBase('idle')
  assert.equal(player.name, 'deal', '80ms 窗口内来回不马上切回')
  await sleep(140)
  assert.equal(player.name, 'lean', '窗口结束后落到最新目标')
  machine.dispose()
})
