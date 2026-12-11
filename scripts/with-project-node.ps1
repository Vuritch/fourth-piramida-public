param(
  [Parameter(Mandatory = $true, Position = 0)][string]$Command,
  [Parameter(ValueFromRemainingArguments = $true)][string[]]$CommandArguments
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$pinnedVersion = (Get-Content -LiteralPath (Join-Path $projectRoot '.nvmrc') -Raw).Trim()
$runtimeDirectory = Join-Path $projectRoot ".local/runtime/node-v$pinnedVersion-win-x64"
$savedPath = $env:Path
try {
  if (Test-Path -LiteralPath (Join-Path $runtimeDirectory 'node.exe')) {
    $env:Path = "$runtimeDirectory;$savedPath"
  }
  $actualVersion = (& node --version).Trim()
  if ($LASTEXITCODE -ne 0 -or $actualVersion -ne "v$pinnedVersion") {
    throw "Use Node $pinnedVersion from .nvmrc. Install it or place the Windows runtime in $runtimeDirectory."
  }
  & $Command @CommandArguments
  $commandExitCode = $LASTEXITCODE
  if ($null -eq $commandExitCode) { $commandExitCode = 0 }
} finally {
  $env:Path = $savedPath
}
exit $commandExitCode
