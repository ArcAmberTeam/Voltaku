$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$nodePath = (Get-Command node.exe).Source
$pgCtl = Join-Path $projectRoot 'runtime/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
$dataPath = Join-Path $projectRoot 'runtime/data'
$dbPort = [int]((Get-Content -Raw -LiteralPath (Join-Path $projectRoot 'forum/config.json') | ConvertFrom-Json).postgres.port)
& $pgCtl status -D $dataPath *> $null
if ($LASTEXITCODE -ne 0) {
  & $pgCtl start -D $dataPath -l (Join-Path $projectRoot 'runtime/postgres.log') -o "-h 127.0.0.1 -p $dbPort" -w
  if ($LASTEXITCODE -ne 0) { throw 'Database startup failed. See runtime/postgres.log.' }
}
function Test-ForumReady {
  & $nodePath -e "fetch('http://127.0.0.1:4567/api/maker/health',{signal:AbortSignal.timeout(1500)}).then(r=>r.json()).then(d=>process.exit(d.service==='maker-community'?0:1)).catch(()=>process.exit(1))"
  return ($LASTEXITCODE -eq 0)
}
if (Test-ForumReady) {
  Write-Host 'Forum is already running: http://localhost:4567'
  exit 0
}
$forumPath = Join-Path $projectRoot 'forum'
$appPath = Join-Path $forumPath 'app.js'
$proc = Start-Process -FilePath $nodePath -ArgumentList ('"' + $appPath + '"') -WorkingDirectory $forumPath -WindowStyle Hidden -RedirectStandardOutput (Join-Path $projectRoot 'runtime/forum.log') -RedirectStandardError (Join-Path $projectRoot 'runtime/forum-error.log') -PassThru
Set-Content -LiteralPath (Join-Path $projectRoot 'runtime/forum.pid') -Value $proc.Id
for ($attempt = 0; $attempt -lt 30; $attempt++) {
  Start-Sleep -Seconds 1
  if (Test-ForumReady) { Write-Host 'Forum: http://localhost:4567'; Write-Host 'Resources: http://localhost:4567/resources'; exit 0 }
  if ($proc.HasExited) { throw 'Forum exited. See runtime/forum.log and runtime/forum-error.log.' }
}
throw 'Forum did not become ready within 30 seconds. See runtime/forum.log.'
