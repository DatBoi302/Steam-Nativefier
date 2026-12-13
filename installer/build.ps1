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

# Module sizes for the installer's "What gets installed" page, read from the live releases so they can never go stale
# (the .iss keeps fallbacks for an offline build). On disk = the manifest's `unpacked`, else summed from the zip's own
# file list (central directory, fetched with two small range requests).
function Get-MB([double]$b) { if ($b -lt 1MB) { '<1 MB' } else { '{0} MB' -f [math]::Round($b / 1MB) } }
function Get-ZipUnpacked([string]$url) {
	$tail = 65536
	$h = Invoke-WebRequest -Uri $url -Method Head -UseBasicParsing -MaximumRedirection 10
	$len = [long]($h.Headers['Content-Length'] | Select-Object -First 1)
	$r = Invoke-WebRequest -Uri $url -UseBasicParsing -MaximumRedirection 10 -Headers @{ Range = "bytes=$([math]::Max(0, $len - $tail))-$($len - 1)" }
	$t = $r.Content; if ($t -is [string]) { throw 'range read returned text' }
	for ($i = $t.Length - 22; $i -ge 0; $i--) { if ($t[$i] -eq 0x50 -and $t[$i + 1] -eq 0x4b -and $t[$i + 2] -eq 5 -and $t[$i + 3] -eq 6) { break } }
	if ($i -lt 0) { throw 'no end-of-zip record' }
	$cdSize = [BitConverter]::ToUInt32($t, $i + 12); $cdOff = [BitConverter]::ToUInt32($t, $i + 16)
	$cd = (Invoke-WebRequest -Uri $url -UseBasicParsing -MaximumRedirection 10 -Headers @{ Range = "bytes=$cdOff-$($cdOff + $cdSize - 1)" }).Content
	$sum = [long]0; $p = 0
	while ($p + 46 -le $cd.Length -and [BitConverter]::ToUInt32($cd, $p) -eq 0x02014b50) {
		$sum += [BitConverter]::ToUInt32($cd, $p + 24)
		$p += 46 + [BitConverter]::ToUInt16($cd, $p + 28) + [BitConverter]::ToUInt16($cd, $p + 30) + [BitConverter]::ToUInt16($cd, $p + 32)
	}
	$sum
}
try {
	$vhs = 'https://github.com/DatBoi302/Steam-VHS/releases'
	$m = Invoke-RestMethod "$vhs/latest/download/manifest.json"
	$unpacked = if ($m.unpacked) { [long]$m.unpacked } else { Get-ZipUnpacked "$vhs/download/v$($m.version)/$($m.file)" }
	$isccArgs += "/DStylizerDl=$(Get-MB $m.size)", "/DStylizerDisk=$(Get-MB $unpacked)"
	$g = Invoke-RestMethod -Headers @{ 'User-Agent' = 'SteamNativefier-build' } 'https://api.github.com/repos/Detanup01/gbe_fork/releases/latest'
	$a = $g.assets | Where-Object name -match '^emu-win-release.*\.7z$' | Sort-Object name | Select-Object -First 1
	if ($a) { $isccArgs += "/DEmuDl=$(Get-MB $a.size)" }
	"Module sizes: Stylizer $(Get-MB $m.size) download / $(Get-MB $unpacked) on disk, emulator $(if ($a) { Get-MB $a.size } else { '(fallback)' })"
} catch {
	Write-Warning "Module sizes not read from the releases ($($_.Exception.Message)); the installer keeps its built-in fallbacks."
}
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
