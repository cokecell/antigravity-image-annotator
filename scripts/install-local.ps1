param(
  [string]$PluginName = 'image-annotator',
  [switch]$Copy
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$PluginsRoot = Join-Path $env:USERPROFILE '.gemini\config\plugins'
$TargetDir = Join-Path $PluginsRoot $PluginName

if (-not (Test-Path $PluginsRoot)) {
  New-Item -ItemType Directory -Path $PluginsRoot -Force | Out-Null
}

if (-not (Test-Path (Join-Path $RepoRoot 'dist\server.mjs')) -or -not (Test-Path (Join-Path $RepoRoot 'dist\app.html'))) {
  Write-Host 'Building plugin first...'
  Push-Location $RepoRoot
  try {
    npm run build
  } finally {
    Pop-Location
  }
}

if (Test-Path $TargetDir) {
  $item = Get-Item $TargetDir -Force
  if ($item.Attributes -band [IO.FileAttributes]::ReparsePoint) {
    cmd /c rmdir "$TargetDir"
  } else {
    Remove-Item -Path $TargetDir -Recurse -Force
  }
}

if ($Copy) {
  New-Item -ItemType Directory -Path $TargetDir -Force | Out-Null
  foreach ($rel in @('plugin.json', 'mcp_config.json', 'README.md', 'LICENSE', 'assets', 'dist', 'rules', 'skills')) {
    $src = Join-Path $RepoRoot $rel
    if (Test-Path $src) {
      Copy-Item -Path $src -Destination (Join-Path $TargetDir $rel) -Recurse -Force
    }
  }
  Write-Host "Copied plugin bundle to $TargetDir"
} else {
  cmd /c mklink /J "$TargetDir" "$RepoRoot" | Out-Null
  if ($LASTEXITCODE -ne 0) {
    throw "Failed to create directory junction ($TargetDir -> $RepoRoot)"
  }
  Write-Host "Linked plugin junction: $TargetDir -> $RepoRoot"
}
