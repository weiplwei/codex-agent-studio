# Smoke-test the Windows launcher against a disposable host, without closing Codex.
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$temp = Join-Path $root ('data\desktop-test-' + [guid]::NewGuid().ToString('N'))
$oldData = $env:STUDIO_DATA_DIR
$oldSessions = $env:STUDIO_CODEX_SESSIONS_DIR
$listener = [System.Net.Sockets.TcpListener]::new([System.Net.IPAddress]::Loopback, 0)
$listener.Start()
$port = $listener.LocalEndpoint.Port
$listener.Stop()
$pidFile = Join-Path $root "data\studio-$port.pid"
if (Test-Path -LiteralPath $pidFile) { throw 'Test port already managed' }
$dummy = $null
try {
  $env:STUDIO_DATA_DIR = Join-Path $temp 'data'
  $env:STUDIO_CODEX_SESSIONS_DIR = Join-Path $temp 'sessions'
  [void][System.IO.Directory]::CreateDirectory($env:STUDIO_CODEX_SESSIONS_DIR)
  $dummy = Start-Process -FilePath powershell.exe -ArgumentList '-NoProfile -Command "Start-Sleep -Seconds 45"' -WindowStyle Hidden -PassThru
  $start = Join-Path $PSScriptRoot 'start.ps1'
  $url = "http://127.0.0.1:$port"
  & $start -NoBrowser -Port $port -WatchProcessId $dummy.Id
  $health = Invoke-RestMethod "$url/api/health" -TimeoutSec 3
  if (-not $health.hostBound -or $health.edition -ne 'codex') { throw 'Missing host binding' }
  $node = Get-Process -Id $health.pid
  & $start -NoBrowser -Port $port -WatchProcessId $dummy.Id
  if ((Invoke-RestMethod "$url/api/health" -TimeoutSec 3).pid -ne $node.Id) { throw 'Duplicate service' }
  $dummy.Kill()
  [void]$dummy.WaitForExit(3000)
  if (-not $node.WaitForExit(8000)) { throw 'Service survived host shutdown' }
  # A stale PID record must not prevent a new launch.
  & $start -NoBrowser -Port $port -WatchProcessId $PID
  if ((Invoke-RestMethod "$url/api/health" -TimeoutSec 3).pid -eq $node.Id) { throw 'Stale PID' }
  Write-Host 'PASS: launch, reuse, host exit, restart'
} finally {
  if ($dummy -and -not $dummy.HasExited) { $dummy.Kill() }
  $env:STUDIO_DATA_DIR = $oldData
  $env:STUDIO_CODEX_SESSIONS_DIR = $oldSessions
  if (Test-Path -LiteralPath $pidFile) { & (Join-Path $PSScriptRoot 'stop.ps1') -Port $port }
  $data = [System.IO.Path]::GetFullPath((Join-Path $root 'data'))
  if ((Split-Path -Parent $temp) -eq $data -and (Split-Path -Leaf $temp) -match '^desktop-test-[a-f0-9]{32}$' -and (Test-Path -LiteralPath $temp)) {
    Remove-Item -LiteralPath $temp -Recurse -Force
  }
}
