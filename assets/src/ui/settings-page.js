// dsh-fam-pet —— DSH 设置页里的「梵·醺儿桌宠」分区
//
// 只放低频项：余额阈值、闲时搭话节奏、台词库。
// 显示类设置（大小/透明度/气泡/吸附/镜像/音效）在桌宠右键面板里。
//
// 所有修改都写到宿主：PUT /dsh-fam/config → $DSH_HOME/.dshfam.json。
// 台词库改完立刻对下一次气泡生效，不需要刷新页面。

import { DIALOGUE_KEYS, normalizeDialogues } from '../shared/protocol.js'
import { CONFIG_URL } from '../core/env.js'
import { RELEASE_PAGE } from '../shared/updates.js'
import { BUILTIN, POOL_LABELS, mergeLines } from '../pet/lines.js'
import { MAX_BYTES, parsePools, planImport, readPools } from '../shared/dialogues.js'

const S = {
  wrap: { display: 'flex', flexDirection: 'column', gap: '14px', padding: '4px 2px 8px' },
  card: {
    border: '1px solid color-mix(in srgb, currentColor 18%, transparent)',
    borderRadius: '10px',
    padding: '12px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: '10px',
  },
  row: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
  label: { flex: '0 0 132px', fontSize: '12px', opacity: 0.78 },
  input: {
    width: '108px', padding: '4px 7px', fontSize: '12px', borderRadius: '6px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit',
  },
  hint: { fontSize: '11.5px', lineHeight: 1.5, opacity: 0.62, flex: '1 1 100%', marginTop: '-4px' },
  select: {
    padding: '4px 7px', fontSize: '12px', borderRadius: '6px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit',
  },
  textarea: {
    width: '100%', minHeight: '132px', resize: 'vertical', boxSizing: 'border-box',
    padding: '8px 10px', fontSize: '12px', lineHeight: 1.7, borderRadius: '8px',
    border: '1px solid color-mix(in srgb, currentColor 26%, transparent)',
    background: 'color-mix(in srgb, currentColor 5%, transparent)',
    color: 'inherit', fontFamily: 'inherit',
  },
  btn: {
    padding: '5px 14px', fontSize: '12px', borderRadius: '7px', cursor: 'pointer',
    border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
    background: 'color-mix(in srgb, currentColor 8%, transparent)',
    color: 'inherit',
  },
  btnPrimary: {
    padding: '5px 14px', fontSize: '12px', borderRadius: '7px', cursor: 'pointer',
    border: '1px solid #f0a2c0', background: '#8d2b52', color: '#fff3f8',
  },
  status: { fontSize: '11.5px', opacity: 0.7 },
  dirty: { fontSize: '11.5px', color: '#ffb457' },
  title: { fontSize: '12px', fontWeight: 700, opacity: 0.9 },
}

const FOCUS_CSS = `
#dshfam-settings input:focus-visible,#dshfam-settings select:focus-visible,
#dshfam-settings textarea:focus-visible,#dshfam-settings button:focus-visible{
  outline:1px solid #f0a2c0;outline-offset:1px}
`

