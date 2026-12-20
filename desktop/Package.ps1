# Build a clean Windows installer. Never copy the source tree wholesale.
[CmdletBinding()]
param(
    [string]$NodeLicense,
    [string]$WebView2Directory = (Join-Path $PSScriptRoot 'sdk')
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -LiteralPath (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$out = Join-Path $root 'dist'
$target = Join-Path $out 'Buildsmith-Setup-x64.msi'
$nodePath = (Get-Command node.exe -CommandType Application | Select-Object -First 1).Source
$nodeVersion = & $nodePath -p "process.versions.node"
if ($nodeVersion -notmatch '^\d+\.\d+\.\d+$' -or [version]$nodeVersion -lt [version]'22.0.0' -or
    (& $nodePath -p "process.arch") -ne 'x64') { throw 'Build with Node 22 or later for Windows x64.' }

function Assert-Publisher([string] $File, [string] $Name) {
    $signature = Get-AuthenticodeSignature -LiteralPath $File
    if ($signature.Status -ne 'Valid' -or !$signature.SignerCertificate.Subject.StartsWith("CN=$Name,")) {
        throw "Invalid $Name signature on $File."
    }
}
Assert-Publisher $nodePath 'OpenJS Foundation'
$components = @('Microsoft.Web.WebView2.WinForms.dll','Microsoft.Web.WebView2.Core.dll','WebView2Loader.dll')
foreach ($dll in $components) {
    $file = Join-Path $WebView2Directory $dll
    Assert-Publisher $file 'Microsoft Corporation'
    if ((Get-Item -LiteralPath $file).VersionInfo.FileVersion -ne '1.0.2365.46') {
        throw "Expected WebView2 SDK 1.0.2365.46. Run desktop\Setup-WebView2.ps1."
    }
}

& (Join-Path $PSScriptRoot 'Build.ps1')
$launcher = Join-Path $PSScriptRoot 'dist\Buildsmith.exe'
if ([Reflection.AssemblyName]::GetAssemblyName($launcher).Version.ToString(3) -ne $version) {
    throw 'The launcher and installer versions differ.'
}
Copy-Item -LiteralPath $launcher -Destination (Join-Path $root 'Buildsmith.exe') -Force
New-Item -ItemType Directory -Path $out -Force | Out-Null
$work = Join-Path $out ('stage-' + [Guid]::NewGuid().ToString('N'))
$stage = Join-Path $work 'Buildsmith'
$msi = Join-Path $work 'Buildsmith-Setup-x64.msi'
foreach ($part in 'runtime','desktop\sdk','lib','public') {
    New-Item -ItemType Directory -Path (Join-Path $stage $part) -Force | Out-Null
}
try {
    $app = @(
        'Buildsmith.exe', 'server.mjs', 'package.json', 'README.md',
        'lib\starter.json', 'public\index.html', 'public\mark.svg', 'public\ridge.svg',
        'public\style.css', 'public\workflow.css', 'public\tree.css', 'lib\agent.mjs',
        'lib\api.mjs', 'lib\build-actions.mjs', 'lib\build-creation.mjs', 'lib\build-ideas.mjs',
        'lib\build-profile.mjs', 'lib\build-review.mjs', 'lib\build-sources.mjs', 'lib\calc-input.mjs',
        'lib\calc-source.mjs', 'lib\calc-summary.mjs', 'lib\calc-worker.mjs', 'lib\calculator.mjs',
        'lib\campaign-report.mjs', 'lib\character-import.mjs', 'lib\character-sync.mjs', 'lib\character.mjs',
        'lib\codex-install.mjs', 'lib\commands.mjs', 'lib\desktop-access.mjs', 'lib\desktop-updates.mjs',
        'lib\discoveries.mjs', 'lib\discovery-plan.mjs', 'lib\experiments.mjs', 'lib\filter-profile.mjs',
        'lib\filter.mjs', 'lib\future-techniques.mjs', 'lib\game-exports.mjs', 'lib\game-files.mjs',
        'lib\guided-checks.mjs', 'lib\import-limits.mjs', 'lib\importer.mjs', 'lib\library-store.mjs',
        'lib\news-fields.mjs', 'lib\news-ideas.mjs', 'lib\news-job.mjs', 'lib\news-profile.mjs',
        'lib\news-report.mjs', 'lib\news-schema.mjs', 'lib\news-sources.mjs', 'lib\news.mjs',
        'lib\novelty.mjs', 'lib\patch-index.mjs', 'lib\plan-history.mjs', 'lib\planner-data.mjs',
        'lib\planner-format.mjs', 'lib\planner-gear.mjs', 'lib\planner-passives.mjs', 'lib\planner-skills.mjs',
        'lib\planner.mjs', 'lib\pob-build.mjs', 'lib\pob-client.mjs', 'lib\pob-items.mjs',
        'lib\pob-response.mjs', 'lib\pob-saves.mjs', 'lib\pob-xml.mjs', 'lib\pobtree.mjs',
        'lib\preferences.mjs', 'lib\ranking.mjs', 'lib\recommendations.mjs', 'lib\research-fields.mjs',
        'lib\research-job.mjs', 'lib\research-records.mjs', 'lib\research-report.mjs', 'lib\research.mjs',
        'lib\review-session.mjs', 'lib\roster.mjs', 'lib\search-budget.mjs', 'lib\search-events.mjs',
        'lib\search-runner.mjs', 'lib\simulation.mjs', 'lib\source-links.mjs', 'lib\starter.mjs',
        'lib\tree-art.mjs', 'lib\tree-data.mjs', 'lib\tree-map.mjs', 'lib\trial-batch.mjs',
        'lib\trial-measurement.mjs', 'lib\trial-report.mjs', 'lib\updates.mjs', 'lib\upgrades.mjs',
        'lib\workspace.mjs', 'public\app.js', 'public\build-editor.js', 'public\character-view.js',
        'public\characters.js', 'public\checks.js', 'public\coach.js', 'public\compare.js',
        'public\comparison-result.js', 'public\dialogs.js', 'public\equipment.js', 'public\game-files.js',
        'public\goal.js', 'public\history.js', 'public\item-stats.js', 'public\library.js',
        'public\local-checks.js', 'public\loot-filter.js', 'public\navigation.js', 'public\passive-editor.js',
        'public\passive-rules.js',
        'public\plan-summary.js', 'public\planner.js', 'public\preferences.js', 'public\receipts.js',
        'public\report-checks.js', 'public\report-evidence.js', 'public\report-history.js', 'public\report-ideas.js',
        'public\report-measurements.js', 'public\report-news.js', 'public\report-review.js', 'public\reports.js',
        'public\review-actions.js', 'public\rotation-costs.js', 'public\rotation.js', 'public\session.js',
        'public\settings.js', 'public\sources.js', 'public\sync.js', 'public\tree-canvas.js',
        'public\tree-controls.js', 'public\tree-layout.js', 'public\tree-panel.js', 'public\tree-plan.js',
        'public\tree-search.js', 'public\tree.js', 'public\updates.js', 'public\views.js',
        'public\workflow.js'
    )
    foreach ($name in $app) {
        Copy-Item -LiteralPath (Join-Path $root $name) -Destination (Join-Path $stage $name)
    }
    foreach ($dll in $components) {
        Copy-Item -LiteralPath (Join-Path $WebView2Directory $dll) -Destination (Join-Path $stage 'desktop\sdk')
    }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'WebView2-LICENSE.txt') -Destination (Join-Path $stage 'desktop\sdk\LICENSE.txt')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'dist\Calculator.exe') -Destination (Join-Path $stage 'runtime\Calculator.exe')
    Copy-Item -LiteralPath $nodePath -Destination (Join-Path $stage 'runtime\node.exe')
    $license = Join-Path $stage 'runtime\LICENSE.txt'
    if (!$NodeLicense) { $NodeLicense = Join-Path (Split-Path -Parent $nodePath) 'LICENSE' }
    if (Test-Path -LiteralPath $NodeLicense -PathType Leaf) {
        Copy-Item -LiteralPath $NodeLicense -Destination $license
    } else {
        Invoke-WebRequest -Uri "https://raw.githubusercontent.com/nodejs/node/v$nodeVersion/LICENSE" -OutFile $license -UseBasicParsing
    }
    if ((Get-Content -LiteralPath $license -TotalCount 1) -notmatch 'Node.js is licensed') { throw 'Missing Node.js license.' }

    $oldHome = $env:TEST_HOME
    try {
        $env:TEST_HOME = $stage
        & $nodePath (Join-Path $root 'test-support\desktop-check.mjs')
        if ($LASTEXITCODE -ne 0) { throw 'Packaged app smoke tests failed.' }
    } finally { $env:TEST_HOME = $oldHome }

    & (Join-Path $PSScriptRoot 'installer\Build-Msi.ps1') -Source $stage -Version $version -Output $msi
    Copy-Item -LiteralPath $msi -Destination $target -Force
    if ((Get-FileHash -LiteralPath $target).Hash -ne (Get-FileHash -LiteralPath $msi).Hash) { throw 'Installer copy failed.' }
    Write-Output "Buildsmith $version with Node.js $nodeVersion is ready at $target"
} finally {
    $absolute = (Resolve-Path -LiteralPath $work).Path
    if ((Split-Path -Parent $absolute) -eq (Resolve-Path -LiteralPath $out).Path -and
        (Split-Path -Leaf $absolute) -match '^stage-[a-f0-9]{32}$' -and
        !((Get-Item -LiteralPath $work).Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        Remove-Item -LiteralPath $absolute -Force -Recurse
    }
}
