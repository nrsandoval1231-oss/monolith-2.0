$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../infra/personal/personal.ps1') -Raw
$tokens = $null
$errors = $null
$ast = [Management.Automation.Language.Parser]::ParseInput($source, [ref]$tokens, [ref]$errors)
if ($errors.Count) { throw "personal.ps1 parse failed: $($errors[0].Message)" }
$definition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Verified-Archive' }, $true)
if (!$definition) { throw 'Verified-Archive was not found' }
. ([scriptblock]::Create($definition.Extent.Text))
$stateDefinition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Get-AdmissionState' }, $true)
if (!$stateDefinition) { throw 'Get-AdmissionState was not found' }
$supervisorDefinition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Run-Personal' }, $true)
. ([scriptblock]::Create($supervisorDefinition.Extent.Text))
. ([scriptblock]::Create($stateDefinition.Extent.Text))
$root = Join-Path ([IO.Path]::GetTempPath()) "monolith-admission-$([guid]::NewGuid().ToString('N'))"
New-Item -ItemType Directory -Path $root | Out-Null
try {
  $now = [DateTime]::UtcNow
  $dumpTime = $now.AddMinutes(-4).ToString("yyyyMMdd'T'HHmmss'Z'", [Globalization.CultureInfo]::InvariantCulture)
  $ledgerTime = $now.AddMinutes(-1).ToString("yyyyMMdd'T'HHmmss'Z'", [Globalization.CultureInfo]::InvariantCulture)
  $dump = Join-Path $root "monolith-$dumpTime.dump.age"
  $ledger = Join-Path $root "monolith-$ledgerTime.deletions.json.age"
  $PausedPath = Join-Path $root 'ai-paused'
  $KeyPath = Join-Path $root 'provider.env'
  [IO.File]::WriteAllText($KeyPath, 'synthetic key placeholder')
  $settings = [pscustomobject]@{ storageEncryptionVerified=$true; offDeviceKeyVerified=$true; independentStorageVerified=$true; providerHardLimitVerified=$true; providerSharingDisabled=$true; backupDirectory=$root }
  if ((Get-AdmissionState $settings).Admitted) { throw 'Admission opened before recovery artifacts existed' }
  [IO.File]::WriteAllText($dump, 'synthetic encrypted dump')
  [IO.File]::WriteAllText($ledger, 'synthetic encrypted deletion ledger')
  foreach ($path in @($dump, $ledger)) { (Get-FileHash $path -Algorithm SHA256).Hash.ToLowerInvariant() | Set-Content "$path.sha256" -NoNewline }
  if (!(Verified-Archive $root)) { throw 'A current verified synthetic pair was rejected' }
  $freshState = Get-AdmissionState $settings
  if (!$freshState.Admitted -or !$freshState.Remote) { throw 'Fresh verified recovery artifacts did not re-open admission' }
  New-Item -ItemType File -Path $PausedPath | Out-Null
  if ((Get-AdmissionState $settings).Remote) { throw 'AI pause was ignored during re-evaluation' }
  Remove-Item -LiteralPath $PausedPath -Force

  # Test the actual environment setup function with synthetic settings, without starting a child.
  $environmentDefinition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq 'Set-ProcessingEnvironment' }, $true)
  if (!$environmentDefinition) { throw 'Set-ProcessingEnvironment was not found' }
  . ([scriptblock]::Create($environmentDefinition.Extent.Text))
  $Data = $root
  [IO.File]::WriteAllText($KeyPath, 'OPENAI_API_KEY=synthetic-only')
  $modelSettings = Join-Path $Data 'model.env'
  $env:RECALL_PROFILE = 'intact-evidence-preview'
  Set-ProcessingEnvironment $freshState
  if ($env:RECALL_PROFILE) { throw 'Inherited recall preview was not cleared' }
  [IO.File]::WriteAllText($modelSettings, 'RECALL_PROFILE=intact-evidence-preview')
  Set-ProcessingEnvironment $freshState
  if ($env:RECALL_PROFILE -ne 'intact-evidence-preview') { throw 'Protected recall profile was not forwarded' }
  Set-ProcessingEnvironment ([pscustomobject]@{ Admitted=$true; Remote=$false })
  if ($env:RECALL_PROFILE -or $env:MEMORY_MODE -ne 'disabled') { throw 'Pause retained the recall preview' }
  Set-ProcessingEnvironment $freshState
  if ($env:RECALL_PROFILE -ne 'intact-evidence-preview') { throw 'Resume did not read the protected profile' }
  Remove-Item -LiteralPath $modelSettings -Force
  Set-ProcessingEnvironment $freshState
  if ($env:RECALL_PROFILE) { throw 'Removing the profile did not roll back' }

  # A crash during publishing a newer pair must not invalidate the intact pair.
  $partialTime = $now.ToString("yyyyMMdd'T'HHmmss'Z'", [Globalization.CultureInfo]::InvariantCulture)
  [IO.File]::WriteAllText((Join-Path $root "monolith-$partialTime.dump.age"), 'new incomplete dump')
  if (!(Verified-Archive $root)) { throw 'A partial newer publication incorrectly closed admission' }

  # Stale, missing, or tampered recovery material must continue to fail closed.
  [IO.File]::WriteAllText($ledger, 'tampered')
  if (Verified-Archive $root) { throw 'Tampered recovery material was accepted' }
  if ((Get-AdmissionState $settings).Admitted) { throw 'Tampered recovery material did not close admission' }
  Remove-Item -LiteralPath $dump, "$dump.sha256", "$ledger.sha256" -Force
  if (Verified-Archive $root) { throw 'An incomplete recovery pair was accepted' }
  # Run the real supervisor loop with the process, Docker and route boundaries
  # stubbed. The timed steps change real synthetic files between polls.
  Remove-Item -LiteralPath (Join-Path $root "monolith-$partialTime.dump.age")
  [IO.File]::WriteAllText($KeyPath, 'OPENAI_API_KEY=synthetic-only')
  $ReadyPath = Join-Path $root 'admission.json'
  $settings | ConvertTo-Json | Set-Content -LiteralPath $ReadyPath
  $Repo = Join-Path $PSScriptRoot '..'
  $Data = $root
  $RuntimePath = Join-Path $root 'runtime.json'
  $Node = 'synthetic'
  $BindPort = 13002
  $DatabasePort = 55433
  $OriginPort = 9443
  $script:launches = [Collections.Generic.List[string]]::new()
  $script:stops = [Collections.Generic.List[int]]::new()
  $script:routes = [Collections.Generic.List[bool]]::new()
  $script:tick = 0
  $script:listenPid = 0
  $script:children = @{}
  function Stop-TrackedChildren {}
  function Ensure-PersonalDatabase {}
  function Tailnet { @{ Host = 'test.example.invalid'; Login = 'fixture'; Addresses = @('127.0.0.1') } }
  function Read-Secret($path) { 'fixture' }
  function Role-Url($role) { "synthetic-$role" }
  function Route($hostname, $enabled) { $script:routes.Add($enabled) }
  function Get-NetTCPConnection { [pscustomobject]@{ OwningProcess = $script:listenPid } }
  function Start-Process {
    param($FilePath,$ArgumentList,$WorkingDirectory,$WindowStyle,[switch]$PassThru,$RedirectStandardOutput,$RedirectStandardError)
    $kind = if ($ArgumentList[-1] -like '*personal-server.ts*') { 'api' } else { 'worker' }
    if ($kind -eq 'api' -and $env:DATABASE_URL) { throw 'API inherited processor credentials' }
    if (@($script:children.Values | Where-Object { !$_.HasExited -and $_.Kind -eq $kind }).Count) { throw "Duplicate $kind child" }
    $script:launches.Add("$($env:PERSONAL_ADMISSION_ENABLED):$($env:MEMORY_MODE):$kind")
    $process = [pscustomobject]@{ Id = $script:launches.Count; HasExited = $false; Kind = $kind }
    $process | Add-Member ScriptMethod WaitForExit { param($timeout) $this.HasExited }
    $script:children[$process.Id] = $process
    if ($kind -eq 'api') {
      $script:listenPid = $process.Id
      '{"event":"personal_api_started","mode":"remote","version":"fixture"}' | Set-Content -LiteralPath $RedirectStandardOutput
    } else {
      '{"event":"memory_worker_started","version":"fixture"}' | Set-Content -LiteralPath $RedirectStandardOutput
    }
    $process
  }
  function Stop-Process {
    param($InputObject)
    $InputObject.HasExited = $true
    $script:stops.Add($InputObject.Id)
  }
  function Start-Sleep {
    param($Seconds,$Milliseconds)
    if ($Seconds -ne 15) { throw 'Supervisor unexpectedly waited for child startup' }
    $script:tick++
    switch ($script:tick) {
      1 {
        if ($script:launches.Count -ne 1) { throw 'Expected one locked API at startup' }
        [IO.File]::WriteAllText($dump, 'synthetic encrypted dump')
        [IO.File]::WriteAllText($ledger, 'synthetic encrypted ledger')
        foreach ($path in @($dump, $ledger)) { (Get-FileHash $path -Algorithm SHA256).Hash | Set-Content "$path.sha256" }
      }
      2 {
        if ($script:launches.Count -ne 3) { throw 'Fresh files did not start one admitted API and worker' }
        [IO.File]::WriteAllText((Join-Path $root "monolith-$partialTime.dump.age"), 'partial dump')
      }
      3 {
        if ($script:launches.Count -ne 3) { throw 'Partial publication restarted the admitted application' }
        [IO.File]::WriteAllText($ledger, 'tampered')
      }
      4 {
        if ($script:launches.Count -ne 4) { throw 'Tampering did not return runtime to one locked API' }
        throw 'Synthetic supervisor run completed'
      }
    }
  }
  try { Run-Personal; throw 'Supervisor returned unexpectedly' }
  catch { if ($_.Exception.Message -ne 'Synthetic supervisor run completed') { throw } }
  if (($script:launches -join ',') -ne 'false:disabled:api,true:remote:api,true:remote:worker,false:disabled:api') { throw 'Unexpected supervisor lifecycle' }
  if (($script:routes -join ',') -ne 'True,False') { throw 'The supervisor changed the route during an admission transition' }
  if ($script:stops.Count -ne 4 -or (Test-Path -LiteralPath $RuntimePath)) { throw 'Supervisor failed to clean up all synthetic child processes' }
} finally {
  if ([IO.Path]::GetDirectoryName([IO.Path]::GetFullPath($root)) -eq [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd([char[]]@([IO.Path]::DirectorySeparatorChar,[IO.Path]::AltDirectorySeparatorChar)) -and [IO.Path]::GetFileName($root) -match '^monolith-admission-[0-9a-f]{32}$') {
    Remove-Item -LiteralPath $root -Recurse -Force
  }
}
Write-Output 'Personal admission artifact regressions passed.'
