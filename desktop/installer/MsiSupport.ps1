# Shared by the package builder and its read-only verifier.
$UpgradeCode = '{5CB4F660-E76D-4106-9C8B-BECA80FD9403}'

function Get-BuildsmithGuid([string]$Name) {
    # UUIDv8. Components retain their IDs across versions. ProductCode changes on each release.
    $hash = [Security.Cryptography.SHA256]::Create()
    try { $bytes = $hash.ComputeHash([Text.Encoding]::UTF8.GetBytes("$UpgradeCode/$Name")) }
    finally { $hash.Dispose() }
    $bytes[7] = ($bytes[7] -band 15) -bor 128
    $bytes[8] = ($bytes[8] -band 63) -bor 128
    return ([guid]::new([byte[]]$bytes[0..15])).ToString('B').ToUpperInvariant()
}

function Get-PackageFiles([string]$Source) {
    $base = Get-Item -LiteralPath $Source -Force
    if (!$base.PSIsContainer -or ($base.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
        throw 'Use a regular staged application folder.'
    }
    $prefix = $base.FullName.TrimEnd('\') + '\'
    $items = Get-ChildItem -LiteralPath $base.FullName -Recurse -Force | Sort-Object FullName
    foreach ($item in $items) {
        $name = $item.FullName.Substring($prefix.Length)
        if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or
            ($item.Attributes -band [IO.FileAttributes]::Hidden) -or
            $name -notmatch '^[a-zA-Z0-9_ .\\-]+$' -or
            $name -match '(^|\\)(\.|data\\|exports\\|ggg\.mjs$|builds\.json|poe_api_response\.json|Settings\.xml)|\.(build|filter|log|pdb|zip|msi)$') {
            throw "Unexpected staged path $name. Package a clean release directory."
        }
        if (!$item.PSIsContainer) { $name }
    }
}

function Invoke-PackageWorkspace([scriptblock]$Operation) {
    $parent = (Resolve-Path -LiteralPath ([IO.Path]::GetTempPath())).Path
    $path = Join-Path $parent ('bs-' + [guid]::NewGuid().ToString('N').Substring(0,16))
    $work = (New-Item -ItemType Directory -Path $path -ErrorAction Stop).FullName
    try { & $Operation $work }
    finally {
        $folder = Get-Item -LiteralPath $work -Force
        if ($folder.FullName -eq [IO.Path]::GetFullPath($path) -and
            $folder.Parent.FullName -eq $parent.TrimEnd('\') -and
            !($folder.Attributes -band [IO.FileAttributes]::ReparsePoint)) {
            Remove-Item -LiteralPath $folder.FullName -Recurse -Force
        }
    }
}
