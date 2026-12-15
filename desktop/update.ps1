# 梵·醺儿 Claude 版一键更新
# 从 GitHub Releases 下载最新的 FemmeSoule-*-win64.zip，替换本文件夹里的程序后重新启动。
# 保留 FemmeSoule.WebView2（设置）和 lines.json（自定义台词）。
#
#   双击同目录的 update.cmd，或在 PowerShell 里运行：
#   powershell -NoProfile -ExecutionPolicy Bypass -File .\update.ps1 [-Force]
param([switch]$Force)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
$repo = 'Danksteven117/dsh-fam-pet-claude-ver'
$dir = $PSScriptRoot
$exe = Join-Path $dir 'FemmeSoule.exe'

$headers = @{ 'User-Agent' = 'FemmeSoule-updater'; 'Accept' = 'application/vnd.github+json' }
$release = Invoke-RestMethod "https://api.github.com/repos/$repo/releases/latest" -Headers $headers
$asset = $release.assets | Where-Object { $_.name -like 'FemmeSoule-*-win64.zip' } | Select-Object -First 1
if (-not $asset) { throw "最新发布 $($release.tag_name) 里没有 Windows 压缩包" }

$versionFile = Join-Path $dir 'version.txt'
$current = if (Test-Path $versionFile) { (Get-Content $versionFile -Raw).Trim() } else { '' }
if (-not $Force -and $current -eq $release.tag_name) {
  Write-Host "已是最新版 $current"
  exit 0
}
Write-Host "更新 $(if ($current) { $current } else { '未知版本' }) -> $($release.tag_name)"

$work = Join-Path ([IO.Path]::GetTempPath()) ("FemmeSoule-update-" + [guid]::NewGuid())
New-Item -ItemType Directory $work | Out-Null
try {
  $zip = Join-Path $work $asset.name
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip -Headers @{ 'User-Agent' = 'FemmeSoule-updater' }
  $files = Join-Path $work 'files'
  Expand-Archive $zip $files
  if (-not (Test-Path (Join-Path $files 'FemmeSoule.exe'))) { throw '压缩包内容不完整，已取消更新' }

  # 只结束本文件夹里的那只醺儿，其他位置的副本不动。
  $running = Get-Process FemmeSoule -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -eq [IO.Path]::GetFullPath($exe)) }
  if ($running) {
    $running | Stop-Process
    $running | Wait-Process -Timeout 15 -ErrorAction SilentlyContinue
  }

  Get-ChildItem $files | Where-Object { $_.Name -notin @('lines.json', 'FemmeSoule.WebView2') } |
    Copy-Item -Destination $dir -Recurse -Force
  Unblock-File $exe -ErrorAction SilentlyContinue
  Write-Host "已更新到 $($release.tag_name)"
} finally {
  Remove-Item $work -Recurse -Force -ErrorAction SilentlyContinue
}
Start-Process $exe -WorkingDirectory $dir
