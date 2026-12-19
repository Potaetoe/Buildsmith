# Integration test for disposable hosted runners only. Never touch a developer's installation.
param([switch]$PrepareRuntime)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or $env:RUNNER_OS -ne 'Windows') {
    throw 'Run this check only on a disposable GitHub-hosted Windows runner.'
}
$root = Split-Path -Parent $PSScriptRoot
$target = Join-Path $env:LOCALAPPDATA 'Programs\Buildsmith'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Buildsmith.lnk'
if ((Test-Path -LiteralPath $target) -or (Test-Path -LiteralPath $shortcut)) {
    throw 'There is already a Buildsmith installation on this runner.'
}

# Edge and the Evergreen runtime are separate components on Windows Server.
$key = 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}'
$runtime = @("HKLM:\Software\WOW6432Node\$key", "HKCU:\Software\$key") |
    ForEach-Object { Get-ItemPropertyValue -LiteralPath $_ -Name pv -ErrorAction SilentlyContinue } |
    Where-Object { $_ -and $_ -ne '0.0.0.0' }
if (!$runtime) {
    $bootstrap = Join-Path $env:RUNNER_TEMP 'MicrosoftEdgeWebView2Setup.exe'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://go.microsoft.com/fwlink/p/?LinkId=2124703' -OutFile $bootstrap
    $signature = Get-AuthenticodeSignature -LiteralPath $bootstrap
    if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
        throw 'Invalid Microsoft WebView2 bootstrapper signature.'
    }
    $setup = Start-Process -FilePath $bootstrap -ArgumentList '/silent /install' -WindowStyle Hidden -Wait -PassThru
    if ($setup.ExitCode -ne 0) { throw "WebView2 runtime setup failed with exit code $($setup.ExitCode)." }
}
if ($PrepareRuntime) { return }
$msi = (Resolve-Path -LiteralPath (Join-Path $root 'dist\Buildsmith-Setup-x64.msi')).Path

function Invoke-BuildsmithInstaller([string]$Mode, [string]$Package, [string]$Step) {
    $log = Join-Path $env:RUNNER_TEMP "Buildsmith-$Step.log"
    $arguments = "/$Mode ""$Package"" /qn /norestart /L*v ""$log"""
    $result = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
    if ($result.ExitCode -ne 0) {
        Select-String -LiteralPath $log -Pattern 'Return value 3' -Context 15,1
        throw "Windows Installer failed during $Step with exit code $($result.ExitCode)."
    }
    Write-Output "Passed $Step."
}

# A different ProductCode and obsolete file catch side-by-side installs and stale files.
$fixture = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'BuildsmithOld')
$old = Join-Path $env:RUNNER_TEMP 'BuildsmithOld.msi'
Set-Content -LiteralPath (Join-Path $fixture.FullName 'Buildsmith.exe') -Value 'old'
Set-Content -LiteralPath (Join-Path $fixture.FullName 'obsolete.txt') -Value 'old'
& (Join-Path $PSScriptRoot 'installer\Build-Msi.ps1') -Source $fixture.FullName -Version 0.0.1 -Output $old

$installed = $null
try {
    Invoke-BuildsmithInstaller i $old 'fixture-install'
    $installed = $old
    $obsolete = Join-Path $target 'obsolete.txt'
    if (!(Test-Path -LiteralPath $obsolete)) { throw 'The old version did not install in the user folder.' }
    Invoke-BuildsmithInstaller i $msi 'upgrade'
    $installed = $msi
    if (Test-Path -LiteralPath $obsolete) { throw 'The old installation was left behind.' }
    if (!(Test-Path -LiteralPath $shortcut)) { throw 'No Start menu shortcut.' }
    $app = Join-Path $target 'Buildsmith.exe'
    if ((Get-FileHash -LiteralPath $app).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root 'Buildsmith.exe')).Hash) {
        throw 'The installed launcher differs from the release build.'
    }
    $env:TEST_HOME = $target
    & node (Join-Path $root 'test-support\desktop-check.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Installed desktop smoke check failed.' }
} finally {
    if ($installed) { Invoke-BuildsmithInstaller x $installed 'uninstall' }
}
foreach ($item in @($app, $shortcut, (Join-Path $target 'server.mjs'), (Join-Path $target 'runtime\node.exe'))) {
    if (Test-Path -LiteralPath $item) { throw "Uninstall left $item behind." }
}
