param(
  [string]$Storage = (Join-Path $env:LOCALAPPDATA 'MonolithPersonal\storage'),
  [string]$ProjectName = $(if ($env:PERSONAL_COMPOSE_PROJECT) { $env:PERSONAL_COMPOSE_PROJECT } else { 'monolith-alpha-personal' }),
  [switch]$ProvisionDatabase,
  [switch]$RestoreTarget,
  [switch]$StartDatabase
)
$ErrorActionPreference = 'Stop'
if ($RestoreTarget -and (!$StartDatabase -or $ProvisionDatabase)) { throw 'RestoreTarget requires StartDatabase alone so the restore target stays empty' }

# Creates private, local-only PostgreSQL state. This is deliberately separate from
# the synthetic demo and never reads, imports, or resets an existing database.
$Storage = [IO.Path]::GetFullPath($Storage)
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
if ($Storage.Equals($Repo, [StringComparison]::OrdinalIgnoreCase) -or $Storage.StartsWith("$Repo\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep personal database credentials outside the repository' }
New-Item -ItemType Directory -Path $Storage -Force | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $Storage '/inheritance:r' '/grant:r' "*${sid}:(OI)(CI)(F)" '*S-1-5-18:(OI)(CI)(F)' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not restrict storage directory permissions' }

function New-RandomPassword {
  $bytes = New-Object byte[] 48
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
foreach ($name in @('admin','api','processor','backup')) {
  $path = Join-Path $Storage "$name-password.txt"
  if (!(Test-Path -LiteralPath $path)) {
    [IO.File]::WriteAllText($path, (New-RandomPassword), [Text.Encoding]::ASCII)
  }
}

$env:PERSONAL_STORAGE_DIR = $Storage
$env:PERSONAL_DB_PORT = if ($env:PERSONAL_DB_PORT) { $env:PERSONAL_DB_PORT } else { '55433' }
if ($StartDatabase) {
  $docker = (Get-Command docker.exe -ErrorAction Stop).Source
  & $docker compose --project-name $ProjectName --project-directory $Repo -f (Join-Path $PSScriptRoot 'compose.yaml') up -d --wait db
  if ($LASTEXITCODE -ne 0) { throw 'Docker Compose could not start the personal database' }
}
if (($ProvisionDatabase -or $StartDatabase) -and !$RestoreTarget) {
  if (!(Test-Path (Join-Path $Repo 'node_modules/pg'))) { throw 'Install repository dependencies with npm ci before provisioning' }
  $port = [int]$env:PERSONAL_DB_PORT
  $env:PERSONAL_ADMIN_DATABASE_URL = 'postgresql://monolith_alpha_admin:' + [Uri]::EscapeDataString((Get-Content -Raw (Join-Path $Storage 'admin-password.txt')).Trim()) + "@127.0.0.1:${port}/monolith_alpha_personal"
  foreach ($role in @('api','processor','backup')) {
    Set-Item -Path ("Env:PERSONAL_" + $role.ToUpperInvariant() + '_PASSWORD') -Value (Get-Content -Raw (Join-Path $Storage "$role-password.txt")).Trim()
  }
  try {
    & node.exe --import tsx (Join-Path $PSScriptRoot 'provision.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Database migrations or restricted role provisioning failed' }
  } finally {
    'PERSONAL_ADMIN_DATABASE_URL','PERSONAL_API_PASSWORD','PERSONAL_PROCESSOR_PASSWORD','PERSONAL_BACKUP_PASSWORD' | ForEach-Object { Remove-Item "Env:$_" -ErrorAction SilentlyContinue }
  }
}
Write-Output "Private personal storage initialized at $Storage"
