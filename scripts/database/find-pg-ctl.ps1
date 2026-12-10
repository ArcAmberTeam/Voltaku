$binary = 'node_modules/@embedded-postgres/windows-x64/native/bin/pg_ctl.exe'
$pgCtl = Join-Path $PSScriptRoot $binary
if (Test-Path -LiteralPath $pgCtl -PathType Leaf) {
  return $pgCtl
}

# Existing Windows installations can still start and stop before reinstalling dependencies.
$projectRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$legacyPgCtl = Join-Path (Join-Path $projectRoot 'runtime') $binary
if (Test-Path -LiteralPath $legacyPgCtl -PathType Leaf) {
  return $legacyPgCtl
}

throw 'PostgreSQL tools are missing. Run npm ci --prefix scripts/database from the project root.'
