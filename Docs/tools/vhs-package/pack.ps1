<#
 Builds the release package of the Stylizer add-on: a zip holding ONLY the `vhs\` folder (the program, its libraries, fonts, presets, taglines).
 The plugin downloads this file (backend/vhs.lua, RELEASE), checks its size and SHA-256, and unpacks it into <plugin>\vhs\.
   pwsh pack.ps1 [-Source <...\VHS-Cover-Generator>] [-Out <folder>] [-Version 1.0.0]
 Upload the zip as a release asset, then put the printed url / size / sha into RELEASE in backend/vhs.lua.
#>
param(
  [string]$Source = 'D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\Delivery\VHS-Cover-Generator',
  [string]$Out = 'D:\Code Projects\Steam Plugins\Artworks VHS Stylizer\Delivery',
  [string]$Version = '1.0.0'
)
$ErrorActionPreference = 'Stop'
if (-not (Test-Path (Join-Path $Source 'vhs\vhs_sidecar.exe'))) { throw "No vhs\vhs_sidecar.exe under $Source" }
$zip = Join-Path $Out "vhs-stylizer-$Version.zip"
Remove-Item -LiteralPath $zip -Force -ErrorAction SilentlyContinue
& "$env:SystemRoot\System32\tar.exe" -a -c -f $zip -C $Source vhs
if ($LASTEXITCODE -ne 0) { throw 'tar failed' }
$item = Get-Item -LiteralPath $zip
$sha = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLower()
"file : $($item.FullName)"
"size : $($item.Length)"
"sha  : $sha"
"RELEASE = { version = `"$Version`", url = `"<release asset url>`", size = $($item.Length), sha = `"$sha`" }"
