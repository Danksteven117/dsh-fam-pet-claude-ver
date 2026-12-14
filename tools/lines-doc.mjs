#!/usr/bin/env node
// dsh-fam-pet —— 把 assets/lines.json 渲染成给人读的 docs/LINES.md
//
// 用法：
//   node tools/lines-doc.mjs          # 生成/覆盖 docs/LINES.md
//   node tools/lines-doc.mjs --check  # 只检查是否与 json 同步（CI 用）
//
// 之所以「单向」：lines.json 是唯一的真相，LINES.md 只是便于通读和润色的视图。
// 润色时直接改 lines.json 即可，别在两个文件之间来回抄。

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const LINES_PATH = path.join(ROOT, 'assets', 'lines.json')
const DOC_PATH = path.join(ROOT, 'docs', 'LINES.md')

// 与 assets/src/pet/lines.js 保持一致（那份是运行时代码，这里不 import 以免带进浏览器依赖）
const POOL_ORDER = [
  'idle', 'think', 'happy', 'sad', 'drunk',
  'lowBalance', 'credited', 'peakTime', 'valleyTime',
  'turnEnd', 'turnInterrupted', 'error', 'compaction', 'toolSuccess', 'toolFail',
  'interact', 'interactSober', 'interactTipsy', 'interactDrunk', 'interactWasted',
  'blackout',
]

const HINTS = {
  idle: '闲着没事、清醒的时候在万魔殿吧台慢慢冒出来的话',
  think: '模型开始思考/推理时（她在吧台前洗乱玻璃小酒杯等你下注）',
  happy: '一轮干得漂亮（本轮顺利收尾、酒诡连成时穿插冒出）',
  sad: '出了岔子（失手扫兴、连环翻车时的吐槽）',
  drunk: '醉度到「上头」「烂醉」时的疯癫醉话',
  lowBalance: '余额跌破阈值（只播一次，恢复后重新武装）',
  credited: '余额上涨 / 从不足恢复（硬币充值到账）',
  peakTime: '进入峰价时段（打烊前的高价烈酒）',
  valleyTime: '进入谷价时段（万魔殿半价畅饮时间）',
  turnEnd: '一轮对话正常结束（举杯收局）',
  turnInterrupted: '一轮被中断（用户打断、扫兴收场）',
  error: '宿主抛出的错误事件（烈酒炸杯 / 蜡烛熄灭）',
  compaction: '激活会话触发上下文压缩（随机播 Puke_01 / Puke_02）',
  toolSuccess: '单次工具调用成功（酒诡奏效，有节流）',
  toolFail: '单次工具调用失败（酒诡失手，有节流）',
  interact: '点击桌宠时的通用池（和当前醉度阶段池合并抽取）',
  interactSober: '点击时：清醒（Stage A 优雅病娇）',
  interactTipsy: '点击时：微醺（Stage A+ 脸红粘人）',
  interactDrunk: '点击时：上头（Stage B 亢奋打破规则）',
  interactWasted: '点击时：烂醉（Stage C 歪头失焦、疯言疯语）',
  blackout: '醉度拉满进入狂醉（Stage C 呕心吐魂、画风彻底崩坏）',
}

const json = JSON.parse(fs.readFileSync(LINES_PATH, 'utf8'))
const pools = POOL_ORDER.filter((k) => Array.isArray(json[k]))
const total = pools.reduce((n, k) => n + json[k].length, 0)

const out = []
out.push('# 梵·醺儿台词库')
out.push('')
out.push('> 本文件由 `node tools/lines-doc.mjs` 从 [`assets/lines.json`](../assets/lines.json) 生成，**不要直接改这里**。')
out.push('> 要润色就改 `assets/lines.json`，然后 `node tools/lines-doc.mjs` 重新生成本文件。')
out.push('')
out.push(`当前共 **${pools.length}** 个池子、**${total}** 句台词。`)
out.push('')
out.push('## 怎么改')
out.push('')
out.push('1. 打开 `assets/lines.json`，每个池子是一个字符串数组；一行一句，照抄标点。')
out.push('2. 存成 UTF-8，**刷新 DSH 页面**即可看到效果（客户端以 `no-store` 拉 `assets/lines.json`，不用重新构建插件）。')
out.push('3. **DSH 设置 → 梵·醺儿 → 台词库** 中的修改保存在 `$DSH_HOME/.dshfam.json`，优先级高于 `assets/lines.json`。点「恢复默认」即可退回。')
out.push('4. 每句最多 200 字，单个池子最多 40 句，空行会被忽略。')
out.push('5. Windows 桌面版右键 → 台词库。修改保存在 EXE 旁的 `lines.json`，无需重新编译。两端可以[手动收发台词或导入导出 JSON](../desktop/README.md#台词库)。')
out.push('')
out.push('## 写作口径')
out.push('')
out.push('原台词参考：')
out.push('')
out.push('> 「亲爱的，死掉吧？死掉，然后永远和我在一起吧？」')
out.push('> 「我还是头一次被折腾得这么一塌糊涂，啊啊，你果然是最棒的甜心。」')
out.push('')
out.push('- 称呼：统一叫 `亲爱的`；病娇迎宾酒魔，黏人甜蜜里带着危险占有欲，越醉越疯癫。')
out.push('- 意象：万魔殿吧台、玻璃小酒杯、烈酒俄罗斯轮盘、99 度、酒诡卡（查验/恶魔的祝福/双杯双饮）、玛门君度、残机蜡烛、黑兔子、呕心吐魂、越醉越打破规则。')
out.push('- 语气：从清醒时的优雅病娇（Stage A），一路升级到上头亢奋（Stage B）和彻底画风崩坏的狂醉（Stage C）。')
out.push('- 长度：一句 8–32 字最舒服，气泡大概能放两行。')
out.push('')
out.push('---')
out.push('')

for (const key of pools) {
  const lines = json[key]
  out.push(`## ${key} — ${HINTS[key] || ''}`)
  out.push('')
  out.push(`\`${key}\` · ${lines.length} 句`)
  out.push('')
  for (const line of lines) out.push(`- ${line}`)
  out.push('')
}

const text = out.join('\n')
if (process.argv.includes('--check')) {
  const old = fs.existsSync(DOC_PATH) ? fs.readFileSync(DOC_PATH, 'utf8') : ''
  if (old.trim() !== text.trim()) {
    console.error('docs/LINES.md 与 assets/lines.json 不同步，请运行 node tools/lines-doc.mjs')
    process.exit(1)
  }
  console.log('docs/LINES.md 已同步')
  process.exit(0)
}

fs.mkdirSync(path.dirname(DOC_PATH), { recursive: true })
fs.writeFileSync(DOC_PATH, text, 'utf8')
console.log(`写入 ${DOC_PATH}（${pools.length} 池 / ${total} 句）`)
