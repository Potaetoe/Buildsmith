# This compiler ships with 64-bit Windows and .NET Framework 4.8.
$ErrorActionPreference = 'Stop'
$managed = @(
    (Join-Path $PSScriptRoot 'sdk'),
    (Join-Path $env:ProgramFiles 'Microsoft Office\root\Office16\ADDINS\Microsoft Power Query for Excel Integrated\bin'),
    (Join-Path $env:USERPROFILE '.nuget\packages\microsoft.web.webview2\1.0.2365.46\lib\net45')
) | Where-Object { Test-Path -LiteralPath (Join-Path $_ 'Microsoft.Web.WebView2.WinForms.dll') } | Select-Object -First 1
if (!$managed) { throw 'Run Setup-WebView2.ps1 first.' }
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
$output = Join-Path $PSScriptRoot 'dist'
New-Item -ItemType Directory -Path $output -Force | Out-Null

$icon = Join-Path $output 'Buildsmith.ico'
& (Join-Path $PSScriptRoot 'Build-Icon.ps1') -Destination $icon

# package.json is the version source for the executable, manifest, installer and release.
$version = (Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\package.json') -Raw | ConvertFrom-Json).version
if ($version -notmatch '^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})$' -or
    [int]$Matches[1] -gt 255 -or [int]$Matches[2] -gt 255 -or [int]$Matches[3] -gt 65534) {
    throw 'Expected a major.minor.patch version in the supported range.'
}
$manifest = (Get-Content -LiteralPath "$PSScriptRoot\app.manifest" -Raw).Replace('version="0.0.0.0"', ('version="' + $version + '.0"'))
[IO.File]::WriteAllText("$output\app.manifest", $manifest)
[IO.File]::WriteAllText("$output\Version.cs", ('[assembly: System.Reflection.AssemblyVersion("' + $version + '.0")]'))

# Explicit source lists keep the helper executable independent of the desktop host.
$hostSources = @(
    'Buildsmith.cs', 'WebViewSdk.cs', 'Companion.cs', 'LocalService.cs',
    'BrowserPolicy.cs', 'FileDownload.cs', 'UpdateInstaller.cs', 'DesktopSmoke.cs'
) | ForEach-Object { Join-Path $PSScriptRoot $_ }
$hostOptions = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+',
    "/out:$output\Buildsmith.exe", "/win32icon:$icon", "/win32manifest:$output\app.manifest",
    "/r:$managed\Microsoft.Web.WebView2.Core.dll", "/r:$managed\Microsoft.Web.WebView2.WinForms.dll",
    '/r:System.Drawing.dll', '/r:System.Windows.Forms.dll'
)
& $compiler @hostOptions @hostSources "$output\Version.cs"
if ($LASTEXITCODE -ne 0) { throw 'Desktop compilation failed.' }
& $compiler /nologo /target:exe /platform:x64 /optimize+ "/out:$output\Calculator.exe" "/resource:$PSScriptRoot\Calculator.lua,adapter" "$PSScriptRoot\Calculator.cs" "$output\Version.cs"
if ($LASTEXITCODE -ne 0) { throw 'Calculator compilation failed.' }
Write-Output "Compiled $output\Buildsmith.exe"

