$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pidFile = Join-Path $projectRoot 'runtime/forum.pid'
$appPath = Join-Path $projectRoot 'forum/app.js'
if (Test-Path -LiteralPath $pidFile) {
  $forumProcessId = [int](Get-Content -LiteralPath $pidFile)
  $proc = Get-CimInstance Win32_Process -Filter "ProcessId = $forumProcessId"
  if ($proc) {
    if ($proc.Name -ne 'node.exe' -or -not $proc.CommandLine.Contains($appPath)) { throw 'PID does not match this project; refusing to stop it.' }
    Stop-Process -Id $forumProcessId
  }
  Remove-Item -LiteralPath $pidFile
}
$pgCtl = Join-Path $projectRoot 'runtime/node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
$dataPath = Join-Path $projectRoot 'runtime/data'
& $pgCtl status -D $dataPath *> $null
if ($LASTEXITCODE -eq 0) { & $pgCtl stop -D $dataPath -m fast -w; if ($LASTEXITCODE -ne 0) { throw 'Database stop failed.' } }
Write-Host 'Stopped. Your database and uploaded files are preserved.'
