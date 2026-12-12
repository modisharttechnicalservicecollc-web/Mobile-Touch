<#
.SYNOPSIS
  Creates a verified, timestamped PostgreSQL custom-format backup for Mobile Touch.

.DESCRIPTION
  Supports both Supabase (DATABASE_URL: session pooler or direct connection string,
  NOT the transaction pooler on port 6543) and the future local PostgreSQL server
  (NATIVE_DATABASE_URL). Checks pg_dump major version against the server version
  before dumping, writes a .sha256 checksum file, optionally encrypts with 7-Zip
  AES-256 (required when copying to -ExternalDrivePath), and enforces 30-day
  retention only on files matching the Mobile Touch backup naming pattern.

  Never prints connection strings or passwords, including in error messages.
#>
[CmdletBinding()]
param(
  [ValidateSet("supabase", "local")]
  [string]$Target = "supabase",

  [string]$BackupDir = "",
  [int]$RetentionDays = 30,
  [switch]$Encrypt,
  [string]$ExternalDrivePath = ""
)

$ErrorActionPreference = "Stop"

$RepoRoot = Split-Path -Parent $PSScriptRoot
if (-not $BackupDir) {
  $BackupDir = Join-Path $RepoRoot "backups"
}

function Sanitize-Message {
  param([string]$Text)
  if (-not $Text) { return "" }
  $clean = $Text -replace "postgres(?:ql)?://[^\s'""]+", "[REDACTED_CONNECTION_STRING]"
  if ($env:BACKUP_ARCHIVE_PASSWORD) {
    $escapedPw = [regex]::Escape($env:BACKUP_ARCHIVE_PASSWORD)
    $clean = $clean -replace $escapedPw, "[REDACTED_PASSWORD]"
  }
  return $clean
}

function Read-DotEnvValue {
  param([string]$FilePath, [string]$Key)
  if (-not (Test-Path $FilePath)) { return "" }
  foreach ($line in Get-Content $FilePath) {
    $trimmed = $line.Trim()
    if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
    $idx = $trimmed.IndexOf("=")
    if ($idx -le 0) { continue }
    $k = $trimmed.Substring(0, $idx).Trim()
    if ($k -eq $Key) {
      $v = $trimmed.Substring($idx + 1).Trim()
      if (($v.StartsWith('"') -and $v.EndsWith('"')) -or ($v.StartsWith("'") -and $v.EndsWith("'"))) {
        $v = $v.Substring(1, $v.Length - 2)
      }
      return $v
    }
  }
  return ""
}

function Get-ToolCommand {
  param([string]$Name)
  $cmd = Get-Command $Name -ErrorAction SilentlyContinue
  if (-not $cmd) {
    throw "Required tool '$Name' was not found on PATH."
  }
  return $cmd.Source
}

