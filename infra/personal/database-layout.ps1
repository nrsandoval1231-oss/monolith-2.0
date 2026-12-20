function Get-PersonalClusterState([string]$VolumeName) {
  if ($VolumeName -notmatch '^[a-zA-Z0-9_.-]+$') { throw 'Invalid personal database volume name' }
  $docker = (Get-Command docker.exe -ErrorAction Stop).Source
  $found = & $docker volume ls --format '{{.Name}}'
  if ($LASTEXITCODE -ne 0) { throw 'Docker could not inspect personal database volumes' }
  if (@($found) -notcontains $VolumeName) { return 'missing' }
  & $docker run --rm --network none --volume "${VolumeName}:/layout:ro" --entrypoint sh pgvector/pgvector:pg17 -c 'grep -qx 17 /layout/PG_VERSION && test -s /layout/global/pg_control' | Out-Null
  if ($LASTEXITCODE -eq 0) { return 'cluster' }
  return 'empty-or-invalid'
}

function Assert-PersonalDatabaseLayout([string]$DataDirectory, [string]$Storage, [string]$ProjectName, [string]$VolumeName) {
  $path = Join-Path $DataDirectory 'database-layout.json'
  if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw 'Personal database layout receipt is missing; refusing to start the database' }
  try { $layout = Get-Content -LiteralPath $path -Raw | ConvertFrom-Json } catch { throw 'Personal database layout receipt is unreadable' }
  if ($layout.format -ne 1 -or $layout.state -ne 'ready' -or $layout.projectName -ne $ProjectName -or $layout.volumeName -ne $VolumeName -or [IO.Path]::GetFullPath($layout.storageDirectory) -ne [IO.Path]::GetFullPath($Storage) -or $layout.pgData -ne '/var/lib/postgresql/data') { throw 'Personal database layout receipt does not match this runtime; refusing startup' }
  if ((Get-PersonalClusterState $VolumeName) -ne 'cluster') { throw 'Configured personal database volume is missing or has no verified PostgreSQL cluster; refusing startup' }
}
