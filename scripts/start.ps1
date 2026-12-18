param(
  [switch]$NoBrowser,
  [switch]$CodexDesktop,
  [ValidateRange(0, 2147483647)]
  [int]$WatchProcessId = 0,
  [ValidateRange(1, 65535)]
  [int]$Port = 4319
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$dataDir = Join-Path $root "data"
$pidFile = Join-Path $dataDir "studio-$Port.pid"
$studioUrl = "http://127.0.0.1:$Port"
$healthUrl = "$studioUrl/api/health"

if ($CodexDesktop) {
  # Follow this invocation's ancestry. The desktop shell can be named ChatGPT.exe
  # or Codex.exe; Electron helpers and the app-server are not the UI host.
  $NoBrowser = $true
  $WatchProcessId = 0
  $cursor = $PID
  for ($depth = 0; $depth -lt 12 -and $cursor; $depth++) {
    $ancestor = Get-CimInstance Win32_Process -Filter "ProcessId=$cursor"
    if (-not $ancestor) { break }
    if ($ancestor.Name -in @("Codex.exe", "ChatGPT.exe") -and
        $ancestor.ExecutablePath -match '\\app\\(ChatGPT|Codex)\.exe$' -and
        $ancestor.CommandLine -notmatch '(?:^|\s)--type[= ]') {
      $WatchProcessId = $cursor
      break
    }
    $cursor = $ancestor.ParentProcessId
  }
  if (-not $WatchProcessId) { throw "Codex desktop host not found. Use start.bat for standalone mode." }
}
if ($WatchProcessId) {
  if ($WatchProcessId -lt 2) { throw "Invalid host PID." }
  $desktop = Get-Process -Id $WatchProcessId -ErrorAction Stop
  if ($desktop.HasExited) { throw "Studio host already exited." }
}

function Test-StudioHealth([int]$ProcessId, [bool]$RequireHost) {
  try {
    $health = Invoke-RestMethod -Uri $healthUrl -TimeoutSec 2 -MaximumRedirection 0
    if (-not ($health.ok -eq $true -and $health.edition -ceq "codex" -and
        $health.pid -eq $ProcessId)) { return $false }
    if ($RequireHost -and $health.hostBound -ne $true) { return $false }
    $entry = Invoke-WebRequest -UseBasicParsing -Uri "$studioUrl/" -TimeoutSec 2 -MaximumRedirection 0
    if ($entry.StatusCode -ne 200 -or $entry.Content -notmatch 'id="root"' -or
        $entry.Content -notmatch 'src="/assets/[A-Za-z0-9_.-]+\.js"') { return $false }
    # A missing Vite bundle can return the HTML fallback with HTTP 200.
    $assets = [regex]::Matches($entry.Content, '(?:src|href)="(/assets/[A-Za-z0-9_.-]+\.(js|css))"')
    foreach ($asset in $assets) {
      $url = $studioUrl + $asset.Groups[1].Value
      $expected = if ($asset.Groups[2].Value -eq 'js') { 'javascript' } else { 'text/css' }
      $response = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 3 -MaximumRedirection 0
      if ($response.StatusCode -ne 200 -or $response.RawContentLength -le 0 -or
          $response.Headers['Content-Type'] -notmatch $expected) { return $false }
    }
    return ($assets.Count -gt 0)
  } catch {
    return $false
  }
}

$mutex = [System.Threading.Mutex]::new($false, "AI-Agent-Studio-Codex-Launcher")
$locked = $false
try {
  try {
    $locked = $mutex.WaitOne([TimeSpan]::FromMinutes(10))
  } catch [System.Threading.AbandonedMutexException] {
    $locked = $true
  }
  if (-not $locked) { throw "Another Studio launcher is still running." }

  if (Test-Path -LiteralPath $pidFile -PathType Leaf) {
    $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
    $existing = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
    if ($existing -and -not $existing.HasExited -and
        "$($existing.StartTime.ToUniversalTime().Ticks)" -eq $saved.startedUtcTicks) {
      if (-not (Test-StudioHealth $existing.Id ([bool]$saved.hostPid))) {
        throw "Studio process $($existing.Id) is running but the health endpoint failed. See logs in $dataDir."
      }
      if ($WatchProcessId -and $saved.hostPid -ne $WatchProcessId) {
        Write-Host "Reusing an independently managed Studio. It will keep its original lifetime."
      }
      Write-Host "AI Agent Studio is already running at $studioUrl (PID $($existing.Id))." -ForegroundColor Green
      if (-not $NoBrowser) { Start-Process $studioUrl }
      return
    }
    Remove-Item -LiteralPath $pidFile
  }

  $listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, $Port)
  try {
    $listener.ExclusiveAddressUse = $true
    $listener.Start()
  } catch [System.Net.Sockets.SocketException] {
    throw "Cannot bind to $studioUrl. Choose an available port with -Port."
  } finally {
    $listener.Stop()
  }

  if ($CodexDesktop) {
    # Never install dependencies or run a build in an unrelated user task.
    if (-not (Test-Path -LiteralPath (Join-Path $root "packages\web\dist\index.html")) -or
        -not (Test-Path -LiteralPath (Join-Path $root "packages\server\dist\cli.js"))) {
      throw "Studio build missing. Run scripts\install.ps1 in the Studio workspace."
    }
  } else {
    & (Join-Path $PSScriptRoot "install.ps1") -IfNeeded
  }
  $node = Get-Command node.exe
  $distEntry = Join-Path $root "packages\server\dist\cli.js"
  $logOut = Join-Path $dataDir "studio-$Port-stdout.log"
  $logErr = Join-Path $dataDir "studio-$Port-stderr.log"
  [void][System.IO.Directory]::CreateDirectory($dataDir)

  $startParams = @{
    FilePath = $node.Source
    ArgumentList = '"' + $distEntry + '"'
    WorkingDirectory = $root
    WindowStyle = "Hidden"
    RedirectStandardOutput = $logOut
    RedirectStandardError = $logErr
    PassThru = $true
  }
  $previousHost = $env:STUDIO_HOST
  $previousPort = $env:STUDIO_PORT
  $previousBound = $env:STUDIO_HOST_BOUND
  $previousParent = $env:STUDIO_WATCH_PPID
  $previousAddress = $env:STUDIO_WATCH_LS_ADDRESS
  $proc = $null
  $ready = $false
  try {
    try {
      $env:STUDIO_HOST = "127.0.0.1"
      $env:STUDIO_PORT = "$Port"
      if ($WatchProcessId) {
        $env:STUDIO_HOST_BOUND = "1"
        $env:STUDIO_WATCH_PPID = "$WatchProcessId"
        $env:STUDIO_WATCH_LS_ADDRESS = $null
      }
      $proc = Start-Process @startParams
    } finally {
      $env:STUDIO_HOST = $previousHost
      $env:STUDIO_PORT = $previousPort
      $env:STUDIO_HOST_BOUND = $previousBound
      $env:STUDIO_WATCH_PPID = $previousParent
      $env:STUDIO_WATCH_LS_ADDRESS = $previousAddress
    }

    # Keep the original process handle through readiness checks and cleanup.
    [void]$proc.Handle
    @{ pid = $proc.Id; startedUtcTicks = "$($proc.StartTime.ToUniversalTime().Ticks)"; hostPid = $WatchProcessId } |
      ConvertTo-Json -Compress | Set-Content -LiteralPath $pidFile -Encoding ASCII

    $startup = [System.Diagnostics.Stopwatch]::StartNew()
    while (-not $proc.HasExited -and $startup.Elapsed.TotalSeconds -lt 20) {
      if (Test-StudioHealth $proc.Id ([bool]$WatchProcessId)) {
        $ready = $true
        break
      }
      Start-Sleep -Milliseconds 250
    }
    if (-not $ready) {
      throw "AI Agent Studio failed to start at $studioUrl. See $logErr and $logOut."
    }
  } finally {
    if ($proc) {
      if (-not $ready) {
        if (-not $proc.HasExited) {
          $proc.Kill()
          [void]$proc.WaitForExit(10000)
        }
        if ($proc.HasExited -and (Test-Path -LiteralPath $pidFile)) {
          Remove-Item -LiteralPath $pidFile
        }
      }
      $proc.Dispose()
    }
  }

  Write-Host "AI Agent Studio is running at $studioUrl." -ForegroundColor Green
  if (-not $NoBrowser) { Start-Process $studioUrl }
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
