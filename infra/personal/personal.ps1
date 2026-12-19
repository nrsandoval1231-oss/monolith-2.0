param(
  [Parameter(Mandatory)]
  [ValidateSet('initialize','start','stop','restart','status','run','backup','deletions','install-tasks','owner-password','pause-ai','resume-ai')]
  [string]$Action,
  [string]$DataDirectory
)
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$Data = if ($DataDirectory) { [IO.Path]::GetFullPath($DataDirectory) } elseif ($env:PERSONAL_DATA_DIR) { [IO.Path]::GetFullPath($env:PERSONAL_DATA_DIR) } else { Join-Path $env:LOCALAPPDATA 'MonolithPersonal' }
if ($Data.Equals($Repo, [StringComparison]::OrdinalIgnoreCase) -or $Data.StartsWith("$Repo\", [StringComparison]::OrdinalIgnoreCase)) { throw 'Keep personal runtime settings outside the repository' }
$ConfigPath = Join-Path $Data 'deployment.json'
$Deployment = if (Test-Path -LiteralPath $ConfigPath -PathType Leaf) { Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
if (!$env:PERSONAL_IPHONE_DNS_NAME -and $Deployment.iphoneDnsName) { $env:PERSONAL_IPHONE_DNS_NAME = $Deployment.iphoneDnsName }
if (!$env:PERSONAL_STORAGE_DIR -and $Deployment.storageDirectory) { $env:PERSONAL_STORAGE_DIR = $Deployment.storageDirectory }
if (!$env:PERSONAL_DB_PORT -and $Deployment.databasePort) { $env:PERSONAL_DB_PORT = [string]$Deployment.databasePort }
if (!$env:PERSONAL_BIND_PORT -and $Deployment.bindPort) { $env:PERSONAL_BIND_PORT = [string]$Deployment.bindPort }
if (!$env:PERSONAL_COMPOSE_PROJECT -and $Deployment.composeProject) { $env:PERSONAL_COMPOSE_PROJECT = $Deployment.composeProject }
$Storage = if ($env:PERSONAL_STORAGE_DIR) { [IO.Path]::GetFullPath($env:PERSONAL_STORAGE_DIR) } else { Join-Path $Data 'storage' }
$Task = 'Monolith Personal runtime'
$Book = 'monolith_alpha_personal'
$OriginPort = 9443
$DatabasePort = if ($env:PERSONAL_DB_PORT) { [int]$env:PERSONAL_DB_PORT } else { 55433 }
$BindPort = if ($env:PERSONAL_BIND_PORT) { [int]$env:PERSONAL_BIND_PORT } else { 13002 }
$ProjectName = if ($env:PERSONAL_COMPOSE_PROJECT) { $env:PERSONAL_COMPOSE_PROJECT } else { 'monolith-alpha-personal' }
if ($ProjectName -notmatch '^[a-zA-Z0-9_-]+$') { throw 'PERSONAL_COMPOSE_PROJECT must contain only letters, digits, hyphen or underscore' }
$Target = "http://127.0.0.1:$BindPort"
$Node = (Get-Command node.exe).Source
$KeyPath = Join-Path $Data 'provider.env'
$ReadyPath = Join-Path $Data 'admission.json'
$RuntimePath = Join-Path $Data 'runtime.json'
$PausedPath = Join-Path $Data 'ai-paused'

function Invoke-Checked([string]$Executable, [string[]]$Arguments) {
  & $Executable @Arguments
  if ($LASTEXITCODE -ne 0) { throw "$Executable failed with exit $LASTEXITCODE" }
}

function Set-PrivateDirectory {
  New-Item -ItemType Directory -Path $Data -Force | Out-Null
  $sid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
  Invoke-Checked icacls.exe @($Data, '/inheritance:r', '/grant:r', "*${sid}:(OI)(CI)(F)", '*S-1-5-18:(OI)(CI)(F)') | Out-Null
}

function Save-Secret($Path, $Value) {
  ConvertTo-SecureString $Value -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $Path -Encoding ascii
}

function Read-Secret($Path) {
  $secret = (Get-Content -LiteralPath $Path -Raw).Trim() | ConvertTo-SecureString
  [Net.NetworkCredential]::new('', $secret).Password
}

function New-Password {
  $bytes = New-Object byte[] 32
  $random = [Security.Cryptography.RandomNumberGenerator]::Create()
  try { $random.GetBytes($bytes) } finally { $random.Dispose() }
  [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

function Tailnet {
  $state = Invoke-Checked tailscale.exe @('status', '--json') | ConvertFrom-Json
  if ($state.BackendState -ne 'Running') { throw 'Tailscale must be connected' }
  $phoneName = $env:PERSONAL_IPHONE_DNS_NAME
  if (!$phoneName) { throw 'Set PERSONAL_IPHONE_DNS_NAME to the exact enrolled iPhone Tailscale DNS name' }
  $phoneName = $phoneName.TrimEnd('.').ToLowerInvariant()
  $phone = @($state.Peer.PSObject.Properties.Value | Where-Object { $_.DNSName.TrimEnd('.').ToLowerInvariant() -eq $phoneName -and $_.UserID -eq $state.Self.UserID })
  if ($phone.Count -ne 1) { throw 'Expected exactly one configured iPhone on the owner account' }
  $login = $state.User.PSObject.Properties[[string]$state.Self.UserID].Value.LoginName
  if (!$login) { throw 'Tailscale owner account could not be verified' }
  @{ Host = $state.Self.DNSName.TrimEnd('.'); Login = $login; Addresses = @($state.Self.TailscaleIPs) + @($phone[0].TailscaleIPs) }
}

function Route([string]$Hostname, [bool]$Enable) {
  $status = Invoke-Checked tailscale.exe @('serve', 'status', '--json') | ConvertFrom-Json
  $serveHost = "${Hostname}:${OriginPort}"
  $route = $status.Web.PSObject.Properties[$serveHost].Value.Handlers
  $funnel = $status.AllowFunnel -and $status.AllowFunnel.PSObject.Properties[$serveHost].Value
  $mine = $route -and @($route.PSObject.Properties.Name).Count -eq 1 -and $route.'/'.Proxy -eq $Target -and !$funnel
  if ($Enable -and !$mine) {
    if ($status.TCP.PSObject.Properties.Name -contains [string]$OriginPort) { throw 'The personal HTTPS port already serves another route' }
    Invoke-Checked tailscale.exe @('serve','--bg',"--https=$OriginPort",$Target)
  }
  if (!$Enable -and $mine) { Invoke-Checked tailscale.exe @('serve',"--https=$OriginPort",'off') }
}

function Ensure-PersonalDatabase {
  & docker.exe info --format '{{.ServerVersion}}' 2>$null | Out-Null
  if ($LASTEXITCODE -ne 0) {
    $desktop = Join-Path $env:LOCALAPPDATA 'Programs/DockerDesktop/Docker Desktop.exe'
    if (!(Test-Path -LiteralPath $desktop)) { $desktop = Join-Path $env:ProgramFiles 'Docker/Docker/Docker Desktop.exe' }
    if (!(Test-Path -LiteralPath $desktop)) { throw 'Docker Desktop is required' }
    if (!(Get-Process -Name 'Docker Desktop' -ErrorAction SilentlyContinue)) { Start-Process -FilePath $desktop -WindowStyle Hidden }
    for ($attempt = 0; $attempt -lt 30; $attempt++) {
      Start-Sleep -Seconds 2
      & docker.exe info --format '{{.ServerVersion}}' 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { break }
    }
    if ($LASTEXITCODE -ne 0) { throw 'Docker Desktop was not ready after 60 seconds' }
  }
  $env:PERSONAL_STORAGE_DIR = $Storage
  $env:PERSONAL_DB_PORT = [string]$DatabasePort
  Invoke-Checked docker.exe @('compose','-f',(Join-Path $Repo 'infra/personal/compose.yaml'),'--project-name',$ProjectName,'--project-directory',$Repo,'up','-d','--wait','db')
}

function Role-Url([string]$Role) {
  $file = Join-Path $Storage "$Role-password.txt"
  $password = [Uri]::EscapeDataString((Get-Content -LiteralPath $file -Raw).Trim())
  "postgresql://monolith_alpha_${Role}:${password}@127.0.0.1:${DatabasePort}/$Book"
}

function Use-BackupSettings($settings) {
  if (!$settings.backupRecipient -or !$settings.backupDirectory -or !$settings.independentStorageVerified) { throw 'Configure and verify independent backup storage and recovery recipient first' }
  $password = [Uri]::EscapeDataString((Get-Content -LiteralPath (Join-Path $Storage 'backup-password.txt') -Raw).Trim())
  $env:PERSONAL_BACKUP_DATABASE_URL = "postgresql://monolith_alpha_backup:${password}@127.0.0.1:${DatabasePort}/$Book"
  $env:PERSONAL_BACKUP_AGE_RECIPIENT = $settings.backupRecipient
  $env:PERSONAL_BACKUP_DIR = $settings.backupDirectory
}

function Verified-Archive([string]$Directory) {
  $files = Get-ChildItem -LiteralPath $Directory -File
  $dump = $files | Where-Object Name -Match '^monolith-\d{8}T\d{6}Z\.dump\.age$' | Sort-Object Name -Descending | Select-Object -First 1
  $ledger = $files | Where-Object Name -Match '^monolith-\d{8}T\d{6}Z\.deletions\.json\.age$' | Sort-Object Name -Descending | Select-Object -First 1
  if (!$dump -or !$ledger) { return $false }
  try {
    $now = [DateTime]::UtcNow
    $format = "yyyyMMdd'T'HHmmss'Z'"
    $culture = [Globalization.CultureInfo]::InvariantCulture
    $styles = [Globalization.DateTimeStyles]::AssumeUniversal -bor [Globalization.DateTimeStyles]::AdjustToUniversal
    $dumpDate = [DateTime]::ParseExact($dump.Name.Substring(9,16), $format, $culture, $styles)
    $ledgerDate = [DateTime]::ParseExact($ledger.Name.Substring(9,16), $format, $culture, $styles)
    if ($dumpDate -lt $now.AddHours(-36) -or $ledgerDate -lt $dumpDate.AddSeconds(60) -or $ledgerDate -lt $now.AddHours(-2) -or $ledgerDate -gt $now) { return $false }
  } catch { return $false }
  foreach ($file in @($dump, $ledger)) {
    $sidecar = "$($file.FullName).sha256"
    if (!(Test-Path -LiteralPath $sidecar -PathType Leaf)) { return $false }
    $expected = ((Get-Content -LiteralPath $sidecar -Raw).Trim() -split '\s+')[0]
    if ((Get-FileHash -LiteralPath $file.FullName -Algorithm SHA256).Hash -ine $expected) { return $false }
  }
  $true
}

function Stop-TrackedChildren {
  if (Test-Path -LiteralPath $RuntimePath) {
    $processes = Get-Content -LiteralPath $RuntimePath -Raw | ConvertFrom-Json
    foreach ($process in $processes.PSObject.Properties) {
      $id = [int]$process.Value
      $item = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
      if ($item -and $item.CommandLine.Contains($process.Name)) { Stop-Process -Id $id -ErrorAction SilentlyContinue }
    }
    Remove-Item -LiteralPath $RuntimePath -Force
  }
}

function Stop-Run {
  try {
    Stop-ScheduledTask -TaskName $Task -ErrorAction SilentlyContinue
    $tailnet = Tailnet
    Route $tailnet.Host $false
  } finally {
    Stop-TrackedChildren
  }
}

function Restart-Run {
  Stop-Run
  $guard = [Threading.Mutex]::new($false, 'Local\MonolithPersonalRuntime')
  $owns = $false
  try {
    try { $owns = $guard.WaitOne(10000) } catch [Threading.AbandonedMutexException] { $owns = $true }
    if (!$owns) { throw 'The previous personal supervisor has not exited' }
  } finally {
    if ($owns) { $guard.ReleaseMutex() }
    $guard.Dispose()
  }
  Start-ScheduledTask -TaskName $Task
}

function Install-Tasks {
  $user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
  $powershell = (Get-Command powershell.exe).Source
  $script = $PSCommandPath
  $principal = New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  $daily = New-ScheduledTaskTrigger -Daily -At '2:30 AM'
  $hourly = New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(5)) -RepetitionInterval (New-TimeSpan -Hours 1)
  $rules = @(
    @{ Name = $Task; Action = 'run'; Trigger = (New-ScheduledTaskTrigger -AtLogOn -User $user) },
    @{ Name = 'Monolith Personal backup'; Action = 'backup'; Trigger = $daily },
    @{ Name = 'Monolith Personal deletion records'; Action = 'deletions'; Trigger = $hourly }
  )
  foreach ($rule in $rules) {
    $exec = New-ScheduledTaskAction -Execute $powershell -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -File `"$script`" $($rule.Action) -DataDirectory `"$Data`"" -WorkingDirectory $Repo
    Register-ScheduledTask -TaskName $rule.Name -Action $exec -Trigger $rule.Trigger -Principal $principal -Settings $settings -Force | Out-Null
  }
}

function Run-Personal {
  Stop-TrackedChildren
  Ensure-PersonalDatabase
  $tail = Tailnet
  $env:PERSONAL_APP_ORIGIN = "https://$($tail.Host):$OriginPort"
  $env:PERSONAL_BIND_PORT = [string]$BindPort
  $env:PERSONAL_DB_PORT = [string]$DatabasePort
  $env:PERSONAL_TAILSCALE_LOGIN = $tail.Login
  $env:PERSONAL_TAILSCALE_DEVICE_IPS = $tail.Addresses -join ','
  $env:PERSONAL_OWNER_ID = 'monolith-personal-owner'
  $env:PERSONAL_OWNER_SECRET = Read-Secret (Join-Path $Data 'owner.secret')
  $env:PERSONAL_DATABASE_URL = Role-Url 'api'
  $env:NODE_ENV = 'production'
  $env:MEMORY_MODE = 'disabled'
  $env:PERSONAL_ADMISSION_ENABLED = 'false'
  $approved = $null
  if (Test-Path -LiteralPath $ReadyPath -PathType Leaf) { $approved = Get-Content -LiteralPath $ReadyPath -Raw | ConvertFrom-Json }
  if ($approved -and ($approved.storageEncryptionVerified -eq $true -or $true.Equals($approved.ownerAcceptsUnencryptedDisk)) -and $approved.offDeviceKeyVerified -eq $true -and $approved.independentStorageVerified -eq $true -and (Verified-Archive $approved.backupDirectory)) {
    $env:PERSONAL_ADMISSION_ENABLED = 'true'
  }
  if ($env:PERSONAL_ADMISSION_ENABLED -eq 'true' -and $approved.providerHardLimitVerified -eq $true -and $approved.providerSharingDisabled -eq $true -and !(Test-Path -LiteralPath $PausedPath) -and (Test-Path -LiteralPath $KeyPath -PathType Leaf)) {
    $line = @(Get-Content -LiteralPath $KeyPath | Where-Object { $_ -match '^OPENAI_API_KEY=\S+$' })
    if ($line.Count -ne 1) { throw 'The secure OpenAI key file is incomplete' }
    $env:MODEL_API_KEY = $line[0].Substring('OPENAI_API_KEY='.Length).Trim('"').Trim("'")
    $env:MODEL_BASE_URL = 'https://api.openai.com/v1'
    $env:EXTRACTION_MODEL = 'gpt-5.4-mini-2026-03-17'
    $env:EMBEDDING_MODEL = 'text-embedding-3-small'
    $env:EMBEDDING_DIMENSIONS = '1536'
    $env:MODEL_REASONING_EFFORT = 'low'
    $env:MODEL_MAX_OUTPUT_TOKENS = '8192'
    $env:MODEL_TIMEOUT_MS = '30000'
    $env:MODEL_DAILY_TOKENS = '10000000'
    $env:MODEL_DAILY_COST_MICROUSD = '24000000'
    $env:MODEL_MONTHLY_COST_MICROUSD = '24000000'
    Remove-Item Env:MODEL_TOTAL_COST_MICROUSD -ErrorAction SilentlyContinue
    $env:MODEL_INPUT_MICROUSD_PER_MILLION = '750000'
    $env:MODEL_OUTPUT_MICROUSD_PER_MILLION = '4500000'
    $env:MODEL_EMBEDDING_MICROUSD_PER_MILLION = '20000'
    $env:PROCESSING_COMPATIBLE_VERSIONS = '[]'
    $env:GITHUB_IMPORT_APPROVED = 'false'
    $env:MEMORY_MODE = 'remote'
  }
  $paths = @{}
  try {
    $serverFile = Join-Path $Repo 'apps/api/src/personal-server.ts'
    $serverLog = Join-Path $Data 'api.log'
    $server = Start-Process -FilePath $Node -ArgumentList @('--import','tsx',"`"$serverFile`"") -WorkingDirectory $Repo -WindowStyle Hidden -PassThru -RedirectStandardOutput $serverLog -RedirectStandardError (Join-Path $Data 'api-error.log')
    $paths[$serverFile] = $server.Id
    $paths | ConvertTo-Json | Set-Content -LiteralPath $RuntimePath
    if ($env:MEMORY_MODE -eq 'remote') {
      $env:DATABASE_URL = Role-Url 'processor'
      $env:PROCESSOR_OWNER_ID = $env:PERSONAL_OWNER_ID
      $env:PROCESSOR_IDLE_POLL_SECONDS = '15'
      $workerFile = Join-Path $Repo 'apps/worker/src/cli.ts'
      $workerLog = Join-Path $Data 'worker.log'
      $worker = Start-Process -FilePath $Node -ArgumentList @('--import','tsx',"`"$workerFile`"") -WorkingDirectory $Repo -WindowStyle Hidden -PassThru -RedirectStandardOutput $workerLog -RedirectStandardError (Join-Path $Data 'worker-error.log')
      $paths[$workerFile] = $worker.Id
    }
    $paths | ConvertTo-Json | Set-Content -LiteralPath $RuntimePath
    $started = $false
    for ($retry = 0; $retry -lt 20; $retry++) {
      if ($server.HasExited -or ($worker -and $worker.HasExited)) { throw 'A Monolith process exited during startup' }
      $tcp = Get-NetTCPConnection -LocalAddress '127.0.0.1' -LocalPort $BindPort -State Listen -ErrorAction SilentlyContinue
      if ($tcp.OwningProcess -eq $server.Id) { $started = $true; break }
      Start-Sleep -Milliseconds 400
    }
    if (!$started) { throw 'Monolith did not bind its loopback listener' }
    if ($worker) {
      $paired = $false
      for ($retry = 0; $retry -lt 20; $retry++) {
        if ($worker.HasExited -or $server.HasExited) { throw 'A Monolith process exited before version verification' }
        $apiRecord = Get-Content -LiteralPath $serverLog | Where-Object { $_ -like '*"personal_api_started"*' } | Select-Object -First 1
        $workerRecord = Get-Content -LiteralPath $workerLog | Where-Object { $_ -like '*"memory_worker_started"*' } | Select-Object -First 1
        if ($apiRecord -and $workerRecord) {
          $apiState = $apiRecord | ConvertFrom-Json
          $workerState = $workerRecord | ConvertFrom-Json
          $paired = $apiState.mode -eq 'remote' -and $apiState.version -and $apiState.version -eq $workerState.version
          break
        }
        Start-Sleep -Milliseconds 400
      }
      if (!$paired) { throw 'Personal API and worker processing versions disagree' }
    }
    Route $tail.Host $true
    $nextBackupCheck = [DateTime]::UtcNow.AddMinutes(20)
    while (!$server.HasExited -and (!$worker -or !$worker.HasExited)) {
      Start-Sleep -Seconds 3
      if ($env:PERSONAL_ADMISSION_ENABLED -eq 'true' -and [DateTime]::UtcNow -ge $nextBackupCheck) {
        if (!(Verified-Archive $approved.backupDirectory)) { throw 'Personal backup or deletion record expired; locking admission' }
        $nextBackupCheck = [DateTime]::UtcNow.AddMinutes(20)
      }
    }
    throw 'A Monolith process stopped'
  } finally {
    foreach ($id in $paths.Values) { Stop-Process -Id $id -ErrorAction SilentlyContinue }
    Remove-Item -LiteralPath $RuntimePath -Force -ErrorAction SilentlyContinue
    Route $tail.Host $false
  }
}

Push-Location $Repo
try {
  switch ($Action) {
    'initialize' {
      Set-PrivateDirectory
      $existing = if (Test-Path -LiteralPath $ConfigPath -PathType Leaf) { Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json } else { [pscustomobject]@{} }
      $config = [ordered]@{
        iphoneDnsName = if ($env:PERSONAL_IPHONE_DNS_NAME) { $env:PERSONAL_IPHONE_DNS_NAME.TrimEnd('.').ToLowerInvariant() } else { $existing.iphoneDnsName }
        storageDirectory = $Storage
        databasePort = $DatabasePort
        bindPort = $BindPort
        composeProject = $ProjectName
      }
      $config | ConvertTo-Json | Set-Content -LiteralPath $ConfigPath -Encoding utf8
      $initScript = Join-Path $Repo 'infra/personal/initialize.ps1'
      if (Test-Path -LiteralPath $initScript -PathType Leaf) { Invoke-Checked powershell.exe @('-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',$initScript,'-Storage',$Storage,'-ProjectName',$ProjectName,'-StartDatabase') }
      $ownerPath = Join-Path $Data 'owner.secret'
      if (!(Test-Path -LiteralPath $ownerPath)) { Save-Secret $ownerPath (New-Password) }
    }
    'owner-password' {
      if (![Environment]::UserInteractive -or [Console]::IsOutputRedirected) { throw 'Use a private local interactive console' }
      Read-Secret (Join-Path $Data 'owner.secret')
    }
    'install-tasks' { Install-Tasks }
    'start' { Start-ScheduledTask -TaskName $Task }
    'stop' { Stop-Run }
    'restart' { Restart-Run }
    'pause-ai' { New-Item -ItemType File -Path $PausedPath -Force | Out-Null; Restart-Run }
    'resume-ai' { Remove-Item -LiteralPath $PausedPath -Force -ErrorAction SilentlyContinue; Restart-Run }
    'status' { Get-ScheduledTask -TaskName 'Monolith Personal*' -ErrorAction SilentlyContinue | Select-Object TaskName,State; Invoke-Checked tailscale.exe @('serve','status') }
    'run' {
      $guard = [Threading.Mutex]::new($false, 'Local\MonolithPersonalRuntime')
      $owns = $false
      try {
        try { $owns = $guard.WaitOne(0) } catch [Threading.AbandonedMutexException] { $owns = $true }
        if (!$owns) { throw 'Monolith Personal already has a supervisor' }
        Run-Personal
      } catch {
        Add-Content -LiteralPath (Join-Path $Data 'supervisor.log') -Value "$(Get-Date -Format o) $($_.Exception.Message)"
        throw
      } finally {
        if ($owns) { $guard.ReleaseMutex() }
        $guard.Dispose()
      }
    }
    default {
      if (!(Test-Path -LiteralPath $ReadyPath -PathType Leaf)) { return }
      Use-BackupSettings (Get-Content -LiteralPath $ReadyPath -Raw | ConvertFrom-Json)
      Invoke-Checked $Node @('--import','tsx','infra/personal/backup.mjs',$Action)
    }
  }
} finally { Pop-Location }
