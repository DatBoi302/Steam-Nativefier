<#
.SYNOPSIS  One command for a release: bump the version, check, build, commit, push, publish on GitHub, confirm installed copies see it.
.DESCRIPTION
  Every step that went wrong by hand at least once is in here:
   - the version lives only in millennium.toml (sync-version.mjs regenerates backend/appversion.lua and frontend/appversion.ts);
   - the release build goes to a temp folder, so the dev build in Steam is left alone;
   - package.json gets line-ending-only changes from the build: they are thrown away;
   - `gh` must run without GITHUB_TOKEN / GH_TOKEN (the environment's token gets HTTP 403; the keyring login works);
   - `--target` needs the FULL commit SHA, and the commit must be pushed first;
   - GitHub's releases/latest redirect is cached for a minute or two: the script waits until it serves the new manifest.
  Commit your feature work first: the tree under plugins/ and installer/ must be clean (only the version bump is committed here).
.PARAMETER Version  The new version, x.y.z, higher than the current one.
.PARAMETER Notes    Changelog: the first line goes into manifest.json (shown in the plugin), the whole text is the release body.
.PARAMETER DryRun   Build and check everything, then undo the version bump. Nothing is committed, pushed or uploaded.
.EXAMPLE   pwsh installer\publish.ps1 -Version 0.2.3 -Notes "Update check 30 s after start."
#>
param(
	[Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version,
	[Parameter(Mandatory)][string]$Notes,
	[switch]$DryRun
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$plugin = Join-Path $repo 'plugins\game-page-enhancer'
$toml = Join-Path $plugin 'millennium.toml'
$owner = 'DatBoi302/Steam-Nativefier'
$id = 'dev.hudock.gamepageenhancer'
function Write-Step($t) { Write-Host "`n== $t" -ForegroundColor Cyan }
function Invoke-Git { & git.exe -C $repo @args; if ($LASTEXITCODE) { throw "git $args failed" } }
# gh with the keyring login (the environment token is refused for releases)
function Invoke-Gh { $t = $env:GITHUB_TOKEN, $env:GH_TOKEN; $env:GITHUB_TOKEN = $null; $env:GH_TOKEN = $null; try { & gh.exe @args } finally { $env:GITHUB_TOKEN, $env:GH_TOKEN = $t } }

Write-Step 'Preflight'
if ((Invoke-Git rev-parse --abbrev-ref HEAD) -ne 'master') { throw 'Not on master.' }
$dirty = Invoke-Git status --porcelain -- plugins installer README.md Docs/Developing.md | Where-Object { $_ -notmatch 'package\.json$' }
if ($dirty) { throw "Commit or stash these first:`n$($dirty -join "`n")" }
Invoke-Git fetch -q origin master
if ((Invoke-Git rev-list --count 'HEAD..origin/master') -ne '0') { throw 'origin/master has commits you do not have: pull first.' }
$raw = [IO.File]::ReadAllText($toml)
$cur = [regex]::Match($raw, '(?m)^version\s*=\s*"(\d+\.\d+\.\d+)"').Groups[1].Value
if (-not $cur) { throw 'No version in millennium.toml' }
if ([version]$Version -le [version]$cur) { throw "Version $Version is not higher than the current $cur." }
Invoke-Gh release view "v$Version" --repo $owner *> $null
if ($LASTEXITCODE -eq 0) { throw "Release v$Version already exists." }
Write-Host "  $cur -> $Version"

$bumped = $false
try {
	Write-Step 'Version bump'
	[IO.File]::WriteAllText($toml, [regex]::Replace($raw, '(?m)^(version\s*=\s*")\d+\.\d+\.\d+(")', "`${1}$Version`${2}"), (New-Object Text.UTF8Encoding($false)))
	$bumped = $true
	Push-Location $plugin
	try {
		& node scripts/sync-version.mjs; if ($LASTEXITCODE) { throw 'sync-version failed' }

		Write-Step 'Type-check'
		& .\node_modules\.bin\tsc.exe --noEmit -p .; if ($LASTEXITCODE) { throw 'tsc reported errors' }
		$luaCheck = Join-Path $HOME '.claude\skills\millennium-plugin-dev\scripts\lua_check.py'
		if (Test-Path $luaCheck) { Write-Step 'Lua check'; & python $luaCheck backend; if ($LASTEXITCODE) { throw 'Lua check failed' } }

		Write-Step 'Release build (temp folder; the dev build in Steam is not touched)'
		$tmp = Join-Path ([IO.Path]::GetTempPath()) "snf-release-$Version"
		Remove-Item -Recurse -Force $tmp -ErrorAction SilentlyContinue
		New-Item -ItemType Directory -Force $tmp | Out-Null
		& node scripts/pack-webview2.mjs; if ($LASTEXITCODE) { throw 'pack-webview2 failed (a WebView2 file does not match its pin?)' }
		& .\node_modules\.bin\starlight.exe pack --release --of $tmp; if ($LASTEXITCODE) { throw 'starlight pack failed' }
		$star = Join-Path $tmp "$id.star"
		if (-not (Test-Path $star)) { throw "No $star after the build" }
	} finally { Pop-Location }

	Write-Step 'Release files + installer'
	$first = ($Notes -split "`r?`n")[0]
	& (Join-Path $PSScriptRoot 'make-release.ps1') -Star $star -Notes $first | Out-Null
	& (Join-Path $PSScriptRoot 'build.ps1') -Bundle $star
	$rel = Join-Path $PSScriptRoot 'release'
	$assets = @((Join-Path $rel "$id-$Version.star"), (Join-Path $rel 'manifest.json'), (Join-Path $PSScriptRoot 'Output\SteamNativefierSetup.exe'))
	foreach ($a in $assets) { if (-not (Test-Path $a)) { throw "Missing asset $a" } }
	Get-Content (Join-Path $rel 'manifest.json')

	# the build rewrites package.json with other line endings only
	& git -C $repo diff --ignore-all-space --quiet -- plugins/game-page-enhancer/package.json
	if ($LASTEXITCODE -eq 0) { Invoke-Git checkout -- plugins/game-page-enhancer/package.json }

	if ($DryRun) { Write-Step 'Dry run: everything built, nothing committed or uploaded'; return }

	Write-Step 'Commit + push'
	Invoke-Git add -- plugins/game-page-enhancer/millennium.toml plugins/game-page-enhancer/backend/appversion.lua plugins/game-page-enhancer/frontend/appversion.ts
	Invoke-Git -c user.name=DatBoi302 -c user.email=174244240+DatBoi302@users.noreply.github.com commit -q -m "Release v$Version" -m $Notes
	$bumped = $false
	Invoke-Git push -q origin master
	$sha = Invoke-Git rev-parse HEAD

	Write-Step 'GitHub release'
	Invoke-Gh release create "v$Version" --repo $owner --target $sha --latest --title "v$Version" --notes $Notes @assets
	if ($LASTEXITCODE) { throw 'gh release create failed (the commit is pushed; rerun the gh step by hand)' }

	Write-Step 'Waiting for releases/latest to serve the new manifest'
	for ($i = 0; $i -lt 36; $i++) {
		try { $m = Invoke-RestMethod "https://github.com/$owner/releases/latest/download/manifest.json?nc=$([guid]::NewGuid())" } catch { $m = $null }
		if ($m.version -eq $Version) { Write-Host "  live: installed copies will be offered $Version" -ForegroundColor Green; break }
		Start-Sleep -Seconds 5
	}
	if ($m.version -ne $Version) { Write-Warning "releases/latest still says $($m.version); GitHub's cache usually catches up within minutes." }
	"https://github.com/$owner/releases/tag/v$Version"
}
finally {
	if ($bumped) {
		# dry run or a failure before the commit: put the version back
		Invoke-Git checkout -- plugins/game-page-enhancer/millennium.toml plugins/game-page-enhancer/backend/appversion.lua plugins/game-page-enhancer/frontend/appversion.ts
		Write-Host "  version bump undone ($cur)"
	}
}
