param(
  [Parameter(Mandatory)][string]$LegacyRepo,
  [Parameter(Mandatory)][string]$LegacyStorage,
  [Parameter(Mandatory)][string]$LegacyDataDirectory,
  [Parameter(Mandatory)][string]$DataDirectory,
  [Parameter(Mandatory)][string]$Storage,
  [string]$ProjectName = 'monolith-alpha-personal',
  [string]$VolumeName = 'monolith-alpha-personal_monolith_alpha_personal_pg'
)
$ErrorActionPreference = 'Stop'
foreach ($value in @($LegacyRepo, $LegacyStorage, $LegacyDataDirectory, $DataDirectory, $Storage)) {
  if (![IO.Path]::IsPathRooted($value)) { throw 'Migration paths must be absolute' }
}
$LegacyRepo = [IO.Path]::GetFullPath($LegacyRepo)
$LegacyStorage = [IO.Path]::GetFullPath($LegacyStorage)
$LegacyDataDirectory = [IO.Path]::GetFullPath($LegacyDataDirectory)
$DataDirectory = [IO.Path]::GetFullPath($DataDirectory)
$Storage = [IO.Path]::GetFullPath($Storage)
if ($ProjectName -notmatch '^[a-zA-Z0-9_-]+$' -or $VolumeName -notmatch '^[a-zA-Z0-9_.-]+$' -or !$VolumeName.StartsWith("${ProjectName}_", [StringComparison]::OrdinalIgnoreCase)) { throw 'Project and volume names must be valid and scoped to the selected Compose project' }
if ($DataDirectory -eq $Storage -or $DataDirectory.StartsWith("$Storage\", [StringComparison]::OrdinalIgnoreCase)) { throw 'DataDirectory and Storage must be separate directories' }
if (!(Test-Path (Join-Path $LegacyStorage 'docker-compose.yml'))) { throw 'Legacy personal Compose configuration is missing' }
$repoRoot = $LegacyRepo.TrimEnd('\') + '\'
$currentRepo = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../..')).TrimEnd('\') + '\'
foreach ($target in @($LegacyStorage, $LegacyDataDirectory, $DataDirectory, $Storage)) {
  if ($target.StartsWith($repoRoot, [StringComparison]::OrdinalIgnoreCase)) { throw 'Migration source and target data paths must remain outside both repository checkouts' }
  if ($target.StartsWith($currentRepo, [StringComparison]::OrdinalIgnoreCase)) { throw 'Migration source and target data paths must remain outside both repository checkouts' }
}
foreach ($source in @($LegacyStorage, $LegacyDataDirectory)) {
  $sourceRoot = $source.TrimEnd('\') + '\'
  foreach ($target in @($DataDirectory, $Storage)) { if ($target.StartsWith($sourceRoot, [StringComparison]::OrdinalIgnoreCase) -or $source.StartsWith(($target.TrimEnd('\') + '\'), [StringComparison]::OrdinalIgnoreCase)) { throw 'Migration targets must not overwrite the legacy source directories' } }
}
$docker = (Get-Command docker.exe -ErrorAction Stop).Source
$volume = & $docker volume ls --filter "name=^$([regex]::Escape($VolumeName))$" --format '{{.Name}}'
if ($LASTEXITCODE -ne 0) { throw 'Docker could not inspect database volumes' }
if (@($volume) -notcontains $VolumeName) { throw 'Legacy database volume is missing; refusing migration' }
# Check the root mount layout without mounting or changing the volume.
& $docker run --rm --network none --volume "${VolumeName}:/legacy:ro" --entrypoint sh pgvector/pgvector:pg17 -c 'grep -qx 17 /legacy/PG_VERSION && test -s /legacy/global/pg_control'
if ($LASTEXITCODE -ne 0) { throw 'Legacy volume does not contain a PostgreSQL cluster at its root; refusing empty replacement' }
$receipt = Join-Path $DataDirectory 'legacy-migration.json'
if (Test-Path $receipt) { throw 'Migration receipt already exists; refusing to repeat migration' }
if (Test-Path (Join-Path $DataDirectory 'database-layout.json')) { throw 'Database layout receipt already exists; refusing migration overwrite' }
if ((Test-Path $Storage) -and (Get-ChildItem -LiteralPath $Storage -Force | Measure-Object).Count -gt 0) { throw 'Target credential directory is not empty' }
if ((Test-Path $DataDirectory) -and (Get-ChildItem -LiteralPath $DataDirectory -Force | Measure-Object).Count -gt 0) { throw 'Target data directory is not empty' }
$files = @{
  'admin-password.secret' = 'admin-password.txt'
  'api-password.secret' = 'api-password.txt'
  'processor-password.secret' = 'processor-password.txt'
}
foreach ($pair in $files.GetEnumerator()) {
  $source = Join-Path $LegacyStorage $pair.Key
  if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw "Required legacy credential file is missing: $($pair.Key)" }
}
$backupSource = Join-Path $LegacyDataDirectory 'backup.secret'
if (!(Test-Path -LiteralPath $backupSource -PathType Leaf)) { throw 'Required legacy backup credential is missing' }
$providerSource = Join-Path $LegacyRepo '.personal-provider.env'
New-Item -ItemType Directory -Path $Storage -Force | Out-Null
New-Item -ItemType Directory -Path $DataDirectory -Force | Out-Null
$sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
foreach ($directory in @($Storage, $DataDirectory)) {
  & icacls.exe $directory '/inheritance:r' '/grant:r' "*${sid}:(OI)(CI)(F)" '*S-1-5-18:(OI)(CI)(F)' | Out-Null
  if ($LASTEXITCODE -ne 0) { throw 'Could not restrict migration directory permissions' }
}
foreach ($pair in $files.GetEnumerator()) { Copy-Item -LiteralPath (Join-Path $LegacyStorage $pair.Key) -Destination (Join-Path $Storage $pair.Value) }
# DPAPI protects backup.secret for this Windows owner. Preserve its credential
# value while converting to the current protected-directory file convention.
$secure = (Get-Content -LiteralPath $backupSource -Raw).Trim() | ConvertTo-SecureString
$backupPassword = [Net.NetworkCredential]::new('', $secure).Password
[IO.File]::WriteAllText((Join-Path $Storage 'backup-password.txt'), $backupPassword, [Text.Encoding]::ASCII)
if (Test-Path -LiteralPath $providerSource -PathType Leaf) { Copy-Item -LiteralPath $providerSource -Destination (Join-Path $DataDirectory 'provider.env') }
foreach ($preserve in @('owner.secret','admission.json','ai-paused')) {
  $old = Join-Path $LegacyDataDirectory $preserve
  $new = Join-Path $DataDirectory $preserve
  if ((Test-Path -LiteralPath $old -PathType Leaf) -and !(Test-Path -LiteralPath $new)) { Copy-Item -LiteralPath $old -Destination $new }
}
$record = [ordered]@{ format = 1; migratedAtUtc = [DateTime]::UtcNow.ToString('o'); projectName = $ProjectName; legacyRepo = $LegacyRepo; legacyStorage = $LegacyStorage; legacyDataDirectory = $LegacyDataDirectory; dataDirectory = $DataDirectory; storageDirectory = $Storage; databaseVolume = $VolumeName; pgData = '/var/lib/postgresql/data'; rollback = 'Legacy checkout, credential files and database volume were preserved; do not remove until the upgraded installation is verified.' }
$record | ConvertTo-Json | Set-Content -LiteralPath $receipt -Encoding utf8
@{ format = 1; state = 'ready'; projectName = $ProjectName; volumeName = $VolumeName; storageDirectory = $Storage; pgData = '/var/lib/postgresql/data' } | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $DataDirectory 'database-layout.json') -Encoding utf8
Write-Output 'Legacy personal layout prepared. The legacy checkout, credentials, and database volume remain intact for rollback.'
