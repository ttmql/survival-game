# ============================================================================
# 无头 Chrome/Edge 交互测试启动器。
# 用法：
#   powershell -ExecutionPolicy Bypass -File .\tests\run-browser-test.ps1
# 可选参数：
#   -Port    调试端口（默认 9333）
#   -Seed    测试种子（默认 1A2B3C4D）
#   -Profile Chrome 用户数据目录（默认 .chrome-cdp，测试后自动删除）
# 说明：URL 带 &mute=1，让 AudioDirector 跳过真实音频调度，保证时序稳定。
# ============================================================================

param(
  [int]$Port = 9333,
  [string]$Seed = "1A2B3C4D",
  [string]$Profile = ".chrome-cdp",
  [ValidateSet("browser-check.mjs", "buildings-browser.mjs", "rooms-browser.mjs", "water-browser.mjs", "inventory-browser.mjs", "debug-browser.mjs", "gift-browser.mjs", "farming-browser.mjs", "lucian-browser.mjs", "night-browser.mjs", "enderman-browser.mjs", "portal-browser.mjs", "performance-browser.mjs", "modes-browser.mjs", "caves-browser.mjs", "sound-browser.mjs")]
  [string]$CheckScript = "browser-check.mjs"
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$gamePath = Join-Path $root "index.html"
$profile = [System.IO.Path]::GetFullPath((Join-Path $root $Profile))
# The test profile is disposable, but it must stay in its dedicated workspace directory.
$profileName = Split-Path -Leaf $profile
if ((Split-Path -Parent $profile) -ne $root -or $profileName -notmatch '^\.chrome-cdp(?:-[a-zA-Z0-9_-]+)?$') {
  throw "The browser profile must be a .chrome-cdp directory directly inside the workspace."
}

$chromeCandidates = @(
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
)
$chrome = $chromeCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1

if (-not $chrome) {
  throw "Chrome or Edge was not found, so the browser test cannot run."
}

if (Test-Path -LiteralPath $profile) {
  Remove-Item -LiteralPath $profile -Recurse -Force
}

$resolvedGame = (Resolve-Path -LiteralPath $gamePath).Path
$gameUri = [System.Uri]$resolvedGame
$url = $gameUri.AbsoluteUri + "?seed=" + [Uri]::EscapeDataString($Seed) + "&mute=1"

$arguments = @(
  "--headless=new",
  "--no-sandbox",
  "--disable-gpu",
  "--disable-crash-reporter",
  "--disable-breakpad",
  "--no-first-run",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding",
  "--hide-scrollbars",
  "--window-size=1440,1000",
  "--force-device-scale-factor=1",
  "--remote-debugging-port=$Port",
  "--remote-allow-origins=*",
  "--user-data-dir=$profile",
  "about:blank"
)

New-Item -ItemType Directory -Path $profile -Force | Out-Null
$browserOut = Join-Path $profile "browser-stdout.log"
$browserErr = Join-Path $profile "browser-stderr.log"
$browser = Start-Process -FilePath $chrome -ArgumentList $arguments -WindowStyle Hidden -RedirectStandardOutput $browserOut -RedirectStandardError $browserErr -PassThru
Start-Sleep -Milliseconds 1600

try {
  & node (Join-Path $PSScriptRoot $CheckScript) $Port $url
  $exitCode = $LASTEXITCODE
}
finally {
  $previousPreference = $ErrorActionPreference
  $ErrorActionPreference = "SilentlyContinue"
  & node -e "const p=process.argv[1];Promise.race([fetch('http://127.0.0.1:'+p+'/json/version').then(r=>r.json()).then(v=>new Promise(res=>{if(!v?.webSocketDebuggerUrl)return res();const w=new WebSocket(v.webSocketDebuggerUrl);w.addEventListener('open',()=>{w.send(JSON.stringify({id:1,method:'Browser.close'}));setTimeout(()=>{try{w.close()}catch{}res()},250)});w.addEventListener('close',()=>res());w.addEventListener('error',()=>res())})),new Promise(r=>setTimeout(r,1500))]).catch(()=>{}).finally(()=>process.exit(0))" $Port 2>$null | Out-Null
  if ($browser -and -not $browser.HasExited) {
    [void]$browser.WaitForExit(1500)
  }
  if ($browser -and -not $browser.HasExited) {
    taskkill.exe /PID $browser.Id /T /F 2>$null | Out-Null
    Stop-Process -Id $browser.Id -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 300
  }
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    if (-not (Test-Path -LiteralPath $profile)) { break }
    Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
    if (Test-Path -LiteralPath $profile) { Start-Sleep -Milliseconds 300 }
  }
  $ErrorActionPreference = $previousPreference
}

exit $exitCode