export function makeSettingsSection(React) {
  const h = React.createElement

  return function SettingsSection() {
    const [config, setConfig] = React.useState(null)
    const [update, setUpdate] = React.useState('')
    async function checkUpdates() {
      setUpdate('正在查询 GitHub…')
      try {
        const res = await fetch(CONFIG_URL, {
          method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Fam-Updates': '1' },
          body: JSON.stringify({ action: 'checkUpdates' }),
        })
        if (!res.ok) throw Error()
        setUpdate((await res.json()).message)
      } catch {
        setUpdate('检查失败，请稍后重试或查看发布页')
      }
    }
    const [draft, setDraft] = React.useState({})
    const [pool, setPool] = React.useState('idle')
    const [text, setText] = React.useState('')
    const [dirty, setDirty] = React.useState(false)
    const [paramStatus, setParamStatus] = React.useState('')
    const [linesStatus, setLinesStatus] = React.useState('')
    const [busy, setBusy] = React.useState(false)
    const [defaults, setDefaults] = React.useState(BUILTIN)
    const picker = React.useRef(null)

    React.useEffect(function () {
      let alive = true
      Promise.all([
        fetch(CONFIG_URL, { cache: 'no-store' }).then(r => r.ok ? r.json() : Promise.reject(Error())),
        fetch('/dsh-fam/assets/lines.json', { cache: 'no-store' }).then(r => r.json()).catch(() => null),
      ]).then(function ([json, remote]) {
          if (!alive || !json) return
          setDefaults(mergeLines(BUILTIN, remote))
          setConfig(json)
          const s = json.settings || {}
          setDraft({
            lowThreshold: s.lowThreshold,
            idleChatterMinutes: s.idleChatterMinutes,
            idleChatterChance: s.idleChatterChance,
          })
        })
        .catch(function () { if (alive) setParamStatus('读不到宿主配置（插件可能未启用）') })
      return function () { alive = false }
    }, [])

    React.useEffect(function () {
      const saved = (config && config.settings && config.settings.dialogues) || {}
      // 没被设置页覆盖过的池子，就把内置台词铺进来 —— 空框会让人以为「这里本来就没词」
      const override = saved && Array.isArray(saved[pool]) && saved[pool].length ? saved[pool] : null
      setText((override || defaults[pool] || []).join('\n'))
      setDirty(false)
    }, [pool, config, defaults])

    function save(patch, done) {
      setBusy(true)
      return fetch(CONFIG_URL, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...patch, linesRevision: config?.linesRevision }),
      })
        .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error(r.status === 409 ? '另一页面已更新，请重新打开设置' : 'HTTP ' + r.status)) })
        .then(function (json) {
          setConfig(json)
          if (patch.settings?.dialogues) {
            window.dispatchEvent(new CustomEvent('dshfam-lines-saved', {
              detail: { linesRevision: json.linesRevision, settings: { dialogues: json.settings.dialogues } },
            }))
          }
          if (done) done('已保存 ✓')
        })
        .catch(function (err) {
          if (done) done('保存失败：' + (err && err.message))
        })
        .finally(function () { setBusy(false) })
    }

    function num(key, label, hint, step) {
      return h('div', { style: S.row, key: key },
        h('label', { style: S.label, htmlFor: 'dshfam-' + key }, label),
        h('input', {
          id: 'dshfam-' + key,
          style: S.input,
          type: 'number',
          step: step || 1,
          value: draft[key] === undefined ? '' : draft[key],
          onChange: function (e) {
            const raw = e.target.value
            setDraft(Object.assign({}, draft, { [key]: raw === '' ? '' : Number(raw) }))
          },
        }),
        h('span', { style: S.hint }, hint)
      )
    }

    function commitNumbers() {
      const patch = {}
      for (const key of ['lowThreshold', 'idleChatterMinutes', 'idleChatterChance']) {
        const v = draft[key]
        if (v !== '' && Number.isFinite(Number(v))) patch[key] = Number(v)
      }
      save({ settings: patch }, function (msg) { setParamStatus(msg) })
    }

    /** 切换台词池前先问一句：未保存的修改会丢。 */
    function switchPool(next) {
      if (next === pool) return
      if (dirty) {
        const ok = typeof window !== 'undefined' && typeof window.confirm === 'function'
          ? window.confirm('「' + (POOL_LABELS[pool] || pool) + '」还有没保存的修改，切换会丢掉。继续吗？')
          : true
        if (!ok) return
      }
      setPool(next)
      setLinesStatus('')
    }

    function applyPool() {
      const list = text.split('\n').map(function (l) { return l.trim() }).filter(Boolean)
      try { readPools({ [pool]: list }) } catch (e) { setLinesStatus(e.message); return }
      const dialogues = {}
      dialogues[pool] = list
      save({ settings: { dialogues: dialogues } }, function (msg) {
        setLinesStatus(msg + '（' + list.length + ' 句）')
      })
    }

    function resetPool() {
      if (!window.confirm('将「' + POOL_LABELS[pool] + '」恢复为默认台词？当前修改会被清除。')) return
      const dialogues = {}
      dialogues[pool] = []
      save({ settings: { dialogues: dialogues } }, function (msg) {
        setLinesStatus(msg)
      })
    }

    const saved = (config && config.settings && config.settings.dialogues) || {}
    const savedCount = Object.keys(normalizeDialogues(saved)).length
    async function transfer(action, file) {
      if (dirty || busy || !config) return
      setBusy(true)
      try {
        const pools = mergeLines(defaults, saved)
        if (action === 'export') {
          const link = document.createElement('a')
          link.href = URL.createObjectURL(new Blob([JSON.stringify(pools, null, 2)], { type: 'application/json' }))
          link.download = 'lines.json'
          link.click()
          setTimeout(() => URL.revokeObjectURL(link.href), 30000)
          return
        }
        let incoming
        if (file) {
          if (file.size > MAX_BYTES) throw Error('文件不能超过 1 MB')
          incoming = parsePools(await file.text())
        } else {
          const send = action === 'sendLines'
          if (send && !window.confirm('更新本机发给桌面版的整本台词副本？不会直接改动桌面版。')) return
          const res = await fetch(CONFIG_URL, {
            method: 'PUT', headers: { 'Content-Type': 'application/json', 'X-Fam-Lines': '1' },
            body: JSON.stringify({ action, linesRevision: config.linesRevision, pools: send ? pools : undefined }),
          })
          const data = await res.json()
          if (!res.ok || !data.ok || data.settings) throw Error(data.error || '请更新 DSH 插件')
          if (send) return setLinesStatus('已发送，在桌面版台词库点「接收 DSH」即可')
          incoming = readPools(data.pools, true)
        }
        const { patch, changed } = planImport(defaults, saved, incoming)
        if (!changed.length) return setLinesStatus('没有需要更新的分类')
        if (!window.confirm('用' + (file ? '文件' : '桌面版') + '台词覆盖 DSH 的 ' + changed.length + ' 个分类？\n' + changed.map(k => POOL_LABELS[k]).join('、'))) return
        await save({ settings: { dialogues: patch } }, setLinesStatus)
      } catch (e) { setLinesStatus(e.message) }
      finally { setBusy(false) }
    }
    const locked = busy || dirty || !config
    const overridden = !!(saved && Array.isArray(saved[pool]) && saved[pool].length)
    const lineCount = text.split('\n').filter(function (l) { return l.trim() }).length

    return h('div', { id: 'dshfam-settings', style: S.wrap },
      h('style', { key: 'css' }, FOCUS_CSS),
      h('div', { style: S.card, key: 'updates' },
        h('div', { style: S.row },
          h('span', { style: S.title }, '梵·醺儿' + (config?.pluginVersion ? ' v' + config.pluginVersion : '')),
          h('button', { type: 'button', style: S.btn, disabled: !config || update === '正在查询 GitHub…', onClick: checkUpdates }, '检查更新'),
          h('a', { href: RELEASE_PAGE, target: '_blank', rel: 'noreferrer', style: S.btn }, '发布页')),
        h('div', { style: S.hint, 'aria-live': 'polite' }, update || '手动检查 GitHub 正式版，不会自动安装。')),

      h('div', { style: S.card, key: 'params' },
        h('div', { style: S.title }, '万魔殿酒局与计价'),
        h('div', { style: S.hint },
          '醉度直接同步当前激活会话的上下文使用量（%）：<30% 清醒/微醺（Standby_B01 · 思考 Result_A2）、30%–60% 上头（Standby_B02 · 思考 Result_B2）、>60% 烂醉/狂醉（Standby_C03），触发上下文压缩会自动吐酒醒酒。'),
        num('lowThreshold', '余额见底阈值（元）', '余额跌破这个数，醺儿就会催你续费（不然拿灵魂抵账哦）；默认 10。'),
        num('idleChatterMinutes', '闲时搭话间隔（分钟）', '0 = 安静陪你喝不主动开口；默认 12。'),
        num('idleChatterChance', '闲时搭话概率（0–1）', '到点了按这个概率开口撩你，默认 0.5。', 0.05),
        h('div', { style: S.row },
          h('button', { style: S.btnPrimary, type: 'button', disabled: locked, onClick: commitNumbers }, '保存参数'),
          h('span', { style: S.status }, paramStatus)
        )
      ),

      h('div', { style: S.card, key: 'lines' },
        h('div', { style: S.title }, '台词库'),
        h('div', { style: S.hint },
          '一行一句。可直接在这里调教醺儿的话术，或直接编辑 assets/lines.json（改完刷新页面即生效）。',
          savedCount ? ' 当前有 ' + savedCount + ' 个池子被设置页覆盖。' : ''),
        h('div', { style: S.row },
          h('label', { style: S.label, htmlFor: 'dshfam-pool' }, '选择池子'),
          h('select', {
            id: 'dshfam-pool',
            disabled: busy || !config,
            style: S.select,
            value: pool,
            onChange: function (e) { switchPool(e.target.value) },
          }, DIALOGUE_KEYS.map(function (key) {
            return h('option', { key: key, value: key }, (POOL_LABELS[key] || key) + '  ·  ' + key)
          })),
          h('span', { style: S.status }, overridden ? '已在本机覆盖' : '当前用内置台词')
        ),
        h('textarea', {
          style: S.textarea,
          disabled: busy || !config,
          value: text,
          spellCheck: false,
          'aria-label': '台词，一行一句',
          placeholder: '每行一句，空行会被忽略。',
          onChange: function (e) { setText(e.target.value); setDirty(true) },
        }),
        h('div', { style: S.row },
          h('button', { style: S.btnPrimary, type: 'button', disabled: busy || !config, onClick: applyPool }, '保存这个池子'),
          h('button', { style: S.btn, type: 'button', disabled: busy || !config, onClick: resetPool }, '恢复默认'),
          dirty ? h('span', { style: S.dirty }, '未保存') : null,
          h('span', { style: S.status }, '共 ' + lineCount + ' 句'),
          h('span', { style: S.status, role: 'status' }, linesStatus)
        ),
        h('div', { style: S.hint }, '每类最多 40 句，每句最多 200 字。请先保存，再发送整本台词库。同一 Windows 用户可在另一端确认接收，无需同时运行。'),
        h('div', { style: S.row },
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('sendLines') }, '发送到桌面版'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('receiveLines') }, '接收桌面版'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => transfer('export') }, '导出 JSON'),
          h('button', { style: S.btn, type: 'button', disabled: locked, onClick: () => picker.current.click() }, '导入 JSON'),
          h('input', { type: 'file', hidden: true, ref: picker, accept: '.json', onChange: e => {
            const file = e.target.files[0]
            e.target.value = ''
            if (file) transfer('import', file)
          } })
        )
      )
    )
  }
}
