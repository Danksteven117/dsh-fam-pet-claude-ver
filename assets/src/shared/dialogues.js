import { DIALOGUE_KEYS } from './protocol.js'

export const MAX_BYTES = 1024 * 1024

// Reject invalid imports rather than silently truncating or clearing a pool.
export function readPools(input, complete = false) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('需要 JSON 台词对象')
  const out = {}
  for (const [key, rows] of Object.entries(input)) {
    if (key === '_readme' && typeof rows === 'string') continue
    if (!DIALOGUE_KEYS.includes(key)) throw Error('未知分类 ' + key.slice(0, 32))
    if (!Array.isArray(rows) || rows.some(s => typeof s !== 'string' || /[\r\n]/.test(s))) {
      throw Error(key + ' 需要单行文本数组')
    }
    const list = rows.map(s => s.trim()).filter(Boolean)
    if (!list.length || list.length > 40 || list.some(s => s.length > 200)) {
      throw Error(key + ' 需 1–40 句，每句最多 200 字')
    }
    out[key] = list
  }
  if (complete && DIALOGUE_KEYS.some(k => !out[k])) throw Error('同步文件缺少分类，请重新发送')
  return out
}

export function parsePools(text, complete = false) {
  if (new TextEncoder().encode(text).length > MAX_BYTES) throw Error('文件不能超过 1 MB')
  let value
  try { value = JSON.parse(text.replace(/^\uFEFF/, '')) } catch { throw Error('JSON 格式错误') }
  return readPools(value, complete)
}

// Only change pools present in the import. A full sync includes every pool.
export function planImport(base, saved, incoming) {
  const patch = {}
  const next = { ...saved }
  for (const [key, rows] of Object.entries(incoming)) {
    if (JSON.stringify(saved[key] || base[key]) === JSON.stringify(rows)) continue
    if (JSON.stringify(base[key]) === JSON.stringify(rows)) {
      patch[key] = []
      delete next[key]
    } else {
      patch[key] = next[key] = rows
    }
  }
  return { patch, next, changed: Object.keys(patch) }
}
