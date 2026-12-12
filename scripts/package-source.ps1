param(
  [string]$OutputDir = (Join-Path (Split-Path -Parent $PSScriptRoot) "..")
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
$resolvedOutputDir = (Resolve-Path $OutputDir).Path
$zipPath = Join-Path $resolvedOutputDir "Mobile-Touch-source-$timestamp.zip"
$stagingDir = Join-Path ([System.IO.Path]::GetTempPath()) "mobile-touch-pkg-$timestamp"

$excludedDirs = @("node_modules", "dist", "backups", ".git")

function Should-Exclude([string]$fullPath) {
  $relative = $fullPath.Substring($repoRoot.Length).TrimStart("\", "/")
  $segments = $relative -split "[\\/]"
  foreach ($segment in $segments) {
    if ($excludedDirs -contains $segment) {
      return $true
    }
    if ($segment -like ".env*") {
      return $true
    }
  }
  if ($relative -like "*.zip") {
    return $true
  }
  return $false
}

try {
  New-Item -ItemType Directory -Path $stagingDir -Force | Out-Null

  Get-ChildItem -Path $repoRoot -Recurse -Force | ForEach-Object {
    if (Should-Exclude $_.FullName) {
      return
    }

    $relative = $_.FullName.Substring($repoRoot.Length).TrimStart("\", "/")
    $targetPath = Join-Path $stagingDir $relative

    if ($_.PSIsContainer) {
      New-Item -ItemType Directory -Path $targetPath -Force | Out-Null
    } else {
      $parentDir = Split-Path -Parent $targetPath
      if (-not (Test-Path $parentDir)) {
        New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
      }
      Copy-Item -Path $_.FullName -Destination $targetPath -Force
    }
  }

  if (Test-Path $zipPath) {
    Remove-Item $zipPath -Force
  }

  Compress-Archive -Path (Join-Path $stagingDir "*") -DestinationPath $zipPath -CompressionLevel Optimal
  Write-Host "Created clean source archive: $zipPath"
} finally {
  if (Test-Path $stagingDir) {
    Remove-Item -Path $stagingDir -Recurse -Force
  }
}
