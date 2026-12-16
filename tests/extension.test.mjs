import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'

const context = {}
vm.runInNewContext(readFileSync(new URL('../extension/detect.js', import.meta.url), 'utf8'), Object.assign(context, { globalThis: context }))
const D = context.FamDetect

const doc = (nodes) => ({
  querySelector: sel => nodes.find(n => n.sel === sel) || null,
  querySelectorAll: () => nodes.filter(n => n.label != null).map(n => ({ disabled: !!n.disabled, getAttribute: () => n.label })),
})

test('扩展：用流式标记或停止按钮判断正在生成，按钮被禁用或文案不符时不算', () => {
  assert.equal(D.isStreaming(doc([])), false)
  assert.equal(D.isStreaming(doc([{ sel: '[data-is-streaming="true"]' }])), true)
  assert.equal(D.isStreaming(doc([{ label: 'Stop response' }])), true)
  assert.equal(D.isStreaming(doc([{ label: '停止响应' }])), true)
  assert.equal(D.isStreaming(doc([{ label: 'Stop response', disabled: true }])), false)
  assert.equal(D.isStreaming(doc([{ label: 'Stop dictation' }, { label: 'Send message' }])), false)
})

test('扩展：标题、会话 ID、组织 ID 与额度只取需要的字段', () => {
  assert.equal(D.cleanTitle('修复桌宠 - Claude'), '修复桌宠')
  assert.equal(D.cleanTitle('Claude'), null)
  assert.equal(D.cleanTitle('New chat - Claude'), null)
  assert.equal(D.conversationId('/chat/0b8e5a3c-1f2d-4c5b-9a7e-1234567890ab'), '0b8e5a3c-1f2d-4c5b-9a7e-1234567890ab')
  assert.equal(D.conversationId('/new'), null)
  const org = '11111111-2222-3333-4444-555555555555'
  assert.equal(D.orgFromCookie(`a=1; lastActiveOrg=${org}; b=2`), org)
  assert.equal(D.orgFromCookie('lastActiveOrg=not-a-uuid'), null)
  assert.equal(D.orgFromList([{ uuid: 'x' }, { uuid: org, capabilities: ['chat'] }]), org)
  assert.deepEqual(JSON.parse(JSON.stringify(D.pickUsage({ five_hour: { utilization: 12, resets_at: '2026-12-15T22:00:00Z', status: 'ok' }, seven_day: null, limits: [1] }))),
    { five_hour: { utilization: 12, resets_at: '2026-12-15T22:00:00Z' }, seven_day: null })
  assert.equal(D.pickUsage({ five_hour: null, seven_day: null }), null)
})

test('扩展清单：只申请 claude.ai、本机端口和补注入用的 scripting', () => {
  const m = JSON.parse(readFileSync(new URL('../extension/manifest.json', import.meta.url), 'utf8'))
  assert.equal(m.manifest_version, 3)
  assert.deepEqual(m.host_permissions, ['https://claude.ai/*', 'http://127.0.0.1:48217/*'])
  assert.deepEqual(m.permissions, ['scripting'])
  const rust = readFileSync(new URL('../desktop/src/web.rs', import.meta.url), 'utf8')
  assert.match(rust, /pub const PORT: u16 = 48217;/)
})
