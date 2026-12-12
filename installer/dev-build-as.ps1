<#
.SYNOPSIS  Deploys the dev build into Steam under an OLDER version number, so the running copy is offered the current release (update tests).
.DESCRIPTION  Sets millennium.toml to -Version, runs `bun run build` (debug build, live-deployed), then restores millennium.toml,
              backend/appversion.lua, frontend/appversion.ts and package.json from git. The source tree ends exactly as it started.
.EXAMPLE      pwsh installer\dev-build-as.ps1 -Version 0.2.2
#>
param([Parameter(Mandatory)][ValidatePattern('^\d+\.\d+\.\d+$')][string]$Version)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$plugin = Join-Path $repo 'plugins\game-page-enhancer'
$toml = Join-Path $plugin 'millennium.toml'
$files = 'plugins/game-page-enhancer/millennium.toml', 'plugins/game-page-enhancer/backend/appversion.lua', 'plugins/game-page-enhancer/frontend/appversion.ts'
if (& git -C $repo status --porcelain -- $files) { throw 'millennium.toml / appversion.lua have uncommitted changes: commit them first.' }
$raw = [IO.File]::ReadAllText($toml)
try {
	[IO.File]::WriteAllText($toml, [regex]::Replace($raw, '(?m)^(version\s*=\s*")\d+\.\d+\.\d+(")', "`${1}$Version`${2}"), (New-Object Text.UTF8Encoding($false)))
	Push-Location $plugin
	try { & bun run build; if ($LASTEXITCODE) { throw 'build failed' } } finally { Pop-Location }
} finally {
	& git -C $repo checkout -- @files
	& git -C $repo diff --ignore-all-space --quiet -- plugins/game-page-enhancer/package.json
	if ($LASTEXITCODE -eq 0) { & git -C $repo checkout -- plugins/game-page-enhancer/package.json }
}
"Steam now runs the dev build as $Version. Restart Steam (or wait for the check) to be offered the current release."
