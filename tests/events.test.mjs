// 宿主事件按「聚焦会话」过滤：多对话 / 子代理不应再驱动桌宠的工作状态与事件
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { createStore } from '../lib/store.js'
import { registerEvents } from '../lib/events.js'

function emitter() {
  const map = new Map()
  return {
    on(name, fn) {
      if (!map.has(name)) map.set(name, [])
      map.get(name).push(fn)
    },
    emit(name, ...args) {
      for (const fn of map.get(name) || []) fn(...args)
    },
  }
}

const agent = (sid) => ({ id: sid, session: { id: sid } })

async function setup(t) {
  const dshHome = await fs.mkdtemp(path.join(os.tmpdir(), 'fam-events-'))
  t.after(() => fs.rm(dshHome, { recursive: true, force: true }))
  const store = createStore({ dshHome })
  const root = emitter()
  registerEvents(root, store)
  return { store, root }
}

test('子代理 / 别的对话 idle 不再把聚焦会话的 work 按成 idle', async (t) => {
  const { store, root } = await setup(t)
  store.setFocusSession('main')
  root.emit('agent/status', { agent: agent('main'), status: 'running' })
  root.emit('agent/assistant-stream', { agent: agent('main'), frame: { type: 'start' } })
  assert.equal(store.runtime.workMode, 'thinking')

  // 子代理干活再结束
  root.emit('agent/status', { agent: agent('sub'), status: 'running' })
  root.emit('agent/assistant-stream', { agent: agent('sub'), frame: { type: 'chunk', chunk: { type: 'reasoning-delta' } } })
  root.emit('agent/status', { agent: agent('sub'), status: 'idle' })
  assert.equal(store.runtime.workMode, 'thinking', '子代理 idle 不影响主会话')

  // 另一个并行会话也结束
  root.emit('agent/status', { agent: agent('other'), status: 'idle' })
  assert.equal(store.runtime.workMode, 'thinking', '别的会话 idle 不影响主会话')

  // 只有聚焦会话自己 idle 才收尾
  root.emit('agent/status', { agent: agent('main'), status: 'idle' })
  assert.equal(store.runtime.workMode, 'idle')
  assert.equal(store.runtime.agentRunning, false)
})

test('切换聚焦会话：work 跟着新会话走，切回来还能恢复', async (t) => {
  const { store, root } = await setup(t)
  store.setFocusSession('main')
  root.emit('agent/assistant-stream', { agent: agent('main'), frame: { type: 'start' } })
  root.emit('agent/assistant-stream', { agent: agent('main'), frame: { type: 'chunk', chunk: { type: 'text-delta' } } })
  assert.equal(store.runtime.workMode, 'outputting')

  root.emit('agent/assistant-stream', { agent: agent('sub'), frame: { type: 'start' } })
  root.emit('agent/assistant-stream', { agent: agent('sub'), frame: { type: 'chunk', chunk: { type: 'reasoning-delta' } } })
  assert.equal(store.runtime.workMode, 'outputting', '聚焦 main 时 sub 的 thinking 不影响')

  store.setFocusSession('sub')
  assert.equal(store.runtime.workMode, 'thinking', '切到 sub 后显示 sub 的状态')
  store.setFocusSession('main')
  assert.equal(store.runtime.workMode, 'outputting', '切回 main 恢复 main 的状态')
})

test('工具结果、回合结束、错误只认聚焦会话的', async (t) => {
  const { store, root } = await setup(t)
  store.setFocusSession('main')
  const tool = (sid, isError) => root.emit('tools/result', { agent: agent(sid), name: 'bash' }, { isError })
  tool('sub', false)
  assert.equal(store.runtime.tools.ok, 0, '子代理的工具成功不算')
  tool('main', false)
  assert.equal(store.runtime.tools.ok, 1, '主会话的工具成功才算')

  root.emit('session/event', { id: 'sub' }, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  assert.equal(store.runtime.turnEndSeq, 0, '子代理的回合结束不算')
  root.emit('session/event', { id: 'main' }, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
  assert.equal(store.runtime.turnEndSeq, 1)

  root.emit('agent/error', { agent: agent('sub'), error: { message: 'x' } })
  assert.equal(store.runtime.errors.count, 0, '子代理的错误不弹')
  root.emit('agent/error', { agent: agent('main'), error: { message: 'x' } })
  assert.equal(store.runtime.errors.count, 1)

  root.emit('session/event', { id: 'sub' }, { type: 'compaction/start' })
  assert.equal(store.runtime.compaction.seq, 0, '子代理的压缩不触发动桌宠')
  root.emit('session/event', { id: 'main' }, { type: 'compaction/start' })
  assert.equal(store.runtime.compaction.seq, 1)
})

test('spend 只累计聚焦会话的 token；切会话清零重计', async (t) => {
  const { store } = await setup(t)
  store.setFocusSession('main')
  store.noteSpend(0.01, 500, 1, { provider: 'p', model: 'm' }, 'sub')
  assert.equal(store.runtime.spend.focusTokens, 0, '别的会话花钱不算')
  store.noteSpend(0.01, 300, 2, { provider: 'p', model: 'm' }, 'main')
  assert.equal(store.runtime.spend.focusTokens, 300)
  assert.equal(store.runtime.spend.tokensToday, 800, '全局 token 仍是两边合计')

  store.setFocusSession('sub')
  assert.equal(store.runtime.spend.focusTokens, 0, '切会话后焦点累计清零')
  store.noteSpend(0.01, 400, 3, { provider: 'p', model: 'm' }, 'sub')
  assert.equal(store.runtime.spend.focusTokens, 400)
})