try {
  $apiEnvPath = Join-Path $RepoRoot "apps\api\.env"
  $envVarName = if ($Target -eq "local") { "NATIVE_DATABASE_URL" } else { "DATABASE_URL" }
  $connString = [Environment]::GetEnvironmentVariable($envVarName)
  if (-not $connString) {
    $connString = Read-DotEnvValue -FilePath $apiEnvPath -Key $envVarName
  }
  if (-not $connString) {
    throw "Connection string environment variable '$envVarName' is not set."
  }

  # Reject Supabase transaction pooler (port 6543 or pgbouncer=true)
  if ($connString -match ":6543(/|\?|$)" -or $connString -match "pgbouncer=true") {
    throw "Transaction pooler detected. Use the Supabase session pooler (port 5432) or direct connection string in $envVarName for pg_dump."
  }

  $useEncryption = $Encrypt.IsPresent -or ($env:BACKUP_ENCRYPT -eq "true")
  if ($ExternalDrivePath -and -not $useEncryption) {
    throw "Encryption (-Encrypt) with BACKUP_ARCHIVE_PASSWORD is required when copying backups to an external drive."
  }

  $archivePassword = ""
  if ($useEncryption) {
    $archivePassword = [Environment]::GetEnvironmentVariable("BACKUP_ARCHIVE_PASSWORD")
    if (-not $archivePassword) {
      $archivePassword = Read-DotEnvValue -FilePath $apiEnvPath -Key "BACKUP_ARCHIVE_PASSWORD"
    }
    if (-not $archivePassword) {
      throw "Encryption requested, but BACKUP_ARCHIVE_PASSWORD is not set."
    }
    $sevenZipExe = Get-ToolCommand "7z"
  }

  $pgDumpExe = Get-ToolCommand "pg_dump"
  $psqlExe = Get-ToolCommand "psql"

  # 1. Compare pg_dump major version against PostgreSQL server major version
  $pgDumpVersionOutput = & $pgDumpExe --version 2>&1 | Out-String
  if ($pgDumpVersionOutput -notmatch "(\d+)\.") {
    throw "Unable to determine pg_dump version."
  }
  $pgDumpMajor = [int]$Matches[1]

  $prevPgConn = $env:PGCONNECT_TIMEOUT
  $env:PGCONNECT_TIMEOUT = "15"
  $serverVersionNumRaw = (& $psqlExe $connString -tAc "SHOW server_version_num;" 2>&1 | Out-String).Trim()
  $psqlExit = $LASTEXITCODE
  $env:PGCONNECT_TIMEOUT = $prevPgConn

  if ($psqlExit -ne 0 -or $serverVersionNumRaw -notmatch "^\d+$") {
    throw "Unable to query PostgreSQL server version before dumping."
  }
  $serverMajor = [math]::Floor(([int]$serverVersionNumRaw) / 10000)

  if ($pgDumpMajor -lt $serverMajor) {
    throw "pg_dump major version ($pgDumpMajor) is older than the PostgreSQL server major version ($serverMajor). Upgrade PostgreSQL client tools before backing up."
  }

  # 2. Prepare backup directory & timestamped custom-format dump
  New-Item -ItemType Directory -Force -Path $BackupDir | Out-Null
  $timestamp = Get-Date -Format "yyyyMMdd-HHmmss"
  $baseName = "mobile-touch-backup-$timestamp.dump"
  $dumpPath = Join-Path $BackupDir $baseName
  $shaPath = "$dumpPath.sha256"

  Write-Host "Starting PostgreSQL backup ($Target) using pg_dump v$pgDumpMajor (server v$serverMajor)..."
  $null = & $pgDumpExe --format=custom --no-owner --no-acl --file $dumpPath $connString 2>&1
  if ($LASTEXITCODE -ne 0 -or -not (Test-Path $dumpPath)) {
    if (Test-Path $dumpPath) { Remove-Item $dumpPath -Force -ErrorAction SilentlyContinue }
    throw "pg_dump failed with exit code $LASTEXITCODE."
  }

  $dumpHash = (Get-FileHash -Path $dumpPath -Algorithm SHA256).Hash.ToLowerInvariant()
  "$dumpHash  $baseName" | Set-Content -Path $shaPath -Encoding ASCII

  $finalArtifact = $dumpPath
  $finalSha = $shaPath

  # 3. Optional 7-Zip AES-256 encryption
  if ($useEncryption) {
    $encName = "$baseName.7z"
    $encPath = Join-Path $BackupDir $encName
    $encShaPath = "$encPath.sha256"

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $sevenZipExe
    $psi.Arguments = "a -t7z -mhe=on -mx=5 `"-p$archivePassword`" `"$encPath`" `"$dumpPath`" `"$shaPath`""
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.UseShellExecute = $false
    $psi.CreateNoWindow = $true

    $proc = [System.Diagnostics.Process]::Start($psi)
    $proc.WaitForExit()
    if ($proc.ExitCode -ne 0 -or -not (Test-Path $encPath)) {
      throw "7-Zip encryption failed with exit code $($proc.ExitCode)."
    }

    $encHash = (Get-FileHash -Path $encPath -Algorithm SHA256).Hash.ToLowerInvariant()
    "$encHash  $encName" | Set-Content -Path $encShaPath -Encoding ASCII

    Remove-Item $dumpPath, $shaPath -Force
    $finalArtifact = $encPath
    $finalSha = $encShaPath
  }

  # 4. Optional copy to external drive (encryption already enforced above)
  if ($ExternalDrivePath) {
    New-Item -ItemType Directory -Force -Path $ExternalDrivePath | Out-Null
    Copy-Item -Path $finalArtifact, $finalSha -Destination $ExternalDrivePath -Force
    Write-Host "Encrypted backup copied to external drive: $ExternalDrivePath"
  }

  # 5. Enforce retention ONLY on files matching Mobile Touch backup naming pattern
  $cutoff = (Get-Date).AddDays(-$RetentionDays)
  $pattern = "^mobile-touch-backup-\d{8}-\d{6}\.(dump|dump\.sha256|dump\.7z|dump\.7z\.sha256)$"
  $expired = Get-ChildItem -Path $BackupDir -File | Where-Object {
    $_.Name -match $pattern -and $_.LastWriteTime -lt $cutoff
  }
  foreach ($file in $expired) {
    Remove-Item -Path $file.FullName -Force
  }

  Write-Host "Backup completed: $(Split-Path -Leaf $finalArtifact)"
  Write-Host "Checksum file:    $(Split-Path -Leaf $finalSha)"
} catch {
  $safeMsg = Sanitize-Message -Text $_.Exception.Message
  Write-Error "Backup failed: $safeMsg"
  exit 1
}
