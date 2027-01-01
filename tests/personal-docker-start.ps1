# Runs the launcher's real Docker start-up code with Docker replaced by a native
# command, because Windows PowerShell 5.1 treats native stderr specially.
$ErrorActionPreference = 'Stop'
$source = Get-Content -LiteralPath (Join-Path $PSScriptRoot '../infra/personal/personal.ps1') -Raw
$ast = [Management.Automation.Language.Parser]::ParseInput($source, [ref]$null, [ref]$null)
foreach ($name in @('Test-DockerReady', 'Ensure-PersonalDatabase')) {
  $definition = $ast.Find({ param($node) $node -is [Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $name }, $true)
  if (!$definition) { throw "$name was not found" }
  . ([scriptblock]::Create($definition.Extent.Text))
}
$root = Join-Path ([IO.Path]::GetTempPath()) "monolith-docker-start-$([guid]::NewGuid().ToString('N'))"
$desktopFolder = Join-Path $root 'Programs/DockerDesktop'
New-Item -ItemType Directory -Path $desktopFolder | Out-Null
$savedLocalAppData = $env:LOCALAPPDATA
try {
  $desktopApp = (New-Item -ItemType File -Path (Join-Path $desktopFolder 'Docker Desktop.exe')).FullName
  $env:LOCALAPPDATA = $root
  '{"volumeName":"synthetic"}' | Set-Content -LiteralPath (Join-Path $root 'database-layout.json')
  $Data = $root
  $Storage = $root
  $Repo = $root
  $ProjectName = 'synthetic'
  $DatabasePort = 1
  function docker.exe {
    $script:checks++
    if ($script:checks -le $script:failures) { & cmd.exe /c 'echo failed to connect to the docker API 1>&2 & exit 1' }
    else { & cmd.exe /c 'echo 1.0' }
  }
  function Get-Process { if ($script:desktopRunning) { [pscustomobject]@{ Id = 1 } } }
  function Start-Process { param($FilePath, $WindowStyle) if ([IO.Path]::GetFullPath($FilePath) -ne $desktopApp) { throw "Started the wrong program: $FilePath" }; $script:starts++ }
  function Start-Sleep { param($Seconds) $script:waited += $Seconds }
  function Assert-PersonalDatabaseLayout {}
  function Invoke-Checked($executable, $arguments) { $script:composed++ }
  function Invoke-Case([int]$Failures, [bool]$DesktopRunning) {
    $script:failures = $Failures
    $script:desktopRunning = $DesktopRunning
    $script:checks = 0; $script:starts = 0; $script:waited = 0; $script:composed = 0
    try { Ensure-PersonalDatabase; 'ready' } catch { $_.Exception.Message }
  }
  function Assert-Case([string]$Name, [string]$Result, [string]$Expected, [int]$Starts, [int]$Composed) {
    if ($Result -ne $Expected -or $script:starts -ne $Starts -or $script:composed -ne $Composed) {
      throw "${Name}: got '$Result', $($script:starts) Docker starts, $($script:composed) database starts"
    }
  }
  Assert-Case 'Docker already running' (Invoke-Case 0 $true) 'ready' 0 1
  Assert-Case 'Docker stopped' (Invoke-Case 3 $false) 'ready' 1 1
  Assert-Case 'Docker still opening' (Invoke-Case 3 $true) 'ready' 0 1
  Assert-Case 'Docker slow after sign-in' (Invoke-Case 60 $false) 'ready' 1 1
  Assert-Case 'Docker never ready' (Invoke-Case 100000 $false) 'Docker Desktop was not ready after 180 seconds' 1 0
  if ($script:waited -ne 180) { throw "Expected a 180 second limit, waited $($script:waited)" }
} finally {
  $env:LOCALAPPDATA = $savedLocalAppData
  Remove-Item -LiteralPath $root -Recurse -Force
}
Write-Output 'Personal Docker start regressions passed.'
