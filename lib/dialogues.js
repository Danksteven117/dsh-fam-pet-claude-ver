import fs from 'node:fs/promises'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { MAX_BYTES, parsePools, readPools } from '../assets/src/shared/dialogues.js'

// Only the sender writes its own snapshot. Never locate or modify an EXE.
export async function exchangeDialogues(action, pools, base = process.env.LOCALAPPDATA) {
  if (!base || !path.isAbsolute(base)) throw Error('本机同步不可用，请使用 JSON 导入导出')
  const dir = path.join(base, 'FemmeSoule', 'Exchange')
  if (action === 'receiveLines') {
    let file
    try {
      file = await fs.open(path.join(dir, 'desktop.json'), 'r')
      if ((await file.stat()).size > MAX_BYTES) throw Error('文件过大')
      return parsePools(await file.readFile('utf8'), true)
    } catch (e) {
      if (e.code === 'ENOENT') throw Error('尚未收到台词，请先在桌面版点击「发送到 DSH」')
      throw Error('无法读取桌面版台词，请重新发送')
    } finally { await file?.close() }
  }
  if (action !== 'sendLines') throw Error('未知操作')
  const data = JSON.stringify(readPools(pools, true))
  if (Buffer.byteLength(data) > MAX_BYTES) throw Error('台词超过 1 MB')
  await fs.mkdir(dir, { recursive: true })
  const tmp = path.join(dir, randomUUID() + '.tmp')
  await fs.writeFile(tmp, data, { flag: 'wx' })
  try { await fs.rename(tmp, path.join(dir, 'dsh.json')) }
  finally { await fs.rm(tmp, { force: true }) }
}
