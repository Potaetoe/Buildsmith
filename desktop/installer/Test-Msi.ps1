# Read back the MSI and verify its deployment metadata and every file without installing it.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$Output
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'MsiSupport.ps1')
$Source = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$Output = (Resolve-Path -LiteralPath $Output).Path
$files = @(Get-PackageFiles $Source)

function Read-Table([string]$Table, [string]$Columns) {
    $names = $Columns -split ' '
    $query = 'SELECT `' + ($names -join '`, `') + '` FROM `' + $Table + '`'
    $view = $db.OpenView($query)
    [void]$view.Execute()
    try {
        while ($row = $view.Fetch()) {
            $fields = @{}
            for ($i = 0; $i -lt $names.Length; $i++) { $fields[$names[$i]] = $row.StringData($i+1) }
            [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($row)
            [pscustomobject]$fields
        }
    } finally {
        [void]$view.Close()
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view)
    }
}

function Export-Cabinet([string]$Path) {
    $view = $db.OpenView('SELECT `Data` FROM `_Streams` WHERE `Name`=''payload.cab''')
    [void]$view.Execute()
    try {
        $row = $view.Fetch()
        if (!$row) { throw 'Missing embedded cabinet.' }
        $remaining = $row.DataSize(1)
        $outputFile = [IO.File]::OpenWrite($Path)
        try {
            # msiReadStreamBytes returns a BSTR with one byte per character.
            $encoding = [Text.Encoding]::GetEncoding(28591)
            while ($remaining -gt 0) {
                $length = [Math]::Min($remaining, 262144)
                $chunk = $encoding.GetBytes($row.ReadStream(1, $length, 1))
                if ($chunk.Length -ne $length) { throw 'Truncated embedded cabinet.' }
                $outputFile.Write($chunk, 0, $length)
                $remaining -= $length
            }
        } finally {
            $outputFile.Dispose()
            [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($row)
        }
    } finally {
        [void]$view.Close()
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view)
    }
}

$installer = New-Object -ComObject WindowsInstaller.Installer
$db = $installer.OpenDatabase($Output, 0)
try {
    $info = $db.SummaryInformation(0)
    if ($info.Property(7) -ne 'x64;1033' -or $info.Property(15) -ne 10) {
        throw 'Expected a per-user x64 package with compressed files.'
    }
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($info)
    $properties = @{}
    foreach ($row in Read-Table Property 'Property Value') { $properties[$row.Property] = $row.Value }
    if ($properties.ProductCode -ne (Get-BuildsmithGuid "Product/$Version") -or
        $properties.ProductVersion -ne $Version -or $properties.UpgradeCode -ne $UpgradeCode -or
        $properties.ContainsKey('ALLUSERS')) { throw 'Incorrect product identity or install scope.' }
    $upgrades = @(Read-Table Upgrade 'UpgradeCode VersionMin VersionMax Attributes ActionProperty')
    $older = $upgrades | Where-Object ActionProperty -eq BS_OLDER
    $newer = $upgrades | Where-Object ActionProperty -eq BS_NEWER
    if ($older.VersionMax -ne $Version -or $older.Attributes -ne '0' -or $older.UpgradeCode -ne $UpgradeCode -or
        $newer.VersionMin -ne $Version -or $newer.Attributes -ne '258' -or $newer.UpgradeCode -ne $UpgradeCode) {
        throw 'Incorrect upgrade or downgrade boundaries.'
    }
    $actions = @{}
    foreach ($row in Read-Table InstallExecuteSequence 'Action Sequence') { $actions[$row.Action] = [int]$row.Sequence }
    if ($actions.FindRelatedProducts -ge $actions.LaunchConditions -or
        $actions.InstallInitialize -ge $actions.RemoveExistingProducts -or
        $actions.RemoveExistingProducts -ge $actions.ProcessComponents) { throw 'Unsafe upgrade sequence.' }

    $directories = @{}
    foreach ($row in Read-Table Directory 'Directory Directory_Parent DefaultDir') { $directories[$row.Directory] = $row }
    if ($directories.INSTALLDIR.Directory_Parent -ne 'UserPrograms' -or
        $directories.INSTALLDIR.DefaultDir -ne 'BUILDS~1|Buildsmith' -or
        $directories.UserPrograms.Directory_Parent -ne 'LocalAppDataFolder' -or
        $directories.UserPrograms.DefaultDir -ne 'Programs') { throw 'Incorrect installation folder.' }
    $components = @{}
    foreach ($row in Read-Table Component 'Component Directory_') { $components[$row.Component] = $row.Directory_ }
    foreach ($row in Read-Table Registry 'Root Key') {
        if ($row.Root -ne '1' -or $row.Key -ne 'Software\Buildsmith\Installer') { throw 'Unexpected registry target.' }
    }
    foreach ($row in Read-Table RemoveFile 'FileName DirProperty InstallMode') {
        if ($row.FileName -or $row.DirProperty -notmatch '^(INSTALLDIR|D[0-9]{5})$' -or $row.InstallMode -ne '2') {
            throw 'Expected removal of empty program folders on uninstall only.'
        }
    }
    $media = Read-Table Media 'Cabinet LastSequence'
    $records = @(Read-Table File 'File FileName FileSize Sequence Component_')
    if ($media.Cabinet -ne '#payload.cab' -or $media.LastSequence -ne $files.Count -or
        $records.Count -ne $files.Count) { throw 'Incomplete MSI file list.' }
    $shortcut = Read-Table Shortcut 'Directory_ Name Target WkDir'
    Invoke-PackageWorkspace {
        param($work)
        $cab = Join-Path $work 'payload.cab'
        Export-Cabinet $cab
        $payload = (New-Item -ItemType Directory -Path (Join-Path $work 'payload')).FullName
        $result = & "$env:SystemRoot\System32\expand.exe" $cab '-F:*' $payload 2>&1
        if ($LASTEXITCODE -ne 0 -or @(Get-ChildItem -LiteralPath $payload -Force).Count -ne $files.Count) {
            throw "Cabinet expansion failed. $result"
        }
        $seen = @{}
        foreach ($file in $records) {
            $name = ($file.FileName -split '\|')[-1]
            $directory = $components[$file.Component_]
            for ($depth = 0; $directory -ne 'INSTALLDIR'; $depth++) {
                if ($depth -ge $directories.Count) { throw 'Invalid directory hierarchy.' }
                $folder = $directories[$directory]
                $name = (($folder.DefaultDir -split '\|')[-1]) + '\' + $name
                $directory = $folder.Directory_Parent
            }
            if ($name -notin $files -or $seen.ContainsKey($name) -or $file.File -notmatch '^F\d{5}$') {
                throw "Unexpected package entry $name."
            }
            $seen[$name] = $true
            $original = Join-Path $Source $name
            $actual = Join-Path $payload $file.File
            if ((Get-Item -LiteralPath $actual).Length -ne $file.FileSize -or
                (Get-FileHash -LiteralPath $original).Hash -ne (Get-FileHash -LiteralPath $actual).Hash) {
                throw "Cabinet data mismatch for $name."
            }
            if ($name -eq 'Buildsmith.exe' -and ($shortcut.Directory_ -ne 'ProgramMenuFolder' -or
                $shortcut.Name -ne 'BUILDS~1|Buildsmith' -or $shortcut.WkDir -ne 'INSTALLDIR' -or
                $shortcut.Target -ne "[#$($file.File)]")) { throw 'Incorrect Start menu target.' }
        }
    }
} finally {
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($db)
    [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($installer)
}
Write-Host "Verified Buildsmith $Version MSI and all $($files.Count) packaged files."
