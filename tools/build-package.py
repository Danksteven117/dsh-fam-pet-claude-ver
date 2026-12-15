#!/usr/bin/env python3
"""打「网盘版」独立发行包：dist/dsh-fam-pet-<version>.zip

    python tools/build-package.py

产物：
  dist/dsh-fam-pet-<ver>/            解压即用的插件目录（含 INSTALL 说明）
  dist/dsh-fam-pet-<ver>.zip         给人传网盘的那个
  dist/dsh-fam-pet-<ver>.sha256.txt  校验值

打包内容 = 当前提交里 git 跟踪的**全部**文件 + 一份中文安装说明。
不做任何源码排除：代码是 MIT 的，发行包应当与 tag 内容一致，用户能拿去和 GitHub 对哈希。
构建产物（node_modules、dist/、desktop/target、desktop/web 等）本来就被 .gitignore 挡住，
不会出现在 git ls-files 里，因此无需额外过滤。
"""
import hashlib
import json
import os
import shutil
import subprocess
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

INSTALL = """dsh-fam-pet {ver}（DeepSeek Harness 桌宠插件·梵·醺儿）安装说明
=========================================================

【安装方式一：插件管理器（推荐）】
1. 把整个「{name}」文件夹解压到任意位置，建议放在英文路径下，例如：
      D:\\DSH\\plugins\\{name}
   （路径里尽量不要有空格或中文，省得后面手写配置出错）
2. 打开 DeepSeek Harness → 左侧「插件」→ 右上「Add plugin」→ 选择这个文件夹
3. 等它装完、出现在插件列表里并处于启用状态，右下角就会出现桌宠。

【安装方式二：手写 profile 配置】
1. 同上解压，记住完整路径，把反斜杠改成正斜杠，例如：
      D:/DSH/plugins/{name}
2. 编辑 %USERPROFILE%\\.dsh\\profiles\\desktop\\package.json：
   · dependencies 里加一行（注意 JSON 的逗号）：
        "dsh-fam-pet": "link:D:/DSH/plugins/{name}"
   · dsh.profile.bundles 数组里加一项：
        "dsh-fam-pet"
3. 保存后重启 DeepSeek Harness。

【装好后怎么用】
· 她会待在屏幕右下角，动作随当前会话的上下文占用切换：<30% 清醒 / 30–60% 上头 / >60% 烂醉
· 点她：互动；上下文 >60% 且她在待机时，会缩成桌底探头的样子慢速蠕动到屏幕另一侧（这是设计）
· 右键她：打开设置面板（大小、透明度、气泡、吸附、镜像、音量、报账、归位）
· 在设置页「梵·醺儿」中可检查更新、调整余额阈值和闲时搭话节奏、编辑台词库。
· 台词库是 assets/lines.json，改完刷新页面即生效

【台词库与桌面版联动】
· 更新插件后重启 DSH 后端并刷新网页。同一 Windows 用户下，只要后端和插件仍在运行，关闭浏览器后也能继续联动桌面版。
· 网页提供会话标题和上下文百分比。关页后继续跟随最后选中的会话，百分比失效时重新打开网页即可刷新。
· 在 DSH 设置 → 梵·醺儿 → 台词库中编辑、导入或导出台词。只用插件时无需安装桌面版。
· 两端都更新至 1.2.0 或更高版本后，同一 Windows 用户可以手动双向收发整本台词库。
· 先保存并发送，再在另一端接收。核对将被替换的分类后再确认，建议先导出备份。

【卸载】
· 插件管理里删掉 dsh-fam-pet
· 删除 %USERPROFILE%\\.dsh\\.dshfam.json 与浏览器 localStorage 里的 dshfam-* 键

【注意】
· 需要 DeepSeek Harness（Web 界面）。
· 本插件是《酒鬼女神的酒诡 / Drunken Goddess Reflux》的非官方同人作品，与 Alliance Arts Inc. / WHO YOU
  无隶属或背书关系。
· 代码按 MIT 开源；角色动画与图标来自本人已购正版 DLC 的加工，不在 MIT 许可范围内，
  禁止商用、再分发、AI 训练或 NFT。完整说明见 NOTICE.md。
· 版本 {ver}，更新日志见 CHANGELOG.md；仓库：https://github.com/ste1lifex/dsh-fam-pet
"""


def main() -> int:
    ver = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))["version"]
    name = "dsh-fam-pet-" + ver
    dist = os.path.join(ROOT, "dist")
    stage = os.path.join(dist, name)
    if os.path.exists(stage):
        shutil.rmtree(stage)
    os.makedirs(stage, exist_ok=True)

    tracked = subprocess.run(["git", "ls-files"], cwd=ROOT, capture_output=True,
                             text=True, encoding="utf-8").stdout.split("\n")
    copied = 0
    for rel in tracked:
        if not rel:
            continue
        src = os.path.join(ROOT, rel)
        if not os.path.isfile(src):
            continue
        dst = os.path.join(stage, rel)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(src, dst)
        copied += 1

    with open(os.path.join(stage, "安装说明.txt"), "w", encoding="utf-8-sig", newline="\r\n") as f:
        f.write(INSTALL.format(ver=ver, name=name))

    zip_path = os.path.join(dist, name + ".zip")
    if os.path.exists(zip_path):
        os.remove(zip_path)
    # 固定时间戳，保证同样内容打出同样 zip（校验值可复现）
    fixed = (2026, 12, 12, 0, 0, 0)
    with zipfile.ZipFile(zip_path, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        for base, _dirs, files in os.walk(stage):
            for fn in sorted(files):
                full = os.path.join(base, fn)
                arc = os.path.join(name, os.path.relpath(full, stage)).replace("\\", "/")
                info = zipfile.ZipInfo(arc, date_time=fixed)
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o644 << 16
                z.writestr(info, open(full, "rb").read(), compresslevel=9)

    sha = hashlib.sha256(open(zip_path, "rb").read()).hexdigest()
    with open(os.path.join(dist, name + ".sha256.txt"), "w", encoding="utf-8") as f:
        f.write(sha + "  " + name + ".zip\n")

    print("打包完成：" + zip_path)
    print("  文件数：" + str(copied + 1) + "（含 安装说明.txt）")
    print("  大小：" + "%.2f MB" % (os.path.getsize(zip_path) / 1024 / 1024))
    print("  sha256：" + sha)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
