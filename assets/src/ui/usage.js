import { formatMoney } from '../shared/protocol.js'

function quota(window, now) {
  if (!Number.isFinite(window?.used_percent) || (window.resets_at && window.resets_at * 1000 <= now)) return '—'
  return Math.round(window.used_percent * 10) / 10 + '%'
}

export function codexUsage(s, now = Date.now()) {
  return {
    label: 'Codex', online: !!s, title: s?.title,
    metrics: [['5 小时已用', quota(s?.fiveHour, now)], ['每周已用', quota(s?.week, now)]],
  }
}

// Time until a window resets, rounded up to the minute so it never reads
// "0分" early: "50分后刷新", "1小时50分后刷新", "3天5小时后刷新".
export function countdown(resetsAt, now = Date.now()) {
  if (!Number.isFinite(resetsAt)) return null
  const minutes = Math.ceil((resetsAt * 1000 - now) / 60000)
  if (minutes <= 0) return null
  if (minutes <= 1) return '即将刷新'
  const d = Math.floor(minutes / 1440), h = Math.floor(minutes % 1440 / 60), m = minutes % 60
  if (d) return `${d}天${h ? h + '小时' : ''}后刷新`
  return `${h ? h + '小时' : ''}${m ? m + '分' : ''}后刷新`
}

// Limits are account-wide, so they show even without a live Claude Code session.
// A window past its reset has started over, so say so instead of a stale number.
function claudeQuota(window, now) {
  if (window?.resets_at && window.resets_at * 1000 <= now) return '已重置'
  return quota(window, now)
}

const LOGIN_HINT = '请在终端运行 claude 登录'

// `relogin` is the desktop's 「刷新登录」 state: { busy, text, until }.
// The button is offered only for an expired token; a missing credentials file
// needs a real login, so that case gets a hint instead.
export function claudeUsage(s, limits, now = Date.now(), relogin = null) {
  const five = limits?.fiveHour, week = limits?.week
  const fiveLeft = quota(five, now) === '—' ? null : countdown(five?.resets_at, now)
  const weekLeft = quota(week, now) === '—' ? null : countdown(week?.resets_at, now)
  // [label, value, hover hint, small trailing text]
  const metrics = [
    ['5 小时已用', claudeQuota(five, now), fiveLeft, fiveLeft],
    ['每周已用', claudeQuota(week, now), weekLeft],
  ]
  const recent = relogin?.text && now < relogin.until ? relogin.text : null
  let note = limits?.note === '需登录 Claude Code' ? LOGIN_HINT : limits?.note
  let action = null
  if (limits?.note === '凭据过期') {
    if (recent && !relogin.busy) note = recent
    action = relogin?.busy
      ? { id: 'relogin', label: '刷新中…', disabled: true }
      : { id: 'relogin', label: '刷新登录' }
  } else if (recent) {
    note = note ? note + ' · ' + recent : recent
  }
  if (note && !limits?.fiveHour && !limits?.week) metrics.splice(0, 2, ['额度', note])
  else if (note) metrics.push(['', note])
  return {
    label: 'Claude', online: !!s || !!(limits?.fiveHour || limits?.week || limits?.note),
    title: s ? s.title : '聊天', metrics, action,
  }
}

export function deepseekUsage(s) {
  const today = Number.isFinite(s?.today) ? formatMoney(s.today, 'CNY') : '—'
  const balance = s?.signedOut ? '未登录' : s?.stale ? '离线' :
    Number.isFinite(s?.balance) ? formatMoney(s.balance, s.currency) : '—'
  const period = s?.period === 'peak' ? '峰时' : s?.period === 'valley' ? '谷时' : '—'
  const tokens = Number.isFinite(s?.tokens) ? s.tokens.toLocaleString('zh-CN') + ' tokens' : ''
  const short = tokens ? new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(s.tokens) : ''
  return {
    label: 'DSH', online: !!s, title: s?.title,
    metrics: [['今日', short ? today + ' · ' + short + ' tokens' : today, tokens], ['余额', balance], ['', period]],
  }
}

// Titles come from local chats. Never interpolate them into HTML.
export function createUsage(parent, scope, onAction = null) {
  const root = document.createElement('div')
  root.className = 'fam-usage'
  parent.appendChild(root)
  let last = ''
  function add(target, tag, text) {
    const element = document.createElement(tag)
    if (text) element.textContent = text
    target.appendChild(element)
    return element
  }
  return function render(rows, settings = {}) {
    const title = scope === 'panel' || settings.bubbleTitle !== false
    const usage = scope === 'panel' || settings.bubbleUsage !== false
    const key = JSON.stringify([rows, title, usage])
    if (key === last) return
    last = key
    root.textContent = ''
    for (const row of rows) {
      if (scope === 'bubble' && !row.online) continue
      if (!title && !usage) break
      const block = add(root, 'div')
      block.className = 'fam-source'
      const line = add(block, 'div')
      line.className = 'fam-session'
      add(line, 'b', row.label)
      if (!row.online) add(line, 'span', '未连接')
      else if (title) {
        const name = row.title?.trim() || '未命名会话'
        add(line, 'span', name).title = name
      }
      if (!usage || !row.online) continue
      const metrics = title ? add(block, 'div') : line
      metrics.className = 'fam-metrics'
      for (const [label, value, hint, extra] of row.metrics) {
        const cell = add(metrics, 'span', label + ' ')
        if (hint) cell.title = hint
        add(cell, 'strong', value)
        if (extra) add(cell, 'small', ' · ' + extra).className = 'fam-left'
      }
      // Buttons only in the panel, where clicks reach the desktop app.
      if (row.action && onAction && scope === 'panel') {
        const button = add(metrics, 'button', row.action.label)
        button.type = 'button'
        button.className = 'fam-act'
        button.disabled = !!row.action.disabled
        button.addEventListener('click', () => onAction(row.action.id))
      }
    }
  }
}

export const USAGE_CSS = (id) => `
${id} .fam-usage {font:12px/1.55 "Microsoft YaHei UI","Microsoft YaHei",system-ui,sans-serif;color:#e5c6d9;font-variant-numeric:tabular-nums}
${id} .fam-source {border-top:1px solid #70445c;padding-top:6px;margin-top:6px}
${id} .fam-session, ${id} .fam-metrics {display:flex;align-items:center;gap:7px;min-width:0}
${id} .fam-session b {color:#ffadcf;font-size:12px}
${id} .fam-session>span {min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:#fff2f9}
${id} .fam-metrics {justify-content:space-between;flex-wrap:wrap;gap:1px 6px}
${id} .fam-metrics span {white-space:nowrap}
${id} .fam-metrics strong {color:#ffbfda}
${id} .fam-left {font-size:.9em;opacity:.75}
${id} .fam-act {font:inherit;font-size:11px;padding:1px 8px;border-radius:6px;border:1px solid #c0628d;background:#4b2c46;color:#ffe3f0;cursor:pointer}
${id} .fam-act:disabled {opacity:.6;cursor:default}
`
