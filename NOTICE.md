# NOTICE

> **本项目（DSH 插件与 Windows 桌面版）是非官方同人作品 / This is an unofficial fan work.**
> 角色与游戏的一切权利归 **Alliance Arts Inc. / WHO YOU** 及原权利人所有。
> 本项目与官方无任何隶属、授权或背书关系。
> *A fan work of “Drunken Goddess Reflux” (Japanese title: PUKEY GODDESS SHOT TRICK). Not affiliated with or endorsed by Alliance Arts Inc. or WHO YOU.*

**本 NOTICE 不授予你对任何第三方素材的权利。** 代码按 MIT（见 `LICENSE`），角色与素材的权利仍在原权利人手里。

本项目目前有两个可运行的形态：

| 形态 | 位置 | 说明 |
|---|---|---|
| DSH 插件 | 仓库根目录（`lib/` + `assets/`） | 在 DeepSeek Harness 的 Web 界面里显示桌宠 |
| Windows 桌面版 | `desktop/`（Tauri 2 + WebView2） | 独立 EXE，直接读取本地 Codex 会话，可脱离 DSH 单独运行 |

---

## 1. 代码

`lib/`、`assets/src/`、`desktop/`、`tools/`、`tests/`、`cordis.patch.yml`、`locale/`、`docs/`
里本项目自己写的部分采用 **MIT**（见 [`LICENSE`](LICENSE)）。

**MIT 覆盖**：`lib/`、`assets/src/`、`desktop/` 的 Rust 与前端源码、`tools/`、`tests/`、
`cordis.patch.yml`、`locale/`、`docs/` 的文本、`README.md`、`CHANGELOG.md`、`package.json`。

**不在 MIT 范围**（权利归原权利人，见第 2、3 节）：`assets/pet/*.webm`、`assets/pet/poster.png`、
`icon.png`、`docs/preview/*.png`，以及角色「梵·醺儿 / Femme Soule」的一切形象。

若干实现思路参考了同机安装的 `dsh-closure-pet`（MIT，作者 FSYRG）：

- 拖拽期间的「交互冻结」（按下时拦 `pointerdown`/`mousedown`/`selectstart`，铺挡板，吞掉合成 click）
- `shell.overlay` / `settings.section` 插槽的注册形态
- 峰谷时段与 DeepSeek 计费的折算方式

这些部分按本项目需要重写，不是逐行复制。

## 2. 角色与游戏 IP

| 项 | 内容 |
|---|---|
| 游戏 | 《酒鬼女神的酒诡》/ *Drunken Goddess Reflux*（日文名 *PUKEY GODDESS SHOT TRICK*），Steam app 4150720 |
| 角色 | 梵·醺儿 / Femme Soule（地狱酒吧「万魔殿 Pandemonium」的迎宾酒魔） |
| 权利 | © Alliance Arts Inc. / WHO YOU 及原权利人。保留所有权利。 |
| 关系 | 本项目是个人同人作品，未获官方授权、背书或认可 |

## 3. 素材

`assets/pet/*.webm`（33 段角色动画）、`assets/pet/poster.png` 与 `icon.png` 都是官方素材的加工品：

- 动画取自游戏付费 DLC「Drunken Goddess Reflux - DIGITAL ARTWORKS」（数字画册）里的角色动画帧，
  经抠白底、统一画布、转成 VP9-alpha WebM；`icon.png` 取自数字画册里的成就图标（`Illust/Achievement/Achievement_14.png`）。
- 加工流程见 `tools/build-pet-assets.py`，`CLIPS` 表记录了每段动作对应的画册内素材名与用途。
- README 里的截图（`docs/preview/pet-hero.png`、`panel-ui.png`）是插件运行画面，同样含角色形象。
- **桌面版 EXE 内嵌同一批素材**：`desktop/build.mjs` 会把 33 段 WebM 与海报复制进 `desktop/web/pet/`，
  再由 Tauri 打进 `FemmeSoule.exe`。因此下面这些限制同样适用于桌面版，分发 EXE 时请连同本文件与
  `LICENSE` 一起提供。

