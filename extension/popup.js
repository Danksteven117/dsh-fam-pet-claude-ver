const $ = id => document.getElementById(id)

fetch('http://127.0.0.1:48217/v1/ping')
  .then(r => { if (!r.ok) throw 0; $('pet').textContent = '已连接'; $('pet').className = 'ok' })
  .catch(() => {
    $('pet').textContent = '未运行'
    $('pet').className = 'bad'
    $('hint').textContent = '没有连上桌宠：请先启动 FemmeSoule.exe（1.4.3 或更新版本）。'
  })

chrome.runtime.sendMessage({ type: 'status' }).then(last => {
  const s = last?.state
  if (!s) {
    $('state').textContent = '未检测到 claude.ai 页面'
    return
  }
  $('state').textContent = s.streaming ? '生成中' : (s.title || '待机')
  const pct = w => (w && Number.isFinite(w.utilization) ? `${w.utilization}%` : '—')
  $('five').textContent = pct(s.usage?.five_hour)
  $('week').textContent = pct(s.usage?.seven_day)
}).catch(() => {})
