<#
.SYNOPSIS  Prepares a plugin release: writes manifest.json next to the built .star and lists what to upload. Uploads nothing.
.PARAMETER Star  The built plugin file (what `bun run build` leaves in <Steam>\millennium\plugins\dev.hudock.gamepageenhancer.star).
.PARAMETER OutDir  Where to put the release files (default installer\release).
.PARAMETER Notes   One-paragraph changelog for manifest.json.
#>
param(
	[Parameter(Mandatory)][string]$Star,
	[string]$OutDir = '',
	[string]$Notes = ''
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$repo = Split-Path $here -Parent
$id = 'dev.hudock.gamepageenhancer'

if (-not (Test-Path $Star)) { throw "Star file not found: $Star" }
$toml = Join-Path $repo 'plugins\game-page-enhancer\millennium.toml'
$m = Select-String -Path $toml -Pattern '^\s*version\s*=\s*"([^"]+)"' | Select-Object -First 1
if (-not $m) { throw "No version in $toml" }
$version = $m.Matches[0].Groups[1].Value
if ($version -notmatch '^[0-9A-Za-z.+-]+$') { throw "Odd version string: $version" }

if (-not $OutDir) { $OutDir = Join-Path $here 'release' }
New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$file = "$id.star" # no version in the name: a hand-placed download then replaces the plugin file instead of sitting next to it as a second copy
$dest = Join-Path $OutDir $file
Copy-Item -LiteralPath $Star -Destination $dest -Force

$item = Get-Item $dest
$sha = (Get-FileHash -LiteralPath $dest -Algorithm SHA256).Hash.ToLower()
$manifest = [ordered]@{ version = $version; file = $file; size = [int64]$item.Length; sha256 = $sha; notes = $Notes }
$json = $manifest | ConvertTo-Json -Compress
[IO.File]::WriteAllText((Join-Path $OutDir 'manifest.json'), $json, (New-Object Text.UTF8Encoding($false)))

""
"Release $version prepared in $OutDir"
"  $file   ($($item.Length) bytes)"
"  manifest.json   $json"
""
"Upload to a NEW GitHub release tagged v$version on DatBoi302/Steam-Nativefier (nothing was uploaded):"
"  1. $dest"
"  2. $(Join-Path $OutDir 'manifest.json')"
"  3. (optional, for people who download it by hand) installer\Output\SteamNativefierSetup.exe  - build it first with installer\build.ps1"
"The 'latest' release must be this one: manifest.json is fetched from .../releases/latest/download/manifest.json."
