// dsh-fam-pet —— 宿主：HTTP 路由与静态资源
//
// 注册 /ping、/state、/config、/assets/*。
// 源校验：跨站标记、Origin 与 Host 不同源、宿主信任栅栏（connection.requestRejection）三层，
// 没有栅栏时退化成只服务回环 Host。
// 缓存：带 ?v= 的动画/海报长缓存（版本号变了 URL 就变）；台词库与接口 no-store，改完刷新即生效。

import fs from 'node:fs/promises'
import path from 'node:path'
import { createDesktopBridge } from './desktop.js'
import { checkRelease } from '../assets/src/shared/updates.js'
import { exchangeDialogues } from './dialogues.js'
import { MAX_BYTES } from '../assets/src/shared/dialogues.js'

import { computePeriod, nextPeriodChangeAt, holidaysOutdated } from './period.js'
import { SCHEMA_VERSION, URL_PREFIX, PING_PATH, SETTINGS_DEFAULTS } from '../assets/src/shared/protocol.js'

const CONTENT_TYPES = {
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.webm': 'video/webm',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

/** 静态资源缓存策略：带 ?v=<资源版本号> 的动画/海报可以长缓存；台词库要热更，继续 no-store。 */
export function cacheControlFor(rel) {
  const name = String(rel || '')
  if (name.endsWith('.json')) return 'no-store'
  return 'public, max-age=31536000, immutable'
}

/** 只认回环主机名；用于拒绝 DNS 重绑定与跨站写入。 */
export function isLoopbackHostname(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[/, '').replace(/\]$/, '')
  if (h === 'localhost' || h.endsWith('.localhost') || h === '::1') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h)
  if (!m) return false
  return Number(m[1]) === 127 && [m[2], m[3], m[4]].every((x) => Number(x) <= 255)
}

