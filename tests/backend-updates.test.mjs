import test from 'node:test'
import assert from 'node:assert/strict'
import { createDesktopBridge } from '../lib/desktop.js'
import { checkRelease } from '../assets/src/shared/updates.js'

test('无浏览器启动、关页接力和恢复轮询共用同一份状态', async () => {
  const runtime = {
    workMode: 'idle', tools: { ok: 0, fail: 0 }, errors: { count: 0 },
    spend: { today: 0, tokensToday: 0, focusTokens: 0 }, compaction: { seq: 0 },
  }
  let now = 0
  const sent = []
  const bridge = createDesktopBridge({ runtime, rollDay() {} }, data => {
    sent.push(data)
    return true
  }, () => now)
  await bridge.tick()
  assert.equal(sent[0].percent, null)
  assert.equal(sent[0].title, '')
  runtime.focusSessionId = 'private'
  assert.equal(await bridge.fromPage('64', encodeURIComponent('主会话')), true)
  now = 5000
  await bridge.tick()
  assert.equal(sent.length, 2)
  now = 6000
  runtime.agentRunning = true
  runtime.spend.today = 7
  await bridge.tick()
  assert.equal(sent[2].title, '主会话')
  assert.equal(sent[2].percent, 64)
  assert.equal(sent[2].today, 7)
  assert.equal(sent[2].running, true)
  assert.ok(!JSON.stringify(sent).includes('private'))
  runtime.spend.focusTokens++
  now = 16000
  await bridge.tick()
  assert.equal(sent.at(-1).percent, null)
  await bridge.fromPage('77', 'new')
  now += 2000
  await bridge.tick()
  assert.equal(sent.length, 5)
  assert.equal(sent.at(-1).percent, 77)
  runtime.compaction.seq++
  now += 6000
  await bridge.tick()
  assert.equal(sent.at(-1).percent, null)
  assert.equal(sent.at(-1).title, 'new')
})

test('只向固定地址查询正式版，按数字比较版本', async () => {
  const mock = (tag_name, extra) => async (url, opts) => {
    assert.equal(url, 'https://api.github.com/repos/ste1lifex/dsh-fam-pet/releases/latest')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.redirect, 'error')
    return { ok: true, json: async () => ({ tag_name, ...extra }) }
  }
  assert.equal(await checkRelease('1.2.2', mock('v1.10.0')), '发现新版 v1.10.0')
  assert.equal(await checkRelease('1.2.2', mock('1.2.2')), '已是最新版')
  assert.match(await checkRelease('2.0.0', mock('v1.9.9')), /高于/)
  await assert.rejects(checkRelease('1.2.2', mock('v9.0.0', { prerelease: true })))
  await assert.rejects(checkRelease('1.2.2', mock('test')))
  await assert.rejects(checkRelease('1.2.2', async () => ({ ok: false })))
})
