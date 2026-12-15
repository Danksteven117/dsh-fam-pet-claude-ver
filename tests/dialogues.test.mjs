import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable } from 'node:stream'
import { parsePools, planImport, readPools } from '../assets/src/shared/dialogues.js'
import { normalizeSettings } from '../assets/src/shared/protocol.js'
import { BUILTIN } from '../assets/src/pet/lines.js'
import { exchangeDialogues } from '../lib/dialogues.js'
import { createStore } from '../lib/store.js'
import { createRoutes } from '../lib/routes.js'

async function isolated(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'fam-dialogues-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

test('导入兼容原始台词库、BOM、部分分类，拒绝损坏或超限的台词', async () => {
  const source = await fs.readFile(new URL('../assets/lines.json', import.meta.url), 'utf8')
  assert.deepEqual(parsePools('\uFEFF' + source, true), BUILTIN)
  assert.deepEqual(readPools({ idle: [' a ', ''] }), { idle: ['a'] })
  for (const invalid of [null, [], { typo: ['x'] }, { idle: [1] }, { idle: ['a\nb'] },
    { idle: [] }, { idle: ['a'.repeat(201)] }, { idle: Array(41).fill('x') }]) {
    assert.throws(() => readPools(invalid))
  }
  assert.throws(() => parsePools('{'))
  assert.throws(() => readPools({ idle: ['a'] }, true))
})

test('部分导入不影响其他分类，同步默认值可以清除旧覆盖', () => {
  const saved = { idle: ['旧台词'], think: ['保留'] }
  const { next, patch, changed } = planImport(BUILTIN, saved, { idle: BUILTIN.idle })
  assert.deepEqual(next, { think: ['保留'] })
  assert.deepEqual(changed, ['idle'])
  assert.deepEqual(normalizeSettings({ dialogues: patch }, { dialogues: saved }).dialogues, next)
  assert.deepEqual(saved.idle, ['旧台词'])
})

test('两端可先后运行，发送仅写本端副本，接收不会改写原文件', async t => {
  const dir = await isolated(t)
  const folder = path.join(dir, 'FemmeSoule', 'Exchange')
  await assert.rejects(exchangeDialogues('receiveLines', null, dir), /尚未收到/)
  assert.deepEqual(await fs.readdir(dir), [])
  await exchangeDialogues('sendLines', BUILTIN, dir)
  const sent = await fs.readFile(path.join(folder, 'dsh.json'), 'utf8')
  assert.deepEqual(parsePools(sent, true), BUILTIN)
  const desktop = { ...BUILTIN, idle: ['桌面版'] }
  await fs.writeFile(path.join(folder, 'desktop.json'), JSON.stringify(desktop))
  assert.deepEqual(await exchangeDialogues('receiveLines', null, dir), desktop)
  assert.equal(await fs.readFile(path.join(folder, 'dsh.json'), 'utf8'), sent)
})

test('DSH 保存后重新加载、拒绝过期版本、恢复默认并保留其他设置', async t => {
  const dshHome = await isolated(t)
  const store = createStore({ dshHome })
  const handlers = new Map()
  const ctx = {
    effect: start => t.after(start()),
    webServer: { register(route) { handlers.set(route.path, route.handler); return () => {} } },
  }
  createRoutes({ ctx, store, assetRoot: dshHome, version: '1.2.2' })
  async function config(body, headers = {}) {
    const req = Readable.from(body ? [Buffer.from(JSON.stringify(body))] : [])
    req.headers = { host: 'localhost', ...headers }
    req.method = body ? 'PUT' : 'GET'
    const res = { setHeader() {}, end(data) { this.body = data } }
    await handlers.get('/dsh-fam/config')(req, res)
    return res.statusCode === 200 ? JSON.parse(res.body) : res.statusCode
  }
  let calls = 0
  t.mock.method(globalThis, 'fetch', async () => {
    calls++
    return { ok: true, json: async () => ({ tag_name: 'v1.3.0' }) }
  })
  const initial = await config()
  assert.equal(initial.pluginVersion, '1.2.2')
  assert.equal(await config({ action: 'checkUpdates' }), 403)
  assert.equal(calls, 0)
  const checked = await config({ action: 'checkUpdates' }, { 'x-fam-updates': '1' })
  assert.equal(checked.message, '发现新版 v1.3.0')
  assert.equal(calls, 1)
  assert.equal((await config()).linesRevision, initial.linesRevision)
  const update = { linesRevision: initial.linesRevision, settings: { lowThreshold: 27, dialogues: { idle: ['自定义'] } } }
  const saved = await config(update)
  assert.deepEqual(saved.settings.dialogues.idle, ['自定义'])
  assert.equal(await config(update), 409)
  assert.equal(await config({ action: 'receiveLines' }), 403)
  await config({ settings: { dialogues: { idle: [] } }, linesRevision: saved.linesRevision })
  const restarted = createStore({ dshHome })
  await restarted.loadConfig()
  assert.equal(restarted.runtime.settings.lowThreshold, 27)
  assert.deepEqual(restarted.runtime.settings.dialogues, {})
})
