# Writes ui/scripts/core/brand-logos.js from the SVG files in ui/assets/brands/.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File tools\make-brand-logos.ps1
# Re-run whenever a logo file is added or changed. A missing file is skipped (its card keeps the
# fallback), so the browsers and the search engines can be done in any order.

$root = Split-Path -Parent $PSScriptRoot

# File names without .svg. The keys are the ids the code uses: the browser names for the import
# cards, and the engine ids from browser/search.rs for the search step.
$names = @(
    'arc', 'chrome',
    'duckduckgo', 'google', 'bing', 'brave', 'ecosia', 'startpage'
)

$lines = @(
    '/* Brand logos for the welcome tour, generated from ui/assets/brands/*.svg. Do not edit by hand. */'
    'const BRAND_LOGOS = {'
)
$found = 0
foreach ($n in $names) {
    $path = Join-Path $root "ui/assets/brands/$n.svg"
    if (-not (Test-Path $path)) {
        Write-Warning "No logo for '$n' (expected $path): its card keeps the fallback."
        continue
    }
    $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($path))
    $lines += "  ${n}: `"data:image/svg+xml;base64,$b64`","
    $found++
}
$lines += '};'

$out = Join-Path $root 'ui/scripts/core/brand-logos.js'
[IO.File]::WriteAllLines($out, $lines, (New-Object System.Text.UTF8Encoding $false))
Write-Output "Wrote $out with $found of $($names.Count) logos."
