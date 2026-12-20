param(
  [string]$Storage = (Join-Path $env:LOCALAPPDATA 'MonolithPersonal\storage'),
  [string]$ProjectName = $(if ($env:PERSONAL_COMPOSE_PROJECT) { $env:PERSONAL_COMPOSE_PROJECT } else { 'monolith-alpha-personal' }),
  [switch]$ProvisionDatabase,
  [switch]$RestoreTarget,
  [switch]$StartDatabase,
  [string]$DataDirectory
)
$ErrorActionPreference = 'Stop'
$layoutHelper = Join-Path $PSScriptRoot 'database-layout.ps1'
. $layoutHelper
if ($RestoreTarget -and (!$StartDatabase -or $ProvisionDatabase)) { throw 'RestoreTarget requires StartDatabase alone so the restore target stays empty' }
if (!$StartDatabase -and !$ProvisionDatabase) { throw 'Specify StartDatabase or ProvisionDatabase; credential-only initialization is not supported' }

# Creates private, local-only PostgreSQL state. This is deliberately separate from
# the synthetic demo and never reads, imports, or resets an existing database.
$Storage = [IO.Path]::GetFullPath($Storage)
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$DataDirectory = if ($DataDirectory) { [IO.Path]::GetFullPath($DataDirectory) } elseif ($env:PERSONAL_DATA_DIR) { [IO.Path]::GetFullPath($env:PERSONAL_DATA_DIR) } else { Join-Path $env:LOCALAPPDATA 'MonolithPersonal' }
if ($ProjectName -notmatch '^[a-zA-Z0-9_-]+$') { throw 'ProjectName must contain only letters, digits, hyphen or underscore' }
$layoutPath = Join-Path $DataDirectory 'database-layout.json'
$hadReceipt = Test-Path -LiteralPath $layoutPath -PathType Leaf
if ($hadReceipt) {
  try { $priorLayout = Get-Content -LiteralPath $layoutPath -Raw | ConvertFrom-Json } catch { throw 'Personal database layout receipt is unreadable' }
  if ($priorLayout.state -ne 'ready' -or $priorLayout.projectName -ne $ProjectName -or [IO.Path]::GetFullPath($priorLayout.storageDirectory) -ne $Storage) { throw 'Existing database layout is incomplete or mismatched; refusing initialization' }
  if ($env:PERSONAL_PG_VOLUME -and $env:PERSONAL_PG_VOLUME -ne $priorLayout.volumeName) { throw 'PERSONAL_PG_VOLUME does not match the protected layout receipt' }
  $env:PERSONAL_PG_VOLUME = $priorLayout.volumeName
} else {
  $env:PERSONAL_PG_VOLUME = if ($env:PERSONAL_PG_VOLUME) { $env:PERSONAL_PG_VOLUME } else { "${ProjectName}_personal_pg" }
  if ($env:PERSONAL_PG_VOLUME -notmatch '^[a-zA-Z0-9_.-]+$' -or !$env:PERSONAL_PG_VOLUME.StartsWith("${ProjectName}_", [StringComparison]::OrdinalIgnoreCase)) { throw 'Fresh volume must be a valid name scoped to this personal Compose project' }
  $docker = (Get-Command docker.exe -ErrorAction Stop).Source
  $candidates = @(@($env:PERSONAL_PG_VOLUME,"${ProjectName}_monolith_alpha_personal_pg","${ProjectName}_pgdata") | Select-Object -Unique)
  foreach ($candidate in $candidates) {
    $found = & $docker volume ls --format '{{.Name}}'
    if ($LASTEXITCODE -ne 0) { throw 'Docker could not inspect personal database volumes' }
    if (@($found) -contains $candidate) { throw "Legacy or prior personal database volume $candidate detected without a migration receipt; refusing fresh initialization." }
  }
  $privateArtifacts = @(
    (Join-Path $Storage 'admin-password.secret'),(Join-Path $Storage 'api-password.secret'),(Join-Path $Storage 'processor-password.secret'),(Join-Path $Storage 'backup.secret'),
    (Join-Path $Storage 'admin-password.txt'),(Join-Path $Storage 'api-password.txt'),(Join-Path $Storage 'processor-password.txt'),(Join-Path $Storage 'backup-password.txt'),
    (Join-Path $DataDirectory 'owner.secret'),(Join-Path $DataDirectory 'backup.secret'),(Join-Path $DataDirectory 'admission.json'),(Join-Path $DataDirectory 'ai-paused'),(Join-Path $DataDirectory 'deployment.json'),(Join-Path $DataDirectory 'provider.env'),(Join-Path $DataDirectory 'legacy-migration.json')
  )
  if ($privateArtifacts | Where-Object { Test-Path -LiteralPath $_ }) { throw 'Existing personal credentials or runtime artifacts detected without a database layout receipt; run explicit migration or recover the original receipt.' }
}
if ($ProvisionDatabase -and !$StartDatabase -and !$hadReceipt) { throw 'ProvisionDatabase requires an existing verified database-layout receipt; refusing an untracked database target.' }
if ($Storage.Equals($Repo, [StringComparison]::OrdinalIgnoreCase) -or $Storage.StartsWith("$Repo\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep personal database credentials outside the repository' }
if ($DataDirectory.Equals($Repo, [StringComparison]::OrdinalIgnoreCase) -or $DataDirectory.StartsWith("$Repo\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep personal runtime data outside the repository' }
if ($hadReceipt) { foreach ($name in @('admin','api','processor','backup')) { if (!(Test-Path -LiteralPath (Join-Path $Storage "$name-password.txt") -PathType Leaf)) { throw "Ready database layout is missing its $name credential; refusing to generate a replacement" } } }
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
foreach ($directory in @($Storage,$DataDirectory)) {
  New-Item -ItemType Directory -Path $directory -Force | Out-Null
  & icacls.exe $directory '/inheritance:r' '/grant:r' "*${sid}:(OI)(CI)(F)" '*S-1-5-18:(OI)(CI)(F)' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not restrict personal directory permissions' }
}

function New-RandomPassword {
  $bytes = New-Object byte[] 48
  $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
  [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_')
}
foreach ($name in @('admin','api','processor','backup')) {
  $path = Join-Path $Storage "$name-password.txt"
  if (!(Test-Path -LiteralPath $path) -and !$hadReceipt) {
    [IO.File]::WriteAllText($path, (New-RandomPassword), [Text.Encoding]::ASCII)
  }
}

$env:PERSONAL_STORAGE_DIR = $Storage
$env:PERSONAL_DB_PORT = if ($env:PERSONAL_DB_PORT) { $env:PERSONAL_DB_PORT } else { '55433' }
if ($StartDatabase) {
  $docker = (Get-Command docker.exe -ErrorAction Stop).Source
  if ($hadReceipt) {
    Assert-PersonalDatabaseLayout $DataDirectory $Storage $ProjectName $env:PERSONAL_PG_VOLUME
  } else {
    # The preflight above proved the selected and legacy-named volumes absent.
    # Keep an incomplete marker until Compose and cluster verification succeed.
    @{ format = 1; state = 'initializing'; projectName = $ProjectName; volumeName = $env:PERSONAL_PG_VOLUME; storageDirectory = $Storage; pgData = '/var/lib/postgresql/data' } | ConvertTo-Json | Set-Content -LiteralPath $layoutPath -Encoding utf8
    & $docker volume create $env:PERSONAL_PG_VOLUME | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the named personal database volume' }
  }
  $env:PERSONAL_STORAGE_DIR = $Storage
  & $docker compose --project-name $ProjectName --project-directory $Repo -f (Join-Path $PSScriptRoot 'compose.yaml') up -d --wait db
  if ($LASTEXITCODE -ne 0) { throw 'Docker Compose could not start the personal database' }
  if ((Get-PersonalClusterState $env:PERSONAL_PG_VOLUME) -ne 'cluster') { throw 'Database startup completed without a verified PostgreSQL cluster' }
  if (!$hadReceipt) { @{ format = 1; state = 'ready'; projectName = $ProjectName; volumeName = $env:PERSONAL_PG_VOLUME; storageDirectory = $Storage; pgData = '/var/lib/postgresql/data' } | ConvertTo-Json | Set-Content -LiteralPath $layoutPath -Encoding utf8 }
}
if ($ProvisionDatabase -and !$StartDatabase) { Assert-PersonalDatabaseLayout $DataDirectory $Storage $ProjectName $env:PERSONAL_PG_VOLUME }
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
