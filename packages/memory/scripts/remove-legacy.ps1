param(
  [string]$ProfileDir = (Join-Path $env:USERPROFILE '.dsh\profiles\desktop'),
  [string]$Workspace = ([IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))),
  [Parameter(Mandatory=$true)][string]$BackupDir,
  [switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$taskProfileRoot = [IO.Path]::GetFullPath($ProfileDir).TrimEnd('\')
$taskWorkspaceRoot = [IO.Path]::GetFullPath($Workspace).TrimEnd('\')
$taskBackup = [IO.Path]::GetFullPath($BackupDir).TrimEnd('\')
$taskModules = Join-Path $taskProfileRoot 'node_modules'
$taskPersonalRoot = Join-Path $taskWorkspaceRoot 'dsh-personal-memory'
$taskPackage = Get-Content -LiteralPath (Join-Path $taskProfileRoot 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
if (@($taskPackage.dsh.profile.bundles) -notcontains 'dsh-personal-memory') { throw 'Install personal-memory before removing legacy plugins' }
foreach ($taskLegacyName in @('dsh-memory-evolve','dsh-memory-hierarchy')) {
  if (@($taskPackage.dsh.profile.bundles) -contains $taskLegacyName) { throw ('Legacy bundle still active: '+$taskLegacyName) }
  if ($taskPackage.dependencies.PSObject.Properties.Name -contains $taskLegacyName) { throw ('Legacy dependency still active: '+$taskLegacyName) }
}
$taskPersonalLink = Get-Item -LiteralPath (Join-Path $taskModules 'dsh-personal-memory') -Force
if ($taskPersonalLink.LinkType -ne 'Junction' -or [IO.Path]::GetFullPath($taskPersonalLink.Target[0]) -ne $taskPersonalRoot) { throw 'Personal junction does not point at the expected workspace plugin' }
$taskHome = [IO.Path]::GetFullPath((Join-Path $taskProfileRoot '..\..'))
$taskBackupBase = Join-Path $taskHome 'backups\dsh-personal-memory'
if (-not $taskBackup.StartsWith($taskBackupBase+'\',[StringComparison]::OrdinalIgnoreCase)) { throw 'Backup is outside the personal plugin backup root' }
if (-not (Test-Path -LiteralPath (Join-Path $taskBackup 'restore.json'))) { throw 'Installation backup receipt missing' }

$taskOldEvolve = [IO.Path]::GetFullPath((Join-Path $taskModules 'dsh-memory-evolve'))
$taskOldHierarchy = [IO.Path]::GetFullPath((Join-Path $taskWorkspaceRoot 'dsh-memory-hierarchy'))
$taskOldLink = [IO.Path]::GetFullPath((Join-Path $taskModules 'dsh-memory-hierarchy'))
if ([IO.Path]::GetDirectoryName($taskOldEvolve) -ne $taskModules -or [IO.Path]::GetDirectoryName($taskOldLink) -ne $taskModules) { throw 'Unexpected installed plugin target' }
if ([IO.Path]::GetDirectoryName($taskOldHierarchy) -ne $taskWorkspaceRoot) { throw 'Unexpected workspace plugin target' }
$taskSources = @()
foreach ($taskPair in @(@($taskOldEvolve,'dsh-memory-evolve'),@($taskOldHierarchy,'dsh-memory-hierarchy'))) {
  $taskTarget = $taskPair[0]
  if (Test-Path -LiteralPath $taskTarget) {
    $taskItem = Get-Item -LiteralPath $taskTarget -Force
    if ($taskItem.Attributes -band [IO.FileAttributes]::ReparsePoint) { throw ('Source unexpectedly is a link: '+$taskTarget) }
    $taskManifest = Get-Content -LiteralPath (Join-Path $taskTarget 'package.json') -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($taskManifest.name -ne $taskPair[1]) { throw ('Source package identity mismatch: '+$taskTarget) }
    $taskSources += $taskTarget
  }
}
if (Test-Path -LiteralPath $taskOldLink) {
  $taskLink = Get-Item -LiteralPath $taskOldLink -Force
  if ($taskLink.LinkType -ne 'Junction' -or [IO.Path]::GetFullPath($taskLink.Target[0]) -ne $taskOldHierarchy) { throw 'Unexpected old hierarchy junction' }
}
if ($DryRun) {
  @{dryRun=$true;sources=$taskSources;junction=$taskOldLink;backup=$taskBackup} | ConvertTo-Json -Compress
  exit 0
}
if ($taskSources.Count -gt 0) {
  $taskArchive = Join-Path $taskBackup 'legacy-code.zip'
  if (Test-Path -LiteralPath $taskArchive) { throw 'Code backup archive already exists; inspect before repeating cleanup' }
  Compress-Archive -LiteralPath $taskSources -DestinationPath $taskArchive -CompressionLevel Optimal
  if ((Get-Item -LiteralPath $taskArchive).Length -le 0) { throw 'Code backup failed' }
}
$taskRemoved = @()
# Delete the junction itself non-recursively, never its target through the link.
if (Test-Path -LiteralPath $taskOldLink) {
  [IO.Directory]::Delete($taskOldLink)
  $taskRemoved += $taskOldLink
}
foreach ($taskTarget in $taskSources) {
  # Both absolute paths and package identities were validated above.
  Remove-Item -LiteralPath $taskTarget -Recurse -Force
  $taskRemoved += $taskTarget
}
$taskReceipt = @{removed=$taskRemoved;memoryDataTouched=$false;personalPlugin=$taskPersonalRoot;at=(Get-Date).ToUniversalTime().ToString('o')}
$taskReceipt | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $taskBackup 'legacy-removal.json') -Encoding UTF8
$taskReceipt | ConvertTo-Json -Depth 5 -Compress
