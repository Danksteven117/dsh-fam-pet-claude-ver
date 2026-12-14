// dsh-fam-pet —— 宿主：事件订阅
//
// 把 DSH 的事件流折叠成 runtime 里的「当前值 + 计数器」：
//   session/event          → turn/end、compaction/start|prune、assistant/message（计费 → 醉度）
//   agent/assistant-stream → thinking / outputting
//   tools/result           → 工具成功/失败计数
//   agent/error            → 错误提示来源
//   agent/status           → agent 是否在跑

import { costOf, tokenCount } from './billing.js'

function sidOfSession(session) {
  if (!session) return ''
  return String(session.id || session.sessionId || '')
}

/** DSH 的 agent 事件都带 payload.agent；会话 id 挂在 agent.session 上（有的版本直接 agent.id）。 */
function sidOfAgent(agent) {
  if (!agent) return ''
  if (agent.session) return sidOfSession(agent.session)
  return String(agent.id || agent.sessionId || '')
}

export function registerEvents(root, store) {
  const { runtime, bump, noteSpend, isFocused, setWorkFor, setRunningFor, workModeOf } = store

  // 会话事件：assistant/message 带 usage → 记一笔花费；turn/end → 本轮结束
  try {
    root.on('session/event', (session, event) => {
      try {
        if (!event) return
        const sid = sidOfSession(session)
        if (event.type === 'compaction/start' || event.type === 'compaction/prune') {
          if (!isFocused(sid)) return
          runtime.compaction.seq++
          runtime.compaction.at = Date.now()
          runtime.compaction.sessionId = sid
          runtime.compaction.kind = event.type
          bump()
          return
        }
        if (event.type === 'turn/end') {
          if (!isFocused(sid)) return
          const d = event.data || {}
          const reason = d.reason || {}
          runtime.turnEndSeq++
          runtime.turnEnd = {
            seq: runtime.turnEndSeq,
            kind: String(reason.kind || 'completed'),
            turn: typeof d.turn === 'number' ? d.turn : null,
            at: Date.now(),
          }
          bump()
          return
        }
        if (event.type !== 'assistant/message') return
        const d = event.data || {}
        const usage = d.usage
        if (!usage) return
        const model = d.message && d.message.source && d.message.source.model
        const provider = d.message && d.message.source && d.message.source.provider
        noteSpend(costOf(usage, model, event.time || Date.now()), tokenCount(usage), d.turn,
          { provider, model }, sid)
      } catch (err) { /* 计费失败不影响宿主 */ }
    })
  } catch (err) { console.warn('[fam-pet] 无法订阅 session/event：' + String((err && err.message) || err)) }

  // 模型流：start / reasoning-delta = 思考，text-delta = 输出，end = 收尾
  try {
    root.on('agent/assistant-stream', (payload) => {
      try {
        const frame = payload && payload.frame
        if (!frame) return
        const sid = sidOfAgent(payload && payload.agent)
        if (frame.type === 'start') {
          setRunningFor(sid, true)
          setWorkFor(sid, 'thinking')
          return
        }
        if (frame.type === 'end') {
          if (workModeOf(sid) === 'outputting') setWorkFor(sid, 'thinking')
          return
        }
        const chunk = frame.chunk
        if (!chunk) return
        if (chunk.type === 'text-delta') {
          runtime.outputUntil = Date.now() + 800
          setWorkFor(sid, 'outputting')
        } else if (chunk.type === 'reasoning-delta') {
          setWorkFor(sid, 'thinking')
        } else if (chunk.type === 'finish') {
          runtime.outputUntil = 0
        }
      } catch (err) { /* 事件处理失败不影响宿主 */ }
    })
  } catch (err) { console.warn('[fam-pet] 无法订阅 agent/assistant-stream：' + String(err && err.message || err)) }

  // 工具结果：成功/失败各自计数（前端做限流后播 victory / puke）
  try {
    root.on('tools/result', (exec, result) => {
      try {
        // 别的会话 / 子代理的工具结果不影响桌宠：只认当前聚焦会话的。
        if (!isFocused(sidOfAgent(exec && exec.agent))) return
        if (result && result.isError) {
          runtime.tools.fail++
          runtime.tools.lastFailAt = Date.now()
          runtime.tools.lastFailName = String((exec && exec.name) || '')
          const failure = result.error || {}
          runtime.tools.lastFailMessage = String(failure.message || (failure.info && failure.info.code) || '').slice(0, 60)
        } else {
          runtime.tools.ok++
          runtime.tools.lastOkAt = Date.now()
          runtime.tools.lastOkName = String((exec && exec.name) || '')
        }
        bump()
      } catch (err) {}
    })
  } catch (err) { console.warn('[fam-pet] 无法订阅 tools/result：' + String(err && err.message || err)) }

  // 模型/轮次级错误：给气泡一个「出错」来源
  try {
    root.on('agent/error', (payload) => {
      try {
        if (!isFocused(sidOfAgent(payload && payload.agent))) return
        const err0 = payload && payload.error
        let message = ''
        if (err0 && typeof err0 === 'object') message = String(err0.message || err0.code || '')
        else message = String(err0 || '')
        runtime.errors.count++
        runtime.errors.lastAt = Date.now()
        runtime.errors.message = message.slice(0, 60)
        bump()
      } catch (err) {}
    })
  } catch (err) { console.warn('[fam-pet] 无法订阅 agent/error：' + String(err && err.message || err)) }

  // agent 状态：idle 时收尾（切回基础层）
  try {
    root.on('agent/status', (payload) => {
      try {
        const sid = sidOfAgent(payload && payload.agent)
        const running = payload && payload.status === 'running'
        // 按会话记：子代理 / 别的对话 idle 不会再把主对话的 work 按成 idle。
        setRunningFor(sid, running)
        if (!running && workModeOf(sid) !== 'idle') setWorkFor(sid, 'idle')
        bump()
      } catch (err) {}
    })
  } catch (err) { console.warn('[fam-pet] 无法订阅 agent/status：' + String(err && err.message || err)) }
}
