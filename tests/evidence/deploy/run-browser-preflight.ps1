param(
  [ValidateSet('Both','Standard','Csp')][string]$Suite='Both',
  [ValidateRange(1024,65535)][int]$ApiPort=19787,
  [ValidateRange(1024,65535)][int]$WebPort=19731,
  [ValidateRange(1024,65535)][int]$PagesPort=19735,
  [ValidateRange(1024,65535)][int]$CspApiPort=19741
)
$ErrorActionPreference='Stop'
$repo=(Resolve-Path (Join-Path $PSScriptRoot '../../..')).Path
foreach($key in @('DATABASE_URL','TEST_DATABASE_URL')) {
  $value=[Environment]::GetEnvironmentVariable($key)
  if(-not $value) { throw "$key must be supplied in the invoking process." }
  try { $uri=[Uri]$value } catch { throw "$key must be a PostgreSQL URI." }
  if($uri.Scheme -notin @('postgres','postgresql') -or $uri.AbsolutePath -ne '/monolith_browser_test') { throw "$key must target the dedicated monolith_browser_test database." }
}
if($env:DATABASE_URL -ne $env:TEST_DATABASE_URL) { throw 'Both URLs must match the dedicated browser database.' }
$ports=@($WebPort,$PagesPort,$ApiPort,$CspApiPort)
$busy=Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { [int]$_.LocalPort -in $ports }
if($busy) { $detail=($busy | ForEach-Object { '{0}:{1} PID={2}' -f $_.LocalAddress,$_.LocalPort,$_.OwningProcess }) -join '; '; throw ('Required browser test port occupied: '+$detail+'. No existing server reused.') }
$run=Get-Date -Format 'yyyyMMdd-HHmmss-fff'
$stage=Join-Path $repo ".tmp/browser-preflight-$run"
$receipt=Join-Path $repo 'tests/evidence/deploy'
New-Item -ItemType Directory -Path $stage | Out-Null
# Copy source, not credentials, old receipts, dependencies, build outputs or Git internals.
& robocopy $repo $stage /E /NFL /NDL /NJH /NJS /NP /XD .git node_modules .tmp .wrangler dist test-results playwright-report (Join-Path $repo 'tests/evidence') /XF .env '.env.*' '*.local' | Out-Null
if($LASTEXITCODE -ge 8) { throw 'Isolated source copy failed.' }
# Patch only the disposable source copy so browser servers cannot collide with
# developer services in the checkout. Keep standard and CSP origins aligned.
$standardConfig=Join-Path $stage 'playwright.config.ts'
$standardText=Get-Content -Raw $standardConfig
$standardText=$standardText.Replace('http://localhost:5173',"http://localhost:$WebPort")
Set-Content -LiteralPath $standardConfig -Value $standardText -NoNewline
$cspConfig=Join-Path $stage 'playwright.csp.config.ts'
$cspText=Get-Content -Raw $cspConfig
$cspText=$cspText.Replace('const apiPort = "8941";',"const apiPort = `"$CspApiPort`";")
$cspText=$cspText.Replace('http://localhost:5173',"http://localhost:$WebPort")
$cspText=$cspText.Replace('http://127.0.0.1:5175',"http://127.0.0.1:$PagesPort")
$cspText=$cspText.Replace('--port 5175',"--port $PagesPort")
Set-Content -LiteralPath $cspConfig -Value $cspText -NoNewline
# Keep source-level Origin headers in the disposable browser specs aligned with the isolated app origin.
Get-ChildItem (Join-Path $stage 'tests/browser') -Filter '*.ts' | ForEach-Object {
  $spec=Get-Content -Raw $_.FullName
  $spec=$spec.Replace('http://localhost:5173',"http://localhost:$WebPort")
  Set-Content -LiteralPath $_.FullName -Value $spec -NoNewline
}
# Resolve the installed locked workspace dependencies without a second installation.
New-Item -ItemType Junction -Path (Join-Path $stage 'node_modules') -Target (Join-Path $repo 'node_modules') | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $stage 'tests/evidence/canonical-ui'),(Join-Path $stage 'tests/evidence/csp'),(Join-Path $stage 'tests/evidence/private-pilot') | Out-Null
Set-Content -LiteralPath (Join-Path $stage '.env') -Value '# Nonsecret placeholder. Runtime settings and database credentials are inherited from process environment.'
$names=@('CI','NODE_ENV','AUTH_MODE','APP_ORIGIN','DEV_USER_ID','MEMORY_MODE','WRANGLER_SEND_METRICS','API_PORT','WEB_PORT','CSP_PREVIEW_PORT','CSP_PAGES_PORT')
$saved=@{}
foreach($n in $names){$saved[$n]=[Environment]::GetEnvironmentVariable($n)}
$env:CI='1'; $env:NODE_ENV='development'; $env:AUTH_MODE='development'; $env:APP_ORIGIN="http://localhost:$WebPort"; $env:DEV_USER_ID='deploy-browser-synthetic'; $env:MEMORY_MODE='disabled'; $env:WRANGLER_SEND_METRICS='false'; $env:API_PORT=[string]$ApiPort; $env:WEB_PORT=[string]$WebPort; $env:CSP_PREVIEW_PORT=[string]$WebPort; $env:CSP_PAGES_PORT=[string]$PagesPort
$secrets=@($env:DATABASE_URL,$env:TEST_DATABASE_URL)
$ui=([Uri]$env:DATABASE_URL).UserInfo.Split(':',2)
if($ui.Count -gt 1){$secrets += [Uri]::UnescapeDataString($ui[1])}
$results=@()
Push-Location $stage
try {
  $commands=if($Suite -eq 'Standard'){@('test:browser')}elseif($Suite -eq 'Csp'){@('test:browser:csp')}else{@('test:browser','test:browser:csp')}
  foreach($command in $commands){
    $log=Join-Path $receipt (($command.Replace(':','-'))+'-'+$run+'.txt')
    "Isolated source copy; synthetic database only. Command: npm run $command; CI=1" | Set-Content $log
    & npm.cmd run $command 2>&1 | ForEach-Object {
      $line="$($_)"
      foreach($secret in $secrets){if($secret){$line=$line.Replace($secret,'[REDACTED]')}}
      $line=$line.Replace($repo,'<REPO>').Replace($env:USERPROFILE,'<USERPROFILE>')
      $line
    } | Tee-Object -FilePath $log -Append
    $code=$LASTEXITCODE
    "EXIT_CODE=$code" | Tee-Object -FilePath $log -Append
    $results += "$command : $code"
    # Playwright owns shutdown. Refuse another suite if any port is still active.
    if(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { [int]$_.LocalPort -in $ports }){throw 'Test server still active after suite; no processes were killed. Inspect the isolated run before continuing.'}
  }
  $results | Set-Content (Join-Path $receipt "browser-summary-$run.txt")
  Write-Output "Isolated screenshots and traces: $stage"
} finally {
  Pop-Location
  foreach($n in $names){[Environment]::SetEnvironmentVariable($n,$saved[$n])}
}
if($results | Where-Object {$_ -notmatch ' : 0$'}) { exit 1 }