export function createRoutes(opts) {
  const ctx = opts.ctx
  const store = opts.store
  const runtime = store.runtime
  const packageRoot = opts.packageRoot
  const assetRoot = opts.assetRoot
  const pluginName = opts.pluginName
  const pluginVersion = opts.version

  const bootedAt = Date.now()
  let linesRevision = bootedAt
  let writingLines = false
  const disposers = []
  const bridge = createDesktopBridge(store)
  if (process.platform === 'win32') {
    const timer = setInterval(() => bridge.tick().catch(() => {}), 2000)
    timer.unref()
    disposers.push(() => clearInterval(timer))
  }
  ctx.effect(() => () => {
    for (const dispose of disposers) {
      try { dispose() } catch (err) { /* 插件销毁阶段的清理失败不该再抛 */ }
    }
  })

  const hostFence = (() => {
    try {
      const conn = typeof ctx.get === 'function' ? ctx.get('connection') : ctx.connection
      return conn && typeof conn.requestRejection === 'function' ? conn : null
    } catch (err) { return null }
  })()

  /** 返回 true 表示已拒绝并结束响应。 */
  function reject(req, res) {
    const deny = (code) => {
      try { res.statusCode = code; res.end() } catch (err) { /* 已断开 */ }
      return true
    }
    try {
      const headers = req.headers || {}
      if (String(headers['sec-fetch-site'] || '').toLowerCase() === 'cross-site') return deny(403)
      const origin = headers.origin
      if (typeof origin === 'string' && origin && origin !== 'null') {
        let originUrl = null
        try { originUrl = new URL(origin) } catch (err) { return deny(403) }
        if (originUrl.host.toLowerCase() !== String(headers.host || '').toLowerCase()) return deny(403)
      }
      if (!hostFence) {
        // 没有宿主栅栏时，只服务回环 Host（正常客户端与 curl 都满足）。
        let hostUrl = null
        try { hostUrl = new URL('http://' + String(headers.host || '')) } catch (err) { return deny(403) }
        if (!isLoopbackHostname(hostUrl.hostname)) return deny(403)
        return false
      }
      const code = hostFence.requestRejection(req)
      if (code === undefined || code === null || code === false) return false
      return deny(typeof code === 'number' ? code : 403)
    } catch (err) {
      return deny(403) // 校验器自己出错 → fail closed
    }
  }

  function register(route) {
    const inner = route.handler
    const wrapped = { ...route, handler: async (req, res) => {
      if (reject(req, res)) return
      try {
        return await inner(req, res)
      } catch (err) {
        console.warn('[fam-pet] 路由处理失败 ' + route.path + '：' + String((err && err.message) || err))
        try { res.statusCode = 500; res.end('internal error') } catch (e2) { /* 已断开 */ }
      }
    } }
    disposers.push(ctx.webServer.register(wrapped))
  }

  function send(res, status, type, body, cache) {
    res.statusCode = status
    res.setHeader('Content-Type', type)
    res.setHeader('Cache-Control', cache || 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.end(body)
  }

  async function serveFile(res, file, cache) {
    let bytes
    try {
      bytes = await fs.readFile(file)
    } catch (err) {
      send(res, 404, 'text/plain; charset=utf-8', 'not found')
      return
    }
    send(res, 200, CONTENT_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream', bytes, cache)
  }

  // 探针：证明宿主侧路由活着。
  register({
    kind: 'exact',
    path: PING_PATH,
    handler: async (req, res) => {
      const payload = {
        ok: true,
        plugin: pluginName,
        version: pluginVersion,
        uptimeMs: Date.now() - bootedAt,
        node: process.versions.node,
        electron: process.versions.electron || null,
        resourcePath: packageRoot,
        routes: [PING_PATH, URL_PREFIX + '/state', URL_PREFIX + '/config', URL_PREFIX + '/assets/*'],
        ts: new Date().toISOString(),
      }
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify(payload, null, 2))
    },
  })

  // ————————————————————— 状态聚合 —————————————————————
  // 前端每秒轮询，字段全部是「当前值 + 计数器」，前端靠计数器增量识别事件。
  register({
    kind: 'exact',
    path: URL_PREFIX + '/state',
    handler: async (req, res) => {
      store.rollDay()
      // 前端每次轮询都告诉宿主「现在在看哪个会话」；没带这个头时保持上一次的焦点。
      const focusHeader = req.headers?.['x-fam-session']
      if (focusHeader !== undefined) {
        let sid = ''
        try { sid = decodeURIComponent(String(focusHeader)) } catch (err) { sid = String(focusHeader) }
        store.setFocusSession(sid)
      }
      const desktop = await bridge.fromPage(req.headers?.['x-fam-context'], req.headers?.['x-fam-title'])
      const drunk = store.drunkSnapshot()
      const payload = {
        seq: runtime.seq,
        desktopActive: desktop,
        linesRevision,
        schemaVersion: SCHEMA_VERSION,
        ts: Date.now(),
        period: runtime.period,
        periodSeq: runtime.periodSeq,
        periodChangedAt: runtime.periodChangedAt,
        periodNextChangeAt: nextPeriodChangeAt(),
        holidaysOutdated: holidaysOutdated(),
        work: { mode: runtime.workMode, since: runtime.workSince },
        focusSessionId: runtime.focusSessionId,
        tools: { ...runtime.tools },
        errors: { ...runtime.errors },
        compaction: { ...runtime.compaction },
        turnEnd: { seq: runtime.turnEndSeq, ...(runtime.turnEnd || {}) },
        topUpSeq: runtime.topUpSeq,
        topUpAt: runtime.topUpAt,
        agentRunning: runtime.agentRunning,
        balance: runtime.balance,
        spend: {
          day: runtime.spend.day,
          today: Number(runtime.spend.today.toFixed(6)),
          tokensToday: runtime.spend.tokensToday,
          focusTokens: runtime.spend.focusTokens || 0,
          turn: runtime.spend.turn,
          turnAmount: Number(runtime.spend.turnAmount.toFixed(6)),
          turnTokens: runtime.spend.turnTokens,
          lastTurn: runtime.spend.lastTurn,
          sources: Object.keys(runtime.spend.bySource || {})
            .map((k) => {
              const r = runtime.spend.bySource[k] || {}
              return {
                provider: String(r.provider || '未知'),
                model: String(r.model || '未知'),
                cost: Number(Number(r.cost || 0).toFixed(6)),
                tokens: Number(r.tokens) || 0,
              }
            })
            .filter((r) => r.cost > 0)
            .sort((a, b) => b.cost - a.cost)
            .slice(0, 8),
        },
        drunk,
        config: {
          lowThreshold: Number(runtime.settings.lowThreshold) || 10,
          drunkK: Number(runtime.settings.drunkK) || SETTINGS_DEFAULTS.drunkK,
          idleChatterMinutes: Number(runtime.settings.idleChatterMinutes) || 0,
          idleChatterChance: Number(runtime.settings.idleChatterChance)
        },
      }
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify(payload))
    },
  })

  // 设置读写：前端把改动用 PUT 传过来，宿主落盘到 $DSH_HOME/.dshfam.json
  let checking
  register({
    kind: 'exact',
    path: URL_PREFIX + '/config',
    handler: async (req, res) => {
      await opts.configReady
      const method = String(req.method || 'GET').toUpperCase()
      if (method === 'GET') {
        store.rollDay()
        const body = JSON.stringify({
          ok: true,
          version: SCHEMA_VERSION,
          pluginVersion,
          settings: runtime.settings,
          linesRevision,
          spend: { day: runtime.spend.day, today: runtime.spend.today, tokensToday: runtime.spend.tokensToday },
          drunk: store.drunkSnapshot(),
        })
        send(res, 200, 'application/json; charset=utf-8', body)
        return
      }
      if (method !== 'PUT' && method !== 'POST') {
        send(res, 405, 'text/plain; charset=utf-8', 'method not allowed')
        return
      }
      let raw = ''
      try {
        raw = await new Promise((resolve, rejectBody) => {
          let size = 0
          const chunks = []
          req.on('data', (c) => {
            size += c.length
            if (size > MAX_BYTES) { rejectBody(new Error('body too large')); req.destroy(); return }
            chunks.push(c)
          })
          req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
          req.on('error', rejectBody)
        })
      } catch (err) {
        send(res, 400, 'text/plain; charset=utf-8', 'bad body')
        return
      }
      let patch = null
      try { patch = JSON.parse(raw) } catch (err) { patch = null }
      if (!patch || typeof patch !== 'object') {
        send(res, 400, 'text/plain; charset=utf-8', 'bad json')
        return
      }
      if (patch.action === 'checkUpdates') {
        if (req.headers?.['x-fam-updates'] !== '1') return send(res, 403, 'text/plain', 'forbidden')
        checking ??= checkRelease(pluginVersion).finally(() => { checking = null })
        try {
          return send(res, 200, 'application/json', JSON.stringify({ message: await checking }))
        } catch {
          return send(res, 502, 'text/plain', 'release unavailable')
        }
      }
      if (patch.action === 'sendLines' || patch.action === 'receiveLines') {
        if (req.headers?.['x-fam-lines'] !== '1') return send(res, 403, 'text/plain', 'forbidden')
        if (patch.action === 'sendLines' && (writingLines || patch.linesRevision !== linesRevision)) {
          return send(res, 409, 'application/json', JSON.stringify({ error: '台词已更新，请重新打开设置后发送' }))
        }
        try {
          const pools = await exchangeDialogues(patch.action, patch.pools)
          send(res, 200, 'application/json', JSON.stringify({ ok: true, pools }))
        } catch (err) {
          send(res, 400, 'application/json', JSON.stringify({ error: err.code ? '同步目录写入失败' : err.message }))
        }
        return
      }
      // 动作：这杯不算（醉度归零）
      if (String(patch.action || '') === 'resetDrunk') {
        store.resetDrunk()
        try { await store.writeConfigNow() } catch (err) {}
        send(res, 200, 'application/json; charset=utf-8', JSON.stringify({
          ok: true, version: SCHEMA_VERSION, settings: runtime.settings, drunk: store.drunkSnapshot(),
        }))
        return
      }
      const s = patch.settings && typeof patch.settings === 'object' ? patch.settings : patch
      if (s.dialogues && (writingLines || (patch.linesRevision != null && patch.linesRevision !== linesRevision))) {
        return send(res, 409, 'text/plain', 'dialogues changed')
      }
      if (s.dialogues) writingLines = true
      try {
        if (!await store.writeConfigNow(s)) return send(res, 500, 'text/plain', 'write failed')
      } finally {
        if (s.dialogues) writingLines = false
      }
      if (s.dialogues) linesRevision++
      store.bump()
      send(res, 200, 'application/json; charset=utf-8', JSON.stringify({
        ok: true, version: SCHEMA_VERSION, pluginVersion, settings: runtime.settings, linesRevision, drunk: store.drunkSnapshot(),
      }))
    },
  })

  // 峰谷边沿：15s 检查一次（时段切换是整点，不需要更密）
  const periodTimer = setInterval(() => {
    try {
      const next = computePeriod()
      if (next === runtime.period) return
      runtime.period = next
      runtime.periodChangedAt = Date.now()
      runtime.periodSeq++
      store.bump()
    } catch (err) {}
  }, 15000)
  disposers.push(() => clearInterval(periodTimer))

  // 余额轮询：60s 一次，启动 2.5s 后先来一次
  function pollBalanceTick() {
    let account = null
    try {
      account = typeof ctx.get === 'function' ? ctx.get('deepseekAccount') : null
    } catch (err) { account = null }
    return store.pollBalance(account).catch(() => {})
  }
  const firstBalanceTimer = setTimeout(pollBalanceTick, 2500)
  const balanceTimer = setInterval(pollBalanceTick, 60000)
  disposers.push(() => { clearTimeout(firstBalanceTimer); clearInterval(balanceTimer) })

  // 静态资源前缀（角色动画 WebM / 海报）。
  // ⚠️ 前缀**不能带尾斜杠**：DSH 的 webServer 判定条件是
  //    `pathname === prefix || pathname.startsWith(prefix + '/')`
  //    注册成 '/dsh-fam/assets/' 时，'/dsh-fam/assets/pet/idle_a.webm' 永远匹配不到（会 404）。
  function serveTree(basePath, rootDir) {
    register({
      kind: 'prefix',
      path: basePath,
      handler: (req, res) => {
        let rel
        try {
          rel = decodeURIComponent(new URL(req.url, 'http://localhost').pathname)
            .slice(basePath.length)
            .replace(/^\/+/, '')
        } catch (err) {
          send(res, 400, 'text/plain; charset=utf-8', 'bad path')
          return
        }
        if (!rel) {
          send(res, 404, 'text/plain; charset=utf-8', 'not found')
          return
        }
        const file = path.resolve(rootDir, rel)
        if (file !== rootDir && !file.startsWith(rootDir + path.sep)) {
          send(res, 403, 'text/plain; charset=utf-8', 'forbidden')
          return
        }
        return serveFile(res, file, cacheControlFor(rel))
      },
    })
  }
  serveTree(URL_PREFIX + '/assets', assetRoot)

  console.info('[fam-pet] 路由已注册：' + PING_PATH + ', /state, /config, /assets/*'
    + (hostFence ? '' : '（注意：宿主信任栅栏不可用，已启用回环校验）'))

  return { disposers }
}
