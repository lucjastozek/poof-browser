# Writes ui/scripts/core/brand-logos.js from the SVG files in ui/assets/brands/.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File tools\make-brand-logos.ps1
# Re-run whenever a logo file changes.

$root = Split-Path -Parent $PSScriptRoot
$names = @('arc', 'chrome')   # file names without .svg; the code uses the same keys

$lines = @(
    '/* Brand logos for the welcome tour, generated from ui/assets/brands/*.svg. Do not edit by hand. */'
    'const BRAND_LOGOS = {'
)
foreach ($n in $names) {
    $path = Join-Path $root "ui/assets/brands/$n.svg"
    if (-not (Test-Path $path)) { throw "Missing logo: $path" }
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($path))
    $lines += "  ${n}: `"data:image/svg+xml;base64,$b64`","
}
$lines += '};'

$out = Join-Path $root 'ui/scripts/core/brand-logos.js'
[IO.File]::WriteAllLines($out, $lines, (New-Object System.Text.UTF8Encoding $false))
Write-Output "Wrote $out ($($names.Count) logos)"
