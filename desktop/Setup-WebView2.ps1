# Optional, for machines with no compatible WebView2 SDK assemblies.
# Installs three Microsoft components locally in desktop\sdk.
# Requires the Microsoft Edge WebView2 Evergreen Runtime separately.
$ErrorActionPreference = 'Stop'
$version = '1.0.2365.46'
$url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
$target = Join-Path $PSScriptRoot 'sdk'
$scratch = Join-Path $env:TEMP ('Buildsmith-WebView2-' + [guid]::NewGuid().ToString('N'))
New-Item -ItemType Directory -Path $scratch | Out-Null
$download = Join-Path $scratch 'Microsoft.Web.WebView2.nupkg'
$members = @('lib/net462/Microsoft.Web.WebView2.Core.dll',
             'lib/net462/Microsoft.Web.WebView2.WinForms.dll',
             'runtimes/win-x64/native/WebView2Loader.dll')
$previous = [Net.ServicePointManager]::SecurityProtocol
try {
    [Net.ServicePointManager]::SecurityProtocol = $previous -bor [Net.SecurityProtocolType]::Tls12
    Invoke-WebRequest -Uri $url -OutFile $download -UseBasicParsing
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $archive = [IO.Compression.ZipFile]::OpenRead($download)
    try {
        foreach ($entryName in $members) {
            $entry = $archive.GetEntry($entryName)
            if (!$entry) { throw "Microsoft package is missing $entryName." }
            $file = Join-Path $scratch $entry.Name
            [IO.Compression.ZipFileExtensions]::ExtractToFile($entry,$file)
            $signed = Get-AuthenticodeSignature -LiteralPath $file
            if ($signed.Status -ne 'Valid' -or $signed.SignerCertificate.Subject -notmatch '^CN=Microsoft Corporation,') {
                throw "Microsoft signature check failed for $entryName. Nothing was installed."
            }
        }
    } finally { $archive.Dispose() }
    New-Item -ItemType Directory -Path $target -Force | Out-Null
    foreach ($member in $members) {
        $file = Join-Path $scratch ([IO.Path]::GetFileName($member))
        Copy-Item -LiteralPath $file -Destination $target -Force
    }
    Write-Output 'Microsoft components are ready. Open Buildsmith.exe.'
} finally {
    [Net.ServicePointManager]::SecurityProtocol = $previous
    foreach ($member in $members) {
        $file = Join-Path $scratch ([IO.Path]::GetFileName($member))
        if (Test-Path -LiteralPath $file -PathType Leaf) { Remove-Item -LiteralPath $file -Force }
    }
    if (Test-Path -LiteralPath $download -PathType Leaf) { Remove-Item -LiteralPath $download -Force }
    if (!(Get-ChildItem -LiteralPath $scratch -Force)) { Remove-Item -LiteralPath $scratch }
}

