# Build a per-user x64 MSI with the Windows tools already on the runner.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][string]$Source,
    [Parameter(Mandatory)][string]$Version,
    [Parameter(Mandatory)][string]$Output
)
Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'MsiSupport.ps1')

if ($Version -notmatch '^(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,4})$' -or
    [int]$Matches[1] -gt 255 -or [int]$Matches[2] -gt 255 -or [int]$Matches[3] -gt 65535) {
    throw 'Windows Installer requires a numeric major.minor.patch version up to 255.255.65535.'
}
$Source = (Resolve-Path -LiteralPath $Source).Path.TrimEnd('\')
$Output = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($Output)
if ([IO.Path]::GetExtension($Output) -ne '.msi' -or (Test-Path -LiteralPath $Output) -or
    $Output.StartsWith(($Source + '\'), [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Choose a new MSI filename outside the staged application.'
}
$icon = Join-Path (Split-Path -Parent $PSScriptRoot) 'dist\Buildsmith.ico'
$files = @(Get-PackageFiles $Source)
if ('Buildsmith.exe' -notin $files) { throw 'The staged folder must contain Buildsmith.exe.' }

# A Windows Installer text archive begins with column names, types and primary keys.
function Add-PackageTable($Table, $Columns, $Types, $Keys, [string[]]$Rows) {
    $headers = @($Columns, $Types, "$Table $Keys").Replace(' ', [string][char]9)
    [IO.File]::WriteAllLines((Join-Path $work "$Table.idt"), [string[]]($headers + $Rows), [Text.Encoding]::ASCII)
    try { [void]$db.Import($work, "$Table.idt") }
    catch { throw "Failed to import $Table. $($_.Exception.Message)" }
}

function New-TableRow { $args -join [char]9 }

function Add-BinaryData([string]$Table, [string]$Name, [string]$Path) {
    $query = 'INSERT INTO `' + $Table + '` (`Name`,`Data`) VALUES (?,?)'
    $view = $db.OpenView($query)
    $rec = $installer.CreateRecord(2)
    try {
        $rec.StringData(1) = $Name
        [void]$rec.SetStream(2, $Path)
        [void]$view.Execute($rec)
    } finally {
        [void]$view.Close()
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($rec)
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view)
    }
}

function New-PayloadCabinet([string]$Directory) {
    # Give MakeCab only generated identifiers. Spaces and non-ASCII user paths do not enter its DDF.
    $ddf = @(
        '.OPTION EXPLICIT'
        '.Set Cabinet=on'
        '.Set Compress=on'
        '.Set CompressionType=MSZIP'
        '.Set MaxDiskSize=0'
        '.Set MaxCabinetSize=0'
        '.Set CabinetNameTemplate=payload.cab'
        '.Set DiskDirectoryTemplate=.'
        '.Set InfFileName=payload.inf'
        '.Set RptFileName=payload.rpt'
        for ($i = 0; $i -lt $files.Count; $i++) {
            $id = 'F{0:D5}' -f ($i+1)
            [IO.File]::Copy((Join-Path $Source $files[$i]), (Join-Path $Directory $id))
            $id
        }
    )
    [IO.File]::WriteAllLines((Join-Path $Directory 'payload.ddf'), [string[]]$ddf, [Text.Encoding]::ASCII)
    Push-Location -LiteralPath $Directory
    try {
        $result = & "$env:SystemRoot\System32\makecab.exe" /F payload.ddf 2>&1
        if ($LASTEXITCODE -ne 0) { throw "MakeCab failed. $result" }
    } finally { Pop-Location }
}

Invoke-PackageWorkspace {
    param($work)
    New-PayloadCabinet $work
    $installer = New-Object -ComObject WindowsInstaller.Installer
    $db = $installer.OpenDatabase($Output, 3)
    try {
        $info = $db.SummaryInformation(12)
        $info.Property(1) = [int16]1252
        $info.Property(2) = 'Installation Database'
        $info.Property(3) = 'Buildsmith for Windows'
        $info.Property(4) = 'Buildsmith'
        $info.Property(7) = 'x64;1033'
        $info.Property(9) = [guid]::NewGuid().ToString('B').ToUpperInvariant()
        $info.Property(14) = 500
        $info.Property(15) = 10  # compressed, long filenames, no elevation
        [void]$info.Persist()
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($info)

        Add-PackageTable Property 'Property Value' 's72 l0' Property @(
            New-TableRow ProductName Buildsmith
            New-TableRow Manufacturer Buildsmith
            New-TableRow ProductCode (Get-BuildsmithGuid "Product/$Version")
            New-TableRow ProductVersion $Version
            New-TableRow ProductLanguage 1033
            New-TableRow UpgradeCode $UpgradeCode
            New-TableRow SecureCustomProperties 'BS_OLDER;BS_NEWER'
            New-TableRow INSTALLLEVEL 1
            New-TableRow ARPNOMODIFY 1
            if (Test-Path -LiteralPath $icon -PathType Leaf) { New-TableRow ARPPRODUCTICON 'Buildsmith.ico' }
        )
        if (Test-Path -LiteralPath $icon -PathType Leaf) {
            $view = $db.OpenView('CREATE TABLE `Icon` (`Name` CHAR(72) NOT NULL, `Data` OBJECT NOT NULL PRIMARY KEY `Name`)')
            [void]$view.Execute()
            [void]$view.Close()
            [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($view)
            Add-BinaryData Icon 'Buildsmith.ico' $icon
        }
        # The first row selects older versions for removal. The second detects newer installations.
        Add-PackageTable Upgrade 'UpgradeCode VersionMin VersionMax Language Attributes Remove ActionProperty' 's38 S20 S20 S255 i4 S255 s72' 'UpgradeCode VersionMin VersionMax Language Attributes' @(
            New-TableRow $UpgradeCode '' $Version '' 0 '' BS_OLDER
            New-TableRow $UpgradeCode $Version '' '' 258 '' BS_NEWER
        )
        Add-PackageTable LaunchCondition 'Condition Description' 's255 l255' Condition @(
            New-TableRow 'Installed OR NOT BS_NEWER' 'A newer version of Buildsmith is already installed.'
            New-TableRow 'Installed OR NOT ALLUSERS' 'Install Buildsmith for your own Windows account.'
        )
        Add-PackageTable Feature 'Feature Feature_Parent Title Description Display Level Directory_ Attributes' 's38 S38 L64 L255 I2 i2 S72 i2' Feature @(
            New-TableRow Main '' Buildsmith 'Buildsmith desktop companion' 1 1 INSTALLDIR 24
        )
        $directories = @(
            New-TableRow TARGETDIR '' SourceDir
            New-TableRow LocalAppDataFolder TARGETDIR '.'
            New-TableRow UserPrograms LocalAppDataFolder Programs
            New-TableRow INSTALLDIR UserPrograms 'BUILDS~1|Buildsmith'
            New-TableRow ProgramMenuFolder TARGETDIR '.'
        )
        $folders = @{'' = 'INSTALLDIR'}
        $components = @()
        $links = @()
        $registry = @()
        $fileRows = @()
        $shortcut = ''
        $launcherComponent = ''
        for ($i = 0; $i -lt $files.Count; $i++) {
            $name = $files[$i]
            $sequence = $i + 1
            $id = 'F{0:D5}' -f $sequence
            $path = ''
            $parent = 'INSTALLDIR'
            foreach ($part in ([IO.Path]::GetDirectoryName($name) -split '\\')) {
                if (!$part) { continue }
                $path += "\$part"
                if (!$folders.ContainsKey($path)) {
                    $key = 'D{0:D5}' -f $folders.Count
                    $folders[$path] = $key
                    $directories += New-TableRow $key $parent "$key|$part"
                }
                $parent = $folders[$path]
            }
            # Per-user components need an HKCU registry key path. Use the stable component
            # identifier as value name so file additions do not change another file's marker.
            $guid = Get-BuildsmithGuid ("File/" + $name.ToLowerInvariant())
            $components += New-TableRow "C$id" $guid $parent 260 '' "R$id"
            $links += New-TableRow Main "C$id"
            $registry += New-TableRow "R$id" 1 'Software\Buildsmith\Installer' $guid $Version "C$id"
            $file = Get-Item -LiteralPath (Join-Path $Source $name)
            $ver = ''
            if ($file.Extension -in '.exe','.dll') {
                $v = $file.VersionInfo
                if ($v.FileVersion) { $ver = @($v.FileMajorPart,$v.FileMinorPart,$v.FileBuildPart,$v.FilePrivatePart) -join '.' }
            }
            $fileRows += New-TableRow $id "C$id" "$id|$($file.Name)" $file.Length $ver '' 512 $sequence
            if ($name -eq 'Buildsmith.exe') {
                $launcherComponent = "C$id"
                $shortcut = New-TableRow Buildsmith ProgramMenuFolder 'BUILDS~1|Buildsmith' "C$id" "[#$id]" '' Buildsmith '' '' '' 1 INSTALLDIR '' '' '' ''
            }
        }
        Add-PackageTable Directory 'Directory Directory_Parent DefaultDir' 's72 S72 l255' Directory $directories
        Add-PackageTable Component 'Component ComponentId Directory_ Attributes Condition KeyPath' 's72 S38 s72 i2 S255 S72' Component $components
        Add-PackageTable FeatureComponents 'Feature_ Component_' 's38 s72' 'Feature_ Component_' $links
        Add-PackageTable Registry 'Registry Root Key Name Value Component_' 's72 i2 l255 L255 L0 s72' Registry $registry
        Add-PackageTable File 'File Component_ FileName FileSize Version Language Attributes Sequence' 's72 s72 l255 i4 S72 S20 I2 i2' File $fileRows
        Add-PackageTable Shortcut 'Shortcut Directory_ Name Component_ Target Arguments Description Hotkey Icon_ IconIndex ShowCmd WkDir DisplayResourceDLL DisplayResourceId DescriptionResourceDLL DescriptionResourceId' 's72 s72 l128 s72 s72 S255 L255 I2 S72 I2 I2 S72 S255 I2 S255 I2' Shortcut @($shortcut)
        # Empty package folders only. Never delete wildcard paths, the shared Programs
        # folder, the character library, or files added manually after installation.
        Add-PackageTable RemoveFile 'FileKey Component_ FileName DirProperty InstallMode' 's72 s72 L255 s72 i2' FileKey @(
            foreach ($key in ($folders.Values | Sort-Object)) {
                New-TableRow "Dir_$key" $launcherComponent '' $key 2
            }
        )
        Add-PackageTable Media 'DiskId LastSequence DiskPrompt Cabinet VolumeLabel Source' 'i2 i2 L64 S255 S32 S72' DiskId @(
            New-TableRow 1 $files.Count '' '#payload.cab' '' ''
        )

        # Keep removal inside the rollback transaction, before ProcessComponents.
        Add-PackageTable InstallExecuteSequence 'Action Condition Sequence' 's72 S255 I2' Action @(
            New-TableRow FindRelatedProducts '' 25
            New-TableRow LaunchConditions '' 100
            New-TableRow ValidateProductID '' 700
            New-TableRow CostInitialize '' 800
            New-TableRow FileCost '' 900
            New-TableRow CostFinalize '' 1000
            New-TableRow InstallValidate '' 1400
            New-TableRow InstallInitialize '' 1500
            New-TableRow RemoveExistingProducts BS_OLDER 1510
            New-TableRow ProcessComponents '' 1600
            New-TableRow UnpublishFeatures '' 1800
            New-TableRow RemoveRegistryValues '' 2600
            New-TableRow RemoveShortcuts '' 3200
            New-TableRow RemoveFiles '' 3500
            New-TableRow RemoveFolders '' 3600
            New-TableRow InstallFiles '' 4000
            New-TableRow CreateShortcuts '' 4500
            New-TableRow WriteRegistryValues '' 5000
            New-TableRow RegisterUser '' 6000
            New-TableRow RegisterProduct '' 6100
            New-TableRow PublishFeatures '' 6300
            New-TableRow PublishProduct '' 6400
            New-TableRow InstallFinalize '' 6600
        )
        Add-BinaryData _Streams 'payload.cab' (Join-Path $work 'payload.cab')
        [void]$db.Commit()
    } finally {
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($db)
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($installer)
    }
}
& (Join-Path $PSScriptRoot 'Test-Msi.ps1') -Source $Source -Version $Version -Output $Output
