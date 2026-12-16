# dsh-fam-pet · 梵·醺儿

把《酒鬼女神的酒诡》（*Drunken Goddess Reflux*）里万魔殿的酒魔 **梵·醺儿 / Femme Soule**
请进 DeepSeek Harness，或让她在 Windows 桌面上陪你用 Claude、DeepSeek 和 Codex。

这次她喝的不是烈酒，是你这个会话里越堆越多的上下文。

> 本项目是《酒鬼女神的酒诡》的**非官方同人作品**，与 Alliance Arts / WHO YOU 无隶属或背书关系。
> *A fan work of “Drunken Goddess Reflux”. Not affiliated with or endorsed by the rights holders.*

<div align="center">
  <img src="docs/preview/pet-hero.png" alt="梵·醺儿桌宠在 DSH 里的实际运行效果：墨水气泡 + 桌宠" width="360" />
  <img src="docs/preview/panel-ui.png" alt="右键打开的设置面板：大小、透明度、气泡大小、吸附强度、音量、镜像" width="300" />
</div>

> [!WARNING]
> **素材不在开源许可内**：`assets/pet/*.webm` 与 `icon.png` 来自游戏官方素材
> ，权利归 **Alliance Arts / WHO YOU** 及原权利人，
> **不属于 MIT 授权**，不得再分发到素材站、不得训练 AI、不得铸造成 NFT、不得商用。
> 详见 [`NOTICE.md`](NOTICE.md)。

---

## 选择运行方式

