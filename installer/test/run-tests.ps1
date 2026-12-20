<#
.SYNOPSIS  Scratch tests for the installer against a FAKE Steam folder. Never touches the real Steam or Millennium.
.PARAMETER Setup  The built installer (default installer\Output\SteamNativefierSetup.exe).
.PARAMETER Star   Any real-sized .star to install (a copy of a built plugin; it is only copied, never run).
#>
param(
	[string]$Setup = (Join-Path (Split-Path $PSScriptRoot -Parent) 'Output\SteamNativefierSetup.exe'),
	[Parameter(Mandatory)][string]$Star
)
$ErrorActionPreference = 'Stop'
$id = 'dev.hudock.gamepageenhancer'
$root = Join-Path $env:TEMP ("sn-installer-test-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force $root | Out-Null
# a /STAR= path with spaces ("Program Files (x86)") is split by the command line: test with a copy in the scratch folder
Copy-Item -LiteralPath $Star (Join-Path $root 'test.star'); $Star = Join-Path $root 'test.star' # $root keeps TEMP's short (space-free) form
$fail = 0; $pass = 0
function Check($name, $cond) { if ($cond) { $script:pass++; "  ok    $name" } else { $script:fail++; "  FAIL  $name" } }
function Hash($p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash }

$cfgPretty = "{`r`n  `"general`": {`r`n    `"checkForUpdates`": true,`r`n    `"name`": `"caf$([char]0x00E9) test`"`r`n  },`r`n  `"plugins`": {`r`n    `"enabledPlugins`": [`r`n      `"extendium`",`r`n      `"steam-librarian`"`r`n    ]`r`n  },`r`n  `"themes`": { `"activeTheme`": `"default`" }`r`n}`r`n"

function New-FakeSteam($name, $cfg = $cfgPretty, [bool]$millennium = $true) {
	$s = Join-Path $root $name
	New-Item -ItemType Directory -Force "$s\millennium\config", "$s\millennium\lib", "$s\millennium\plugins" | Out-Null
	Set-Content "$s\steam.exe" 'fake' ; Set-Content "$s\wsock32.dll" 'fake'
	if ($millennium) { Set-Content "$s\millennium\lib\millennium.dll" 'fake' }
	if ($cfg -ne $null) { [IO.File]::WriteAllBytes("$s\millennium\config\config.json", (New-Object Text.UTF8Encoding($false)).GetBytes($cfg)) }
	$s
}
function Run-Setup($steam, [string[]]$extra = @(), [string]$exe = $Setup) {
	$log = Join-Path $root ("log-" + [guid]::NewGuid().ToString('N').Substring(0, 6) + ".txt")
	$a = @('/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', "/LOG=$log", "/STEAMDIR=$steam") + $extra
	$p = Start-Process -FilePath $exe -ArgumentList $a -Wait -PassThru
	[pscustomobject]@{ Code = $p.ExitCode; Log = $log }
}

# two copies: the release download put in the plugins folder by hand, next to the plugin file
$s = New-FakeSteam 'twocopies'
Set-Content "$s\millennium\plugins\$id-0.3.9.star" 'old copy'; Set-Content "$s\millennium\plugins\$id (1).star" 'browser copy'
Set-Content "$s\millennium\plugins\other.star" 'someone else'
$null = Run-Setup $s @("/STAR=$Star", '/OFFLINE')
Check 'two copies: one plugin file is left' (@(Get-ChildItem "$s\millennium\plugins" -Filter "$id*.star" -File).Count -eq 1 -and (Hash "$s\millennium\plugins\$id.star") -eq (Hash $Star))
Check 'two copies: the others are kept in old_copies' (@(Get-ChildItem "$s\millennium\plugins\$id\old_copies" -File -ErrorAction SilentlyContinue).Count -eq 2)
Check 'two copies: other plugins are left alone' (Test-Path "$s\millennium\plugins\other.star")

function Cfg($s) { [Text.Encoding]::UTF8.GetString([IO.File]::ReadAllBytes("$s\millennium\config\config.json")) }
function Count($text, $needle) { ([regex]::Matches($text, [regex]::Escape($needle))).Count }

