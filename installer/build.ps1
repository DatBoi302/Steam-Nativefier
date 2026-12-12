<#
.SYNOPSIS  Compiles the installer to installer\Output\SteamNativefierSetup.exe.
.PARAMETER Bundle  Optional path to a built .star to embed (works with no internet and before any release exists).
                   Without it the installer downloads the newest release.
.PARAMETER Output  Folder for the .exe (default installer\Output, which is gitignored).
.NOTES     Needs Inno Setup 6:  winget install JRSoftware.InnoSetup
#>
param(
	[string]$Bundle = '',
	[string]$Output = ''
)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot
$repo = Split-Path $here -Parent

$iscc = @(
	(Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source,
	"$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe",
	"${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
	"$env:ProgramFiles\Inno Setup 6\ISCC.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $iscc) { throw 'Inno Setup 6 not found. Install it with: winget install JRSoftware.InnoSetup' }

$toml = Join-Path $repo 'plugins\game-page-enhancer\millennium.toml'
$m = Select-String -Path $toml -Pattern '^\s*version\s*=\s*"([^"]+)"' | Select-Object -First 1
if (-not $m) { throw "No version in $toml" }
$version = $m.Matches[0].Groups[1].Value

$isccArgs = @('/Q', "/DAppVersion=$version")
if ($Bundle) {
	if (-not (Test-Path $Bundle)) { throw "Bundle file not found: $Bundle" }
	$isccArgs += "/DPayload=$((Resolve-Path $Bundle).Path)"
}
if ($Output) {
	New-Item -ItemType Directory -Force -Path $Output | Out-Null
	$isccArgs += "/O$((Resolve-Path $Output).Path)"
}
$isccArgs += (Join-Path $here 'SteamNativefier.iss')

& $iscc @isccArgs
if ($LASTEXITCODE -ne 0) { throw "ISCC failed ($LASTEXITCODE)" }
$out = Join-Path ($(if ($Output) { (Resolve-Path $Output).Path } else { Join-Path $here 'Output' })) 'SteamNativefierSetup.exe'
"Built $out ($([math]::Round((Get-Item $out).Length / 1MB, 2)) MB), plugin version $version" + $(if ($Bundle) { ', plugin file bundled' } else { ', downloads the plugin at install time' })