**它们不在 MIT 授权范围内。** 可以：在本机用它跑这个插件/桌面版玩、改代码。不可以：把这些 WebM / 图标
再分发到素材站、Mod 站、其它项目；用于训练生成式 AI；铸成 NFT；用于商业用途。

如权利方提出异议，会立即移除相应素材。

## 4. 遵循的官方二创指引

本项目按 Alliance Arts 为《酒鬼女神的酒诡》单独发布的
[Fan Content & Streaming Guidelines](https://alliance-arts.co.jp/en/news-detail/2794/)
（2026-12-01 修订版）来做，相关条款原文摘录：

> “Always state clearly that your work is a fan work.”
> “Reposting or using official assets (images, voices, BGM, logos, etc.) as they are,
> or using them by tracing or similar methods (except screenshots and gameplay videos)” — **prohibited**
> “Using official assets to generate AI” / “Minting the Game or fan works as NFTs” — **prohibited**
> “Circumventing or altering the Game's technical protection measures” — **prohibited**

也就是说：

1. **必须标注这是同人作品** —— 本文件开头、[`README.md`](README.md)、`desktop/README.md` 与
   `assets/pet/NOTICE.md` 都做了声明。
2. 指引允许个人/同人社团非商业地制作与分发同人作品（含付费同人志、同人店、个人网店、社交媒体），
   但**把同人作品发布到 Steam / Epic / 主机商店 / 手机应用商店**不算同人活动，需要先联系官方。
   本项目只通过 GitHub 之类的代码托管与自建网盘链接自由分发，不属于上述商店渠道。
3. 素材不得原样再分发、不得喂给生成式 AI、不得铸成 NFT。

> 以上是对官方指引的理解，不构成法律意见；最终以官方日文原版为准（指引声明日文版优先）。

## 5. 数据与隐私

点击「检查更新」时，DSH 后端或桌面版会请求 GitHub 的公开接口 `https://api.github.com/repos/Danksteven117/dsh-fam-pet-claude-ver/releases/latest`。版本比较在本机完成，请求不附带本地版本、会话、余额或台词。GitHub 会收到 IP 地址等常规网络信息。点击「发布页」会另行打开 GitHub 网页。

本项目没有内置遥测。DSH 插件通过宿主接口获取状态和余额。桌面版在本机处理会话摘要，不调用 OpenAI 或 DeepSeek 的账号接口。桌面版会用本机 Claude Code 的登录令牌查询 Anthropic 的额度接口，见 5.2 节，可用 `FAM_CLAUDE_LIMITS=off` 关闭。

### 5.1 DSH 插件（Web 界面）

| 位置 | 内容 | 说明 |
|---|---|---|
| `$DSH_HOME/.dshfam.json` | 用户设置（余额阈值、闲时搭话节奏、台词库覆盖）、当日花费与 token 统计、醉度基线 | 宿主侧写入，可随时删除；删了下次启动会重建默认值 |
| `localStorage["dshfam-settings"]` | 显示类设置（大小、透明度、气泡、吸附、镜像、音量） | 存在浏览器/客户端本机 |
| `localStorage["dshfam-pos"]` | 桌宠位置与吸附锚点 | 同上 |
| `localStorage["dshfam-seen"]` | 「低余额提示已播过」「开屏引导已播过」这类一次性标记 | 同上 |

与桌面联动有关的数据流如下。

1. 前端轮询 DSH 宿主的 `/dsh-fam/state`（前台约每秒一次、后台约每五秒一次）。可用时会在请求头里带上当前会话标题和上下文百分比，即使桌面版没有启动也会发送给宿主。
2. 余额数字来自 DSH 账号服务的 `getBalance`。
3. 在 Windows 上，宿主随轮询探测命名管道 `\\.\pipe\dsh-fam-pet-v1-<用户名>`。没有网页轮询时，启用中的后端插件每两秒继续探测，最后选中的会话标题仅缓存在内存中。并发探测共享结果，单次超时 350 ms，最近在线时允许短暂重试。连通后只发送下列摘要，**不发送消息正文、会话 ID 或工具输出**。
   会话标题（最多 120 字）、上下文百分比、今日花费与 token 数、余额、峰谷时段、工作状态、
   成功/失败与报错计数、压缩次数、轮次结束计数和中断标志。

### 5.2 Windows 桌面版（`FemmeSoule.exe`）

**只读本地文件，不写入 Codex 或 Claude 的任何文件。**

| 读什么 | 说明 |
|---|---|
| `%USERPROFILE%\.codex\session_index.jsonl` | 会话索引，用于取会话标题 |
| `%USERPROFILE%\.codex\sessions\**\*.jsonl` | 从会话日志提取事件类型、时间戳、token 用量、模型上下文窗口、五小时与每周额度快照 |
| 环境变量 `CODEX_HOME` / `FAM_CODEX_THREAD` | 自定义 Codex 目录、指定追踪某个会话 ID（可选） |
| `%USERPROFILE%\.claude\projects\*\*.jsonl` | Claude Code 会话记录，提取事件类型、时间戳、token 用量、模型 ID、会话摘要/名称和项目文件夹名 |
| `%USERPROFILE%\.claude\.credentials.json` | 只取 Claude Code 的访问令牌及其过期时间，用于查询额度；不使用刷新令牌，不写回 |
| 进程列表 | 约每 2–5 秒判断一次是否存在 `claude.exe`，用于决定 Claude 是否在线和额度查询频率 |
| 顶层窗口列表 | 「仅随 Claude 显示」开启或休眠时，约每 2 秒枚举一次顶层窗口：只看是否可见、是否被系统隐藏、标题是否为空（不读取标题内容），以及所属进程的程序路径是否为 `claude.exe` |
| `%USERPROFILE%\.claude\projects` 下会话记录的修改时间 | 同上，判断 Claude Code 是否在最近 10 秒内有活动；只读修改时间，不读内容 |
| 环境变量 `CLAUDE_CONFIG_DIR` / `FAM_CLAUDE_SESSION` / `FAM_CLAUDE_CONTEXT` / `FAM_CLAUDE_LIMITS` | 自定义 Claude 目录、固定会话、上下文窗口、关闭额度查询（可选） |

**网络请求（Claude 额度）**：Claude 开着时约每 3 分钟、否则约每 10 分钟（被限流时 15 分钟）用 WinHTTP 向 `https://api.anthropic.com/api/oauth/usage` 发送一次 GET，携带 `Authorization: Bearer <令牌>`。只解析 `five_hour` 与 `seven_day` 的使用率和重置时间。禁止重定向与 Cookie，令牌不写日志、不进入 WebView。

**「刷新登录」（仅在你点击时）**：凭据过期时，右键面板里的「刷新登录」会以隐藏窗口运行一次你本机已安装的 Claude Code 命令行 `claude -p "ok"`（工作目录为 `%TEMP%\femmesoule-relogin`，最长 90 秒），由 Claude Code 自己刷新它的凭据。醺儿不读取刷新令牌、不写凭据文件；命令行的输出直接丢弃，不保存、不显示，只看退出码，随后重新读取访问令牌查询一次额度。这一次会消耗极少量额度，绝不会自动运行。

- 启动或切换会话时只读取文件**末尾最多 2 MiB**；之后每 5 秒按修改时间与大小挑选会话，每秒增量读取。
- 日志行可能包含对话正文、命令或工具输出。解析时忽略这些字段，不把它们交给桌面界面或另行保存。Claude 记录中仅检查用户文字是否以 `[Request interrupted by user` 开头来识别打断。
- 日志连续 10 分钟无活动则显示待机；历史日志（没有写入端握着）不算在线。

**写什么（都在本机）：**

| 位置 | 内容 |
|---|---|
| `FemmeSoule.WebView2/`（WebView2 用户数据目录） | 桌宠设置（大小、透明度、气泡、吸附、镜像、音量、跟随来源）以 localStorage 形式存在这里；同目录也放 WebView2 的运行时缓存 |
| 程序旁的 `lines.json` 和 `lines-export.json` | 手动保存的自定义台词及导出的完整台词库。程序启动时会尝试读取 `lines.json` |
| 本机端口 `127.0.0.1:48217` | 接收配套 Chrome 扩展发来的 claude.ai 状态（是否生成中、标签页标题、额度）以及 claude.ai 标签页编号列表（只有编号，不含网址或其他网站的标签）。只监听本机，只接受 `chrome-extension://` 来源的请求，不读取消息内容 |
| 注册表 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run\FemmeSoule` | 仅在右键菜单打开「开机自启」时写入程序路径，关闭时删除 |

**可选的台词同步**使用同一 Windows 用户的 `%LOCALAPPDATA%\FemmeSoule\Exchange\`。点击发送时，DSH 宿主写入 `dsh.json`，桌面版写入 `desktop.json`。文件以明文保存最近一次发送的完整台词库，不含会话摘要和其他设置。接收方手动读取并确认后才更新自己的台词。心跳不传台词。自行导出的 JSON 也包含完整台词，请留意其中的个人信息。

**与 DSH 的命名管道** `\\.\pipe\dsh-fam-pet-v1-<用户名>`：

- 管道按用户名命名，拒绝远程客户端，使用 Windows 默认访问权限。桌面版接收第 5.1 节的 DSH 摘要，不向 DSH 发送 Codex 会话信息。
- 双方没有额外校验对端进程身份。具有相应权限的本机程序可能冒充其中一端。请在可信的本机环境使用。

**会话标题可能包含提问原文。** 「状态跟随」只决定动作和醉度，锁定 DeepSeek 时仍会读取并显示在线 Codex 会话的摘要。录屏时可取消勾选「气泡会话名」和「气泡用量」。右键面板仍会显示两端摘要。若希望桌面版停止读取这些数据，请从托盘选择「退出」。

### 5.3 清理

- 插件：删掉 `.dshfam.json` 与浏览器 localStorage 里的 `dshfam-*` 键；
- 桌面版：退出后删除程序旁的 `FemmeSoule.WebView2/` 即可清除设置和缓存。
- 如需清除台词副本，请另行删除相应的自定义文件、导出文件和交换目录中的 `dsh.json`、`desktop.json`。
- 两端都不会在系统里留下服务、开机自启项或 Codex 钩子。

## 6. 第三方

**构建期：**

- `esbuild`（MIT）—— 打包前端 bundle
- `ffmpeg`（LGPL/GPL，取决于你的构建）—— 编码 VP9-alpha
- Pillow（HPND）、numpy（BSD）、scipy（BSD，可选）—— 抠图与图像处理

**运行期：**

- DSH 插件：宿主只用 Node 内置模块，客户端 bundle 自包含，不加载任何第三方包。
- 桌面版：内置 Tauri 2 运行时、WebView2（随 Windows 分发）及其 Rust 依赖。这些依赖各自的许可证
  以 `desktop/Cargo.lock` 与各 crate 的 `LICENSE` 为准；若要对外分发 EXE，请按相应许可证随附声明。

## 7. 免责

- 本项目按**「现状」**提供，不附带任何明示或暗示的担保（包括但不限于可用性、无错误、适合特定用途）。
- 使用、修改、分发本项目带来的任何后果由使用者自行承担；作者不对任何直接或间接损失负责。
- 素材的合法性取决于你所在司法辖区的法律与权利方的态度：**若权利方提出异议，请停止使用并删除相应素材**。
- 本 NOTICE 与 `LICENSE` 都不构成法律意见；涉及再分发或商业用途时，请自行咨询专业人士。