try {
	"== 1. fresh install"
	$s1 = New-FakeSteam 'steam1'
	$r = Run-Setup $s1 @("/STAR=$Star")
	Check 'exit code 0' ($r.Code -eq 0)
	Check 'star placed, identical to source' ((Test-Path "$s1\millennium\plugins\$id.star") -and (Hash "$s1\millennium\plugins\$id.star") -eq (Hash $Star))
	$c = Cfg $s1
	Check 'plugin enabled once' ((Count $c "`"$id`"") -eq 1)
	Check 'other plugins kept' ($c.Contains('"extendium"') -and $c.Contains('"steam-librarian"'))
	Check 'rest of config byte-identical' ($c.Replace(",`r`n      `"$id`"", '') -eq $cfgPretty)
	Check 'valid JSON' ($null -ne ($c | ConvertFrom-Json))
	Check 'config backup made' ((Get-ChildItem "$s1\millennium\config" -Filter 'config.json.nativefier-bak-*').Count -eq 1)
	$req = Get-Content "$s1\millennium\plugins\$id\install_request.json" -Raw | ConvertFrom-Json
	Check 'request lists 3 modules' (($req.modules -join ',') -eq 'stylizer,gbe,steamless' -and $req.at -gt 1700000000)
	Check 'no leftovers in plugins folder' (@(Get-ChildItem "$s1\millennium\plugins" -File | ? Name -ne "$id.star").Count -eq 0)

	"== 2. reinstall over existing install: data folder untouched"
	$data = "$s1\millennium\plugins\$id"
	New-Item -ItemType Directory -Force "$data\achievement_data", "$data\studio_saved", "$data\vhs_orig" | Out-Null
	Set-Content "$data\achievement_data\g.json" '{"a":1}'; Set-Content "$data\studio_saved\x.png" 'png'; Set-Content "$data\settings.json" '{"k":2}'
	Set-Content "$data\vhs_orig\o.png" 'orig'
	$before = Get-ChildItem $data -Recurse -File | ? Name -ne 'install_request.json' | Sort-Object FullName | % { "$($_.FullName) $(Hash $_.FullName)" }
	Set-Content "$s1\millennium\plugins\$id.star" 'OLD PLUGIN'
	$cfgBefore = Cfg $s1
	$r = Run-Setup $s1 @("/STAR=$Star", '/MODULES=gbe')
	Check 'exit code 0' ($r.Code -eq 0)
	Check 'star replaced' ((Hash "$s1\millennium\plugins\$id.star") -eq (Hash $Star))
	$after = Get-ChildItem $data -Recurse -File | ? Name -ne 'install_request.json' | Sort-Object FullName | % { "$($_.FullName) $(Hash $_.FullName)" }
	Check 'every data file identical' (($before -join '|') -eq ($after -join '|'))
	Check 'config unchanged (already enabled)' ((Cfg $s1) -eq $cfgBefore)
	Check 'request rewritten with the new choice' (((Get-Content "$data\install_request.json" -Raw | ConvertFrom-Json).modules -join ',') -eq 'gbe')
	Check 'no second config backup' ((Get-ChildItem "$s1\millennium\config" -Filter 'config.json.nativefier-bak-*').Count -eq 1)

	"== 3. config variants"
	$variants = [ordered]@{
		'empty array'        = "{`"plugins`":{`"enabledPlugins`":[]},`"x`":1}"
		'one-line array'     = "{`"plugins`":{`"enabledPlugins`":[`"a`",`"b`"]},`"x`":1}"
		'no enabledPlugins'  = "{`"plugins`":{`"other`":1},`"x`":1}"
		'empty plugins obj'  = "{`"plugins`":{},`"x`":1}"
		'no plugins section' = "{`"x`":1}"
	}
	$i = 0
	foreach ($k in $variants.Keys) {
		$i++; $s = New-FakeSteam "steamv$i" $variants[$k]
		$r = Run-Setup $s @("/STAR=$Star", '/NOMODULES')
		$c = Cfg $s; $j = $null; try { $j = $c | ConvertFrom-Json } catch {}
		Check "$k -> valid JSON, enabled, siblings kept" ($r.Code -eq 0 -and $null -ne $j -and ($j.plugins.enabledPlugins -contains $id) -and $j.x -eq 1)
		Check "$k -> no request when none ticked" (-not (Test-Path "$s\millennium\plugins\$id\install_request.json"))
	}
	$j = (Cfg "$root\steamv2") | ConvertFrom-Json
	Check 'one-line array keeps a and b' (($j.plugins.enabledPlugins -join ',') -eq "a,b,$id")
	$s = New-FakeSteam 'steam-nocfg' $null
	$r = Run-Setup $s @("/STAR=$Star")
	Check 'missing config: star still installed, config not invented' ($r.Code -eq 0 -and (Test-Path "$s\millennium\plugins\$id.star") -and -not (Test-Path "$s\millennium\config\config.json"))
	Check 'missing config: warning logged' ((Get-Content $r.Log -Raw) -match 'WARNING')

	"== 4. Millennium missing"
	$s = New-FakeSteam 'steam-nomill' $cfgPretty $false
	$r = Run-Setup $s @("/STAR=$Star")
	Check 'silent setup refuses (non-zero exit)' ($r.Code -ne 0)
	Check 'nothing installed' (-not (Test-Path "$s\millennium\plugins\$id.star") -and (Cfg $s) -eq $cfgPretty)

	"== 5. star next to the installer, offline"
	$dir = Join-Path $root 'adjacent'; New-Item -ItemType Directory $dir | Out-Null
	Copy-Item $Setup "$dir\Setup.exe"; Copy-Item $Star "$dir\$id-9.9.9.star"
	$s = New-FakeSteam 'steam-adj'
	$r = Run-Setup $s @('/OFFLINE') "$dir\Setup.exe"
	Check 'adjacent star used' ($r.Code -eq 0 -and (Hash "$s\millennium\plugins\$id.star") -eq (Hash $Star))
	$s = New-FakeSteam 'steam-off'
	$r = Run-Setup $s @('/OFFLINE')
	Check 'offline with no star anywhere fails cleanly' ($r.Code -ne 0 -and -not (Test-Path "$s\millennium\plugins\$id.star"))

	"== 6. download from a local server (manifest + sha + size)"
	$web = Join-Path $root 'web'; New-Item -ItemType Directory "$web\latest", "$web\v1.2.3" | Out-Null
	$fname = "$id-1.2.3.star"; Copy-Item $Star "$web\v1.2.3\$fname"
	$sha = (Hash $Star).ToLower(); $size = (Get-Item $Star).Length
	$mk = { param($sha, $size, $file) "{`"version`":`"1.2.3`",`"file`":`"$file`",`"size`":$size,`"sha256`":`"$sha`",`"notes`":`"x`"}" }
	& $mk $sha $size $fname | Set-Content "$web\latest\manifest.json" -NoNewline
	$port = Get-Random -Minimum 20000 -Maximum 40000
	$srv = Start-Process python -ArgumentList '-I', '-m', 'http.server', $port, '--bind', '127.0.0.1', '--directory', $web -PassThru -WindowStyle Hidden
	Start-Sleep 5
	$net = @("/MANIFESTURL=http://127.0.0.1:$port/latest/manifest.json", "/RELEASEBASE=http://127.0.0.1:$port/")
	$s = New-FakeSteam 'steam-dl'
	$r = Run-Setup $s $net
	Check 'good manifest: downloaded + installed' ($r.Code -eq 0 -and (Test-Path "$s\millennium\plugins\$id.star") -and (Hash "$s\millennium\plugins\$id.star") -eq (Hash $Star))
	Check 'log says downloaded and verified' ((Get-Content $r.Log -Raw) -match 'Downloaded and verified')
	& $mk ('0' * 64) $size $fname | Set-Content "$web\latest\manifest.json" -NoNewline
	$s = New-FakeSteam 'steam-badsha'
	$r = Run-Setup $s $net
	Check 'wrong sha256 rejected, nothing installed' ($r.Code -ne 0 -and -not (Test-Path "$s\millennium\plugins\$id.star"))
	& $mk $sha ($size + 1) $fname | Set-Content "$web\latest\manifest.json" -NoNewline
	$s = New-FakeSteam 'steam-badsize'
	$r = Run-Setup $s $net
	Check 'wrong size rejected, nothing installed' ($r.Code -ne 0 -and -not (Test-Path "$s\millennium\plugins\$id.star"))
	& $mk $sha $size '..\evil.star' | Set-Content "$web\latest\manifest.json" -NoNewline
	$s = New-FakeSteam 'steam-badname'
	$r = Run-Setup $s $net
	Check 'odd file name rejected' ($r.Code -ne 0 -and -not (Test-Path "$s\millennium\plugins\$id.star"))
	Remove-Item "$web\latest\manifest.json"
	$s = New-FakeSteam 'steam-404'
	$r = Run-Setup $s $net
	Check 'no manifest (no release yet) fails cleanly' ($r.Code -ne 0 -and -not (Test-Path "$s\millennium\plugins\$id.star"))
	Stop-Process -Id $srv.Id -Force -ErrorAction SilentlyContinue

	"== 7. uninstall (last install in this test = steam-adj registered it; reinstall steam1 to be explicit)"
	$r = Run-Setup $s1 @("/STAR=$Star")
	$unins = Join-Path $env:LOCALAPPDATA 'Programs\Steam Nativefier\unins000.exe'
	Check 'uninstaller exists' (Test-Path $unins)
	Check 'uninstall registry entry exists' ($null -ne (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | ? DisplayName -like 'Steam Nativefier*'))
	$before = Get-ChildItem $data -Recurse -File | ? Name -ne 'install_request.json' | Sort-Object FullName | % { "$($_.FullName) $(Hash $_.FullName)" }
	$p = Start-Process $unins -ArgumentList '/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART' -Wait -PassThru
	Check 'uninstall exit 0' ($p.ExitCode -eq 0)
	Start-Sleep 1
	Check 'star removed' (-not (Test-Path "$s1\millennium\plugins\$id.star"))
	$after = Get-ChildItem $data -Recurse -File | ? Name -ne 'install_request.json' | Sort-Object FullName | % { "$($_.FullName) $(Hash $_.FullName)" }
	Check 'data folder untouched by uninstall' (($before -join '|') -eq ($after -join '|') -and $before.Count -ge 4)
	Check 'our registry keys gone' (-not (Test-Path 'HKCU:\Software\SteamNativefierInstaller') -and $null -eq (Get-ItemProperty 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\*' -ErrorAction SilentlyContinue | ? DisplayName -like 'Steam Nativefier*'))
}
finally {
	Get-Process python -ErrorAction SilentlyContinue | ? { $_.MainWindowHandle -eq 0 -and $_.CommandLine -match 'http.server' } | Out-Null
	if (Test-Path $root) { Remove-Item $root -Recurse -Force -ErrorAction SilentlyContinue }
}
""
"passed $pass, failed $fail"
exit $(if ($fail) { 1 } else { 0 })
