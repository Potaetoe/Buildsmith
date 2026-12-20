# Translate the existing Buildsmith mark into a multi-resolution Win32 icon.
[CmdletBinding()]
param([Parameter(Mandatory)][string] $Destination)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing

function New-BuildsmithMark([int]$edge) {
    $image = New-Object System.Drawing.Bitmap $edge,$edge
    $graphics = [System.Drawing.Graphics]::FromImage($image)
    $brush = [System.Drawing.SolidBrush]::new([System.Drawing.Color]::FromArgb(234,180,119))
    $buffer = [System.IO.MemoryStream]::new()
    try {
        $graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
        $graphics.ScaleTransform($edge/44.0, $edge/44.0)
        $graphics.TranslateTransform(2,2)
        $graphics.FillEllipse([System.Drawing.Brushes]::Black, -2,-2,44,44)
        foreach ($path in @('20,1 37,10 37,16 20,7 3,16 3,10','2,18 38,18 38,21 32,23 26,30 14,30 10,24 2,21','13,32 27,32 31,36 9,36','20,10 25,15 15,15')) {
            [System.Drawing.Point[]]$points = $path.Split(' ') | ForEach-Object {
                $x,$y = $_.Split(',')
                [System.Drawing.Point]::new([int]$x,[int]$y)
            }
            $graphics.FillPolygon($brush,$points)
        }
        $image.Save($buffer,[System.Drawing.Imaging.ImageFormat]::Png)
        return ,$buffer.ToArray()
    } finally {
        $buffer.Dispose()
        $brush.Dispose()
        $graphics.Dispose()
        $image.Dispose()
    }
}

$writer = [System.IO.BinaryWriter]::new([System.IO.File]::Create($Destination))
try {
    $sizes = @(16,24,32,48,64,128,256)
    $images = [System.Collections.ArrayList]::new()
    $writer.Write([uint16]0)
    $writer.Write([uint16]1)
    $writer.Write([uint16]$sizes.Length)
    $offset = 6 + 16 * $sizes.Length
    foreach ($size in $sizes) {
        [byte[]]$bytes = New-BuildsmithMark $size
        $null = $images.Add($bytes)
        $writer.Write([byte]($size%256))
        $writer.Write([byte]($size%256))
        $writer.Write([uint16]0)
        $writer.Write([uint16]1)
        $writer.Write([uint16]32)
        $writer.Write([uint32]$bytes.Length)
        $writer.Write([uint32]$offset)
        $offset += $bytes.Length
    }
    foreach ($image in $images) { $writer.Write([byte[]]$image) }
} finally { $writer.Dispose() }
