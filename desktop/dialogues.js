import { BUILTIN, POOL_LABELS, DIALOGUE_KEYS } from '../assets/src/pet/lines.js'
import { MAX_BYTES, parsePools, planImport, readPools } from '../assets/src/shared/dialogues.js'

const serialize = pools => JSON.stringify(pools, null, 2) + '\n'

export function createDialogueEditor(root, invoke) {
  const page = document.createElement('section')
  page.className = 'line-editor'
  page.innerHTML = `
    <h4>台词库 <button data-do="back">返回设置</button></h4>
    <select aria-label="台词分类"></select>
    <div class="line-count"></div>
    <textarea aria-label="台词，一行一句" spellcheck="false" placeholder="一行一句"></textarea>
    <div class="line-row"><button data-do="reset">恢复本类默认</button><button class="save" data-do="save">保存本类</button></div>
    <div class="line-tools">
      <strong>本机台词文件</strong>
      <div class="line-row"><button data-do="load">重新加载</button><button data-do="import">导入 JSON</button><button data-do="export">导出 JSON</button></div>
      <input type="file" accept=".json" hidden>
      <strong>与 DSH 同步 · 可选</strong>
      <div class="line-row"><button data-do="send">发送到 DSH</button><button data-do="receive">接收 DSH</button></div>
      <small>先发送整本台词，再在另一端确认接收。未安装 DSH 也能独立编辑。</small>
    </div>
    <div class="line-status" role="status"></div>
    <div class="line-row" hidden><button data-do="cancel">取消</button><button class="save" data-do="confirm">确认覆盖</button></div>`
  root.appendChild(page)
  const find = selector => page.querySelector(selector)
  const select = find('select'), input = find('textarea'), picker = find('input')
  const status = find('.line-status'), confirmRow = status.nextElementSibling
  for (const key of DIALOGUE_KEYS) select.add(new Option(POOL_LABELS[key], key))
  let saved = {}, previous = null, problem = '', key = 'idle', busy = false, confirm = null
  const pool = name => saved[name] || BUILTIN[name]
  const dirty = () => input.value !== pool(key).join('\n')
  const show = msg => { status.textContent = msg }
  function refresh() {
    const count = input.value.split('\n').filter(s => s.trim()).length
    find('.line-count').textContent = (dirty() ? '未保存' : saved[key] ? '自定义' : '默认') +
      ' · ' + count + ' / 40 句 · 每句最多 200 字'
    select.disabled = busy || !!confirm || dirty()
    input.readOnly = busy || !!confirm || !!problem
    confirmRow.hidden = !confirm
    for (const b of page.querySelectorAll('button')) {
      const action = b.dataset.do
      b.disabled = busy || (!!confirm && !confirmRow.contains(b)) ||
        (dirty() && ['import', 'export', 'send', 'receive'].includes(action)) ||
        (!!problem && !['load', 'back', 'cancel', 'confirm'].includes(action))
    }
  }
  function fill() {
    input.value = pool(key).join('\n')
    refresh()
  }
  async function load() {
    try {
      const raw = await invoke('read_lines', { incoming: false })
      saved = raw === null ? {} : parsePools(raw)
      previous = raw
      problem = ''
      fill()
      show(raw === null ? '正在使用内置台词。保存后会在 EXE 旁创建 lines.json。' : '已加载 EXE 旁的 lines.json')
    } catch (e) {
      problem = 'lines.json 读取失败，保留原台词。' + (e.message || e) + '。修正文件后请重新加载。'
      show(problem)
      fill()
    }
  }
  async function save(next) {
    const text = serialize(next)
    await invoke('write_lines', { target: 'local', text, previous })
    previous = text
    saved = next
    fill()
    show('已保存到 lines.json，下一次气泡生效')
  }
  function ask(message, fn) {
    confirm = fn
    show(message)
    refresh()
    confirmRow.scrollIntoView({ block: 'nearest' })
  }
  function review(data, source) {
    const { next, changed } = planImport(BUILTIN, saved, data)
    if (!changed.length) return show('没有需要更新的分类')
    ask('用' + source + '覆盖桌面版的 ' + changed.length + ' 个分类？' +
      changed.map(k => POOL_LABELS[k]).join('、'), () => save(next))
  }
  async function run(fn) {
    if (busy) return
    busy = true
    refresh()
    try { await fn() } catch (e) { show(e.message || String(e)) }
    finally { busy = false; refresh() }
  }
  function hide() {
    delete root.dataset.lines
    if (confirm) show(problem)
    confirm = null
    refresh()
  }
  function back() {
    if (!root.dataset.lines) return false
    if (!busy) {
      if (confirm) { confirm = null; show(problem); refresh() }
      else hide()
    }
    return true
  }
  select.onchange = () => { key = select.value; fill(); show(problem) }
  input.oninput = () => { show(dirty() ? '先保存或重新加载，再切换分类。' : ''); refresh() }
  picker.onchange = () => {
    const file = picker.files[0]
    picker.value = ''
    if (file) run(async () => {
      if (file.size > MAX_BYTES) throw Error('文件不能超过 1 MB')
      review(parsePools(await file.text()), '所选文件')
    })
  }
  page.onclick = event => {
    const action = event.target.dataset.do
    if (!action || busy) return
    if (action === 'back' || action === 'cancel') return back()
    if (action === 'import') return picker.click()
    run(async () => {
      if (action === 'confirm') {
        const fn = confirm
        confirm = null
        await fn()
      } else if (action === 'save') {
        await save({ ...saved, ...readPools({ [key]: input.value.split('\n') }) })
      } else if (action === 'reset') {
        const next = { ...saved }
        delete next[key]
        ask('将「' + POOL_LABELS[key] + '」恢复为内置台词？', () => save(next))
      } else if (action === 'load') {
        if (dirty()) ask('放弃未保存的修改，重新读取 lines.json？', load)
        else await load()
      } else if (action === 'receive') {
        const raw = await invoke('read_lines', { incoming: true })
        if (raw === null) return show('还没有收到台词。请先在 DSH 台词库点「发送到桌面版」。')
        review(parsePools(raw, true), 'DSH 台词')
      } else if (action === 'send' || action === 'export') {
        const send = action === 'send'
        ask(send ? '更新本机发给 DSH 的整本台词副本？不会直接改动 DSH。' :
          '导出整本台词到 EXE 旁的 lines-export.json？同名文件会被替换。', async () => {
          await invoke('write_lines', { target: action, text: serialize({ ...BUILTIN, ...saved }) })
          show(send ? '已发送，在 DSH 台词库点「接收桌面版」即可。' : '已导出到 EXE 旁的 lines-export.json')
        })
      }
    })
  }
  return { load, pool, hide, back, open() {
    root.dataset.lines = '1'
    root.scrollTop = 0
    refresh()
  } }
}
