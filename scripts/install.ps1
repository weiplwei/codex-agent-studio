param(
  [switch]$IfNeeded
)

$ErrorActionPreference = "Stop"

$root = Split-Path -Parent $PSScriptRoot
Push-Location -LiteralPath $root
try {
  $node = Get-Command node.exe -ErrorAction SilentlyContinue
  if (-not $node) {
    throw "Node.js 20.11.0 or newer is required. Install Node.js LTS from https://nodejs.org/."
  }
  $nodeVersion = & $node.Source --version
  if ($LASTEXITCODE -ne 0 -or $nodeVersion -notmatch '^v(\d+\.\d+\.\d+)') {
    throw "Could not determine the installed Node.js version."
  }
  if ([version]$Matches[1] -lt [version]"20.11.0") {
    throw "Node.js 20.11.0 or newer is required. Found $nodeVersion."
  }

  $dependencies = @(
    "node_modules\.package-lock.json"
    "node_modules\.bin\tsc.cmd"
    "node_modules\@studio\shared\package.json"
    "node_modules\ws\package.json"
  )
  $artifacts = @(
    "packages\shared\dist\index.js"
    "packages\server\dist\cli.js"
    "packages\web\dist\index.html"
  )
  $missingDependencies = $dependencies | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) }
  $missingArtifacts = $artifacts | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) }

  if (-not $IfNeeded -or $missingDependencies -or $missingArtifacts) {
    $npm = Get-Command npm.cmd -ErrorAction SilentlyContinue
    if (-not $npm) {
      throw "npm.cmd was not found. Install Node.js with npm from https://nodejs.org/."
    }
    if (-not $IfNeeded -or $missingDependencies) {
      Write-Host "Installing workspace dependencies..." -ForegroundColor Cyan
      & $npm.Source ci
      if ($LASTEXITCODE -ne 0) { throw "npm ci failed (exit code $LASTEXITCODE)." }
    }

    Write-Host "Building AI Agent Studio..." -ForegroundColor Cyan
    & $npm.Source run build
    if ($LASTEXITCODE -ne 0) { throw "npm run build failed (exit code $LASTEXITCODE)." }
  }

  if (-not $IfNeeded) {
    Write-Host "Install complete. Run scripts\start.bat to launch AI Agent Studio." -ForegroundColor Green
  }
} finally {
  Pop-Location
}
