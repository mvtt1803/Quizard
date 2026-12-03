$ErrorActionPreference = 'Stop'

$uninstallRegistryPaths = @(
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*',
  'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*'
)

$entries = @(
  foreach ($registryPath in $uninstallRegistryPaths) {
    Get-ItemProperty -Path $registryPath -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -eq 'Quizard' }
  }
)

if ($entries.Count -eq 0) {
  Write-Output 'Quizard is not installed for this Windows account.'
  exit 1
}

$entry = $entries | Select-Object -First 1
$uninstallCommand = [string]$entry.UninstallString
$match = [regex]::Match($uninstallCommand, '^\s*"(?<path>[^"]+)"')
if (-not $match.Success) {
  $match = [regex]::Match($uninstallCommand, '^\s*(?<path>\S+?\.exe)(?:\s|$)', [System.Text.RegularExpressions.RegexOptions]::IgnoreCase)
}

if (-not $match.Success) {
  throw 'Could not read the uninstaller path from the Windows registry.'
}

$uninstallerPath = $match.Groups['path'].Value
if ([System.IO.Path]::GetFileName($uninstallerPath) -ine 'uninstall.exe' -or
    (Split-Path -Leaf (Split-Path -Parent $uninstallerPath)) -ine 'Quizard') {
  throw 'The uninstaller path is not inside the Quizard installation folder.'
}

if (-not (Test-Path -LiteralPath $uninstallerPath -PathType Leaf)) {
  throw "Uninstaller was not found: $uninstallerPath"
}

Start-Process -FilePath $uninstallerPath -Wait
