param(
  [ValidateRange(1, 65535)]
  [int]$Port = 4319
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $root "data\studio-$Port.pid"
$mutex = [System.Threading.Mutex]::new($false, "AI-Agent-Studio-Codex-Launcher")
$locked = $false
try {
  try {
    $locked = $mutex.WaitOne([TimeSpan]::FromMinutes(10))
  } catch [System.Threading.AbandonedMutexException] {
    $locked = $true
  }
  if (-not $locked) { throw "Another Studio launcher is still running." }

  if (-not (Test-Path -LiteralPath $pidFile -PathType Leaf)) {
    Write-Host "No managed AI Agent Studio process on port $Port."
    return
  }

  $saved = Get-Content -LiteralPath $pidFile -Raw | ConvertFrom-Json
  $proc = Get-Process -Id $saved.pid -ErrorAction SilentlyContinue
  if ($proc) {
    try {
      if (-not $proc.HasExited) {
        # Hold the original process handle while checking its identity and stopping it.
        [void]$proc.Handle
        if (-not $proc.HasExited -and
            "$($proc.StartTime.ToUniversalTime().Ticks)" -eq $saved.startedUtcTicks) {
          $proc.Kill()
          if (-not $proc.WaitForExit(10000)) {
            throw "AI Agent Studio did not stop within 10 seconds."
          }
          Write-Host "Stopped AI Agent Studio on port $Port (PID $($proc.Id))." -ForegroundColor Green
        }
      }
    } catch {
      if (-not $proc.HasExited) { throw }
    } finally {
      $proc.Dispose()
    }
  }

  Remove-Item -LiteralPath $pidFile
} finally {
  if ($locked) { $mutex.ReleaseMutex() }
  $mutex.Dispose()
}