| 想在哪里用 | 怎么开始 | 会跟随什么 |
|---|---|---|
| DSH 聊天界面 | 在「插件 → Add plugin」输入 `https://github.com/ste1lifex/dsh-fam-pet` | 当前激活的 DSH 会话 |
| Windows 桌面 | 在本仓库 [Releases](https://github.com/Danksteven117/dsh-fam-pet-claude-ver/releases/latest) 下载 `FemmeSoule-*-claude-win64.zip`，解压后双击 `FemmeSoule.exe`（需要 WebView2）；以后双击文件夹里的 `update.cmd` 一键更新 | Claude 桌面端与网页聊天（按额度变化）、Claude Code / 桌面端 Code 标签（按会话记录）、Codex、DSH，或在它们之间自动切换 |

只用 Claude 或 Codex 时，无需安装 DSH 或额外插件。桌面版根据本地日志活动判断正在使用的会话，多会话并行时可能与前台标签不同。

要跟随 DeepSeek，请在同一台 Windows 电脑、同一用户下启用新版 DSH 插件。只要 DSH 后端和插件仍在运行，关掉浏览器也能继续联动。桌面版启动后，网页里的醺儿会自动收起。单击系统托盘头像可暂时隐藏桌宠，右键选择「退出」后，网页里的醺儿会在几秒内回来。

**检查更新**可在桌面版右键菜单、系统托盘菜单或 DSH 的梵·醺儿设置页使用。点击后会将当前端的版本与 GitHub 最新正式版比较。可点「发布页」查看更新说明，程序不会自动下载或安装。

桌面版右键面板显示各端的会话名，Claude 账号的五小时和每周额度已用比例，DSH 今日花费、token 数、余额和峰谷时段，以及 Codex 五小时和每周额度的已用比例。录屏前可以关闭「气泡会话名」和「气泡用量」，打开菜单时仍能看到这些信息。详见[数据与隐私](NOTICE.md#5-数据与隐私)。

## 她能干什么

两端共用 33 段动画。下表列出 DSH 插件的触发条件，桌面版可触发的动作取决于所跟随的应用能提供哪些事件。
单元格里是画册里的动作名（`/` 表示随机取一个）。

| 触发位置 | 档位一 · <30%（清醒 / 微醺） | 档位二 · 30–60%（上头） | 档位三 · >60%（烂醉 / 狂醉） |
|---|---|---|---|
| 待机 `idle` | Standby_B01 | Standby_B02 | Standby_C03 |
| 思考 `think` | Result_A2 | Result_B2 | Result_B2 |
| 点击 `interact` | 0–14%：Proposal_A / ProposalAccepted_A<br>15–29%：Proposal_B / ProposalAccepted_B | Victory_B / ProposalAccepted_B / Proposal_B | 61–79%：Proposal_C / ProposalAccepted_C / Result_C<br>80–100%：Proposal_C / ProposalAccepted_C / Cheers_C1 / Result_C |
| 上下文压缩 `compaction` | 随机 Puke_01 / Puke_02 | 随机 Puke_01 / Puke_02 | 随机 Puke_01 / Puke_02 |
| 烧 token 喝酒 `drink` | 0–14%：Drink_A1<br>15–29%：Drink_A2 / Drink_A1 | Drink_B1 / Drink_B2 | 61–79%：Drink_B2 / Drink_C1<br>80–100%：Drink_C2 / Drink_C1 |
| 一轮结束 / 充值 `cheer` | Cheers_A | Cheers_B | 61–79%：Cheers_C2 / Cheers_B<br>80–100%：Cheers_C1 / Cheers_C2 |
| 被打断 / 余额见底 `interrupt` | Result_A1 | Result_B1 | 61–79%：Puke_03 / Result_B1<br>80–100%：Puke_02 / Puke_03 |
| 工具成功 `victory` | 0–14%：ProposalAccepted_A<br>15–29%：ProposalAccepted_B / Victory_B | Victory_B / ProposalAccepted_B | Result_C / ProposalAccepted_C |
| 工具失败 / 报错 `puke` | 0–14%：Puke_01 / Puke_03<br>15–29%：Puke_03 / Puke_01 | Puke_02 / Puke_01 | 61–79%：Puke_04 / Puke_02<br>80–100%：Puke_05 / Puke_04 |
| 开屏迎宾 `bow` | Bow | Proposal_B / Bow | 61–79%：Proposal_B / Cheers_B<br>80–100%：Cheers_C1 / Proposal_C |

- 单次烧 token ≥ 50k 时，前两档的喝酒改成 `Drink_A2`（烈酒上头那口）。
- 上下文占用超过 60% 且她正在待机时，点她会播 `Standby_C01` 并蠕动到另一侧。桌面版只在当前显示器内移动，右键可关闭「移动彩蛋」。
- 一次动作的冷却：压缩 4s、呕吐 14s、打断 6s、欢呼 10s、干杯 9s、喝酒 5.5s、点击 1.4s、迎宾 3s。
- 表里的动作名就是 `tools/build-pet-assets.py` 的 `CLIPS` 表里的 GIF 名（去掉 `FemmeSoule_` 前缀）；
  档位与片段池的对应写在 `assets/src/pet/machine.js` 的 `OVERLAY_POOLS` / `idleClipForContext()`。

## 设置入口

| 入口 | 怎么开 | 管什么 |
|---|---|---|
| **两端通用** | 右键点她身上 | 大小、透明度、气泡大小与驻留、常驻气泡、移动彩蛋、吸附强度、镜像、音效、音量、归位 |
| **DSH 插件** | 右键 → 报账 | 播报花费与余额 |
| **Windows 桌面版** | 右键角色或托盘头像 → 设置 | 状态跟随、气泡会话名与用量、始终置顶、仅随 Claude 显示、醉度按 5 小时额度、上下文窗口、开机自启、休眠（藏到托盘，打开 Claude 时自动出现）、退出。当前显示器有前台全屏应用时自动暂停 |
| **DSH 设置 → 梵·醺儿** | 设置里左栏 | 余额阈值、闲时闲聊节奏、**台词库** |

两端分别保存设置，可以手动同步台词库。

## 醉度是怎么算的

醉度取决于**所跟随会话的上下文占用**。DSH 使用输入框旁上下文圆环的同一数据源。Codex 用最近一次请求的 token 数除以模型上下文窗口来估算。Claude Code 会话用最近一次请求的输入（含缓存读写）与输出 token 之和除以上下文窗口；上下文窗口可在桌面版右键面板选择（自动 / 200K / 400K / 1M），自动时默认 200K、超过 200K 按 1M 计。没有 Claude Code 会话时（网页版或桌面端聊天），醉度按 Claude 的 5 小时额度已用比例计算。开启右键面板的「醉度按 5 小时额度」后，Code 会话也改按 5 小时额度计算，状态标签会注明「（额度）」。

| 阶段 | 上下文使用量 | 她的状态 |
|---|---|---|
| 清醒 | 0%–14% | 优雅病娇，说话最体面 |
| 微醺 | 15%–29% | 脸红粘人，语气开始发飘 |
| 上头 | 30%–60% | 亢奋摇摆，规则开始不算数 |
| 烂醉 | 61%–79% | 通红失焦、歪倒狂灌 |
| 狂醉 | 80%–100% | 画风崩坏：桌底飞举、仰倒融化、呕心吐魂 |

- 触发**上下文压缩**时，她会随机播 `Puke_01` 或 `Puke_02`；压缩后上下文占比下降，醉度也跟着自然回落醒酒。

## 台词

**只装桌面版也能改台词。** 右键角色 → 台词库，按场景选择分类，一行一句。保存后下一次触发该分类时生效。桌面版把自定义分类写在 EXE 旁的 `lines.json`，外部修改后点「重新加载」。[查看桌面版说明](desktop/README.md#台词库)

**同机双向同步**需要两端均为 1.2.0 或更高版本，且使用同一 Windows 用户。安装目录不限，两端无需同时运行。

| 方向 | 保存后在发送端选择 | 在接收端选择 |
|---|---|---|
| DSH → 桌面版 | DSH 设置 → 梵·醺儿 → 台词库 → 发送到桌面版 | 右键醺儿 → 台词库 → 接收 DSH |
| 桌面版 → DSH | 右键醺儿 → 台词库 → 发送到 DSH | DSH 设置 → 梵·醺儿 → 台词库 → 接收桌面版 |

发送会在本机保留一份完整副本。接收时核对差异分类后再确认，发送端的默认台词也可能覆盖接收端的自定义内容。建议先导出备份。只想更新部分分类时，可导入仅含这些分类的 JSON。跨电脑可使用「导出 JSON」和「导入 JSON」。

- **可编辑文件**：[`assets/lines.json`](assets/lines.json) —— 21 个池子、122 句，按触发场景分组。
- **人话版对照表**：[`docs/LINES.md`](docs/LINES.md) —— 由 `node tools/lines-doc.mjs` 从 json 生成，
  每个池子带一句「什么时候会说」的说明，适合通读和润色。
- **在界面里改**：DSH 设置 → 梵·醺儿 → 台词库，选池子、一行一句地改；
  这一份存进 `$DSH_HOME/.dshfam.json`，优先级高于 `assets/lines.json`，点「恢复默认」即可退回。
- 池子支持热更：客户端启动时以 `no-store` 拉 `assets/lines.json`，改完 `Ctrl+R` 就行。

写作口径（原台词参考）：

> 「亲爱的，死掉吧？死掉，然后永远和我在一起吧？」


## 安装 DSH 插件

在 **插件 → Add plugin** 里填仓库地址：

```text
https://github.com/ste1lifex/dsh-fam-pet
```

或者手动编辑 profile 的 `package.json`，加依赖并写进 `dsh.profile.bundles`：

```json
{
  "dependencies": { "dsh-fam-pet": "github:ste1lifex/dsh-fam-pet" },
  "dsh": { "profile": { "bundles": ["dsh-fam-pet"] } }
}
```

本地开发时把依赖换成目录路径：`"dsh-fam-pet": "link:<本仓库路径>"`，再 `node tools/build-client.mjs` 构建。

卸载：在插件管理里删掉这个 bundle，再删掉 `$DSH_HOME/.dshfam.json` 与浏览器 localStorage 里的 `dshfam-*` 即可。

## 项目结构

```text
├── cordis.patch.yml             # bundle 入口（一行 insert）
├── package.json                 # dsh.bundle.patch + dsh.client.platform=web
├── icon.png                     # 插件图标（角色面部）
├── locale/{zh,en}.json          # 插件管理里的标题/描述/详情路径
├── desktop/                     # Windows 桌面版源码、构建脚本与自检
├── lib/                         # DSH 宿主逻辑与客户端入口
│   ├── desktop.js               #   本机桌面版在线探测与状态摘要
│   ├── index.js                 #   装配：store + events + routes
│   ├── store.js                 #   运行时状态 / 花费 / 醉度 / 落盘 / 余额轮询
│   ├── events.js                #   DSH 事件订阅（session/event、tools/result…）
│   ├── routes.js                #   /dsh-fam/{ping,state,config,assets/*}
│   ├── period.js                #   峰谷时段（北京时间，含节假日表）
│   ├── billing.js               #   token → 元（纯函数）
│   └── client.js                #   esbuild 产出的自包含客户端 bundle（勿手改）
├── assets/
│   ├── lines.json               # ★ 台词库（改这里，刷新即生效）
│   ├── pet/*.webm               # 33 段 VP9-alpha 透明动画 + 海报 + NOTICE.md（运行必需的全部）
│   └── src/                     # 客户端源码（打包进 lib/client.js）
│       ├── client-entry.js      #   注册 shell.overlay / settings.section
│       ├── main.js              #   组合根：DOM、位置、事件接线
│       ├── core/                #   常量、本机设置、位置锚点、WebAudio 音效
│       ├── pet/                 #   播放器、状态机、台词
│       ├── render/hit-test.js   #   从海报 alpha 生成命中掩码
│       ├── ui/                  #   气泡、右键面板、DSH 设置页
│       ├── input/drag.js        #   点击 / 拖拽 / 右键（含交互冻结）
│       └── io/state.js          #   /state 轮询与事件差分
├── docs/
│   ├── DETAIL.md                # 插件管理详情页
│   └── LINES.md                 # 台词人话版（生成物）
├── tools/
│   ├── build-client.mjs         # 打 lib/client.js
│   ├── build-pet-assets.py      # GIF → 透明 WebM（抠白底 + 统一画布）
│   └── lines-doc.mjs            # lines.json → docs/LINES.md
└── tests/                       # Node 测试，Rust 测试随桌面版源码存放
```

## 开发

先在仓库根目录执行 `npm install --no-package-lock` 安装开发依赖。下表适用于 DSH 插件。为支持直接从 GitHub 安装，修改客户端源码后请同步更新仓库已有的 `lib/client.js`。修改共享代码也要按[桌面版构建步骤](desktop/README.md)验证。

| 改了什么 | 怎么生效 |
|---|---|
| `assets/src/**` | `node tools/build-client.mjs` → 刷新页面 |
| `assets/lines.json` | 刷新页面（不用构建） |
| `lib/*.js`（除 client.js） | 在插件管理里停用→启用，重读模块 |
| `cordis.patch.yml` | 重启 DSH |
| `assets/pet/*` | 重新跑 `python tools/build-pet-assets.py` → `node tools/build-client.mjs`（版本号会写进 manifest） |

从本地 `link:` 安装切到 `github:` 安装时，Windows 上 pnpm 可能报 `ERR_PNPM_EPERM`（旧链接占着目标路径）。
先 `remove_bundle` 再装；**更稳的做法是先在 `node_modules` 里手动删掉那个链接**，全新安装不会遇到。


```bash
npm run check
npm test                          # 计费、状态机、气泡、面板、双端联动与来源选择
node tools/lines-doc.mjs           # 重生成 docs/LINES.md
```

### 重新生成动画

重建需要你自己买的数字画册（DLC）解出来的素材目录：

```bash
python tools/build-pet-assets.py --artbook <DigitalArtbook 目录>   # 自动找里面的 GIF/
python tools/build-pet-assets.py --artbook <任意扁平 GIF 目录>      # 也直接认
python tools/build-pet-assets.py --artbook <画册> --only deal,puke_c   # 只重编某几段
```

输出到 `assets/pet/`（640×524、VP9-alpha、24fps）。

流程：按底色精确匹配抠掉白底 → 边缘 2px 做覆盖率反混合（避免深色界面上的白边）→
所有片段裁到同一画布（换状态时角色不跳）→ 交给 ffmpeg 编成 `libvpx-vp9 + yuva420p`，
成品落在 `assets/pet/`；`CLIPS` 表里每一行就是「哪支官方 GIF → 哪段动作、什么用途」。

## 已知边界

- DSH 插件只在 **Web 界面**（`shell.overlay`）显示，窄窗口里气泡会翻到她下方。桌面版目前仅验证了 Windows x64。
- 动画是 24fps 的竖构图半身，素材底边本来是齐的，界面用一层遮罩柔化；
  大小拉到 220% 会略微发虚（素材 640px 宽）。
- 不同动作的取景由素材决定，切换时她的「镜头大小」会有变化（游戏本体也是这样）。
- 余额来自宿主账号服务；未登录时气泡显示「未登录」，其它功能不受影响。
- 音效是 WebAudio 现场合成的三个短音（碰杯 / 气泡 / 打嗝），没有音频文件；浏览器拦截自动播放时，点她一下之后才响。
- `assets/lines.json` 与设置页的台词合并顺序：内置 → `lines.json` → 设置页覆盖，后者优先。

## 许可

| 范围 | 许可 |
|---|---|
| 代码（`lib/`、`assets/src/`、`desktop/`、`tools/`、`tests/` 等） | **MIT**，见 [`LICENSE`](LICENSE) |
| `assets/pet/*.webm`、`icon.png`（角色动画与形象） | **不在 MIT 范围内**，权利归 Alliance Arts / WHO YOU 及原权利人，仅限同人性质的个人使用 |
| `assets/lines.json`、`docs/`、`README` 的文字 | 随代码 MIT（其中角色台词属同人创作，角色仍归原权利人） |

- 本插件是**非官方同人作品**，遵循官方 [Fan Content & Streaming Guidelines](https://alliance-arts.co.jp/en/news-detail/2794/)：
  已按指引标注同人身份；**不用于训练生成式 AI / NFT / 商业用途**；不发布到 Steam / Epic / 主机 / 应用商店。
- 仓库里的官方素材是 `assets/pet/` 的 33 段成品动画（6.1 MB）、海报与 `icon.png`。
- 素材来源、官方指引条款与撤回承诺见 [`NOTICE.md`](NOTICE.md)。
- DSH 插件使用宿主和 Node 内置模块。桌面版使用 Tauri 2 与系统 WebView2 Runtime，依赖说明见 [NOTICE.md](NOTICE.md#6-第三方)。
