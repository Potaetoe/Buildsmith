# Integration test for disposable hosted runners only. Never touch a developer's installation.
param([switch]$PrepareRuntime, [switch]$LiveUpgrade, [string]$PreviousVersion)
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
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$app = Join-Path $target 'Buildsmith.exe'
$node = Join-Path $target 'runtime\node.exe'
$probe = Join-Path $PSScriptRoot 'Check-Upgrade.mjs'
$library = Join-Path $env:LOCALAPPDATA 'Buildsmith\PoE2'
$game = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'My Games\Path of Exile 2'
if ((Test-Path -LiteralPath $library) -or (Test-Path -LiteralPath $game)) {
    throw 'Refusing to use existing library or game data.'
}

function Assert-BuildsmithVersion([string]$Expected) {
    if ([Reflection.AssemblyName]::GetAssemblyName($app).Version.ToString(3) -ne $Expected -or
        (Get-Content -LiteralPath (Join-Path $target 'package.json') -Raw | ConvertFrom-Json).version -ne $Expected) {
        throw "Expected installed version $Expected."
    }
    if (!(Test-Path -LiteralPath 'HKCU:\Software\Buildsmith\Installer') -or
        (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath -ne $app) {
        throw 'Missing current-user installation or broken Start shortcut.'
    }
    & $node --version
    if ($LASTEXITCODE -ne 0) { throw 'Bundled Node failed.' }
    & $node $probe read $target $library
    if ($LASTEXITCODE -ne 0) { throw 'Installed application cannot read saved data.' }
    $env:TEST_HOME = $target
    & $node (Join-Path $root 'test-support\desktop-check.mjs')
    if ($LASTEXITCODE -ne 0) { throw 'Installed desktop smoke check failed.' }
}

function Assert-BuildsmithData {
    foreach ($file in $saved) {
        if ((Get-FileHash -LiteralPath $file.Path).Hash -ne $file.Hash) { throw "Changed $($file.Path)" }
    }
    Write-Output 'Library, backup, planner and filter hashes unchanged.'
}

function Invoke-BuildsmithInstaller([string]$Mode, [string]$Package, [string]$Step) {
    $log = Join-Path $env:RUNNER_TEMP "Buildsmith-$Step.log"
    $arguments = "/$Mode ""$Package"" /qn /norestart /L*v ""$log"""
    $result = Start-Process -FilePath "$env:SystemRoot\System32\msiexec.exe" -ArgumentList $arguments -WindowStyle Hidden -Wait -PassThru
    if ($Step -eq 'downgrade') {
        if ($result.ExitCode -ne 1603 -or !(Select-String -LiteralPath $log -SimpleMatch 'A newer version of Buildsmith is already installed.' -Quiet)) {
            throw "Expected downgrade launch condition failure, got $($result.ExitCode)."
        }
        Write-Output 'Downgrade correctly rejected.'
        return
    }
    if ($result.ExitCode -ne 0) {
        Select-String -LiteralPath $log -Pattern 'Return value 3' -Context 15,1
        throw "Windows Installer failed during $Step with exit code $($result.ExitCode)."
    }
    Write-Output "Passed $Step."
}

$old = Join-Path $env:RUNNER_TEMP 'BuildsmithOld.msi'
$name = 'Buildsmith-Setup-x64.msi'
if ($LiveUpgrade) {
    if ($PreviousVersion -notmatch '^\d+\.\d+\.\d+$' -or [version]$PreviousVersion -ge [version]$version) { throw 'Expected an older release.' }
    $ProgressPreference = 'SilentlyContinue'
    $release = Invoke-RestMethod -Uri "https://api.github.com/repos/Potaetoe/Buildsmith/releases/tags/v$PreviousVersion"
    $asset = @($release.assets | Where-Object { $_.name -eq $name })
    $url = "https://github.com/Potaetoe/Buildsmith/releases/download/v$PreviousVersion/$name"
    if ($release.draft -or $release.prerelease -or $asset.Count -ne 1 -or $asset[0].browser_download_url -ne $url) { throw 'Invalid baseline release.' }
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $old
    if ("sha256:$((Get-FileHash -LiteralPath $old).Hash)" -ne $asset[0].digest) { throw 'Baseline checksum mismatch.' }
} else {
    $msi = (Resolve-Path -LiteralPath (Join-Path $root "dist\$name")).Path
    # A different ProductCode and obsolete file catch side-by-side installs and stale files.
    $fixture = New-Item -ItemType Directory -Path (Join-Path $env:RUNNER_TEMP 'BuildsmithOld')
    Set-Content -LiteralPath (Join-Path $fixture.FullName 'Buildsmith.exe') -Value 'old'
    Set-Content -LiteralPath (Join-Path $fixture.FullName 'obsolete.txt') -Value 'old'
    & (Join-Path $PSScriptRoot 'installer\Build-Msi.ps1') -Source $fixture.FullName -Version 0.0.1 -Output $old
}

$installed = $null
try {
    Invoke-BuildsmithInstaller i $old 'clean-install'
    $installed = $old
    & node $probe seed $target $library $game
    if ($LASTEXITCODE -ne 0) { throw 'Synthetic library creation failed.' }
    $saved = @(Get-ChildItem -LiteralPath $library,$game -Recurse -File | Get-FileHash)
    if ($saved.Count -ne 4) { throw 'Incomplete preservation fixture.' }
    $obsolete = Join-Path $target 'obsolete.txt'
    if ($LiveUpgrade) {
        Assert-BuildsmithVersion $PreviousVersion
        $updates = Join-Path $env:LOCALAPPDATA 'Buildsmith\Updates'
        $signal = & $node $probe download $target $updates $PreviousVersion $version
        if ($LASTEXITCODE -ne 0 -or $signal -notmatch '^BUILDSMITH_UPDATE (Buildsmith-[A-Za-z0-9]{6}) ([0-9a-f]{64})$') {
            throw 'Installed updater did not authorize the new release.'
        }
        $msi = Join-Path $updates "$($Matches[1])\$name"
        if ((Get-FileHash -LiteralPath $msi).Hash -ne $Matches[2]) { throw 'Downloaded MSI changed.' }
    } elseif (!(Test-Path -LiteralPath $obsolete)) { throw 'The old version did not install in the user folder.' }
    Invoke-BuildsmithInstaller i $msi 'upgrade'
    $installed = $msi
    if (Test-Path -LiteralPath $obsolete) { throw 'The old installation was left behind.' }
    if (!$LiveUpgrade -and (Get-FileHash -LiteralPath $app).Hash -ne (Get-FileHash -LiteralPath (Join-Path $root 'Buildsmith.exe')).Hash) {
        throw 'The installed launcher differs from the release build.'
    }
    if (!(Test-Path -LiteralPath (Join-Path $target 'runtime\Calculator.exe'))) { throw 'Calculator missing after upgrade.' }
    Assert-BuildsmithData
    Invoke-BuildsmithInstaller i $old 'downgrade'
    Assert-BuildsmithVersion $version
} finally {
    if ($installed) { Invoke-BuildsmithInstaller x $installed 'uninstall' }
}
Assert-BuildsmithData
foreach ($item in @($app, $shortcut, (Join-Path $target 'runtime\Calculator.exe'), (Join-Path $target 'server.mjs'), (Join-Path $target 'runtime\node.exe'))) {
    if (Test-Path -LiteralPath $item) { throw "Uninstall left $item behind." }
}
