# Steam Nativefier installer

A Windows installer (Inno Setup 6) for the plugin. The plugin **is a single `.star` file**
(`<Steam>\millennium\plugins\dev.hudock.gamepageenhancer.star`); the folder next to it
(`...\plugins\dev.hudock.gamepageenhancer\`) is the user's data. The installer only ever places or replaces the `.star`, and only
ever *creates* `install_request.json` in the data folder. It never deletes or overwrites anything there, and the uninstaller removes the
`.star` only.

## What it does

1. Finds Steam from the registry (`HKCU\Software\Valve\Steam\SteamPath`, then `HKLM\...\WOW6432Node\Valve\Steam\InstallPath`).
2. Checks Millennium (`millennium\lib\millennium.dll` + `wsock32.dll`). If missing it explains what Millennium is and offers
   buttons: open steambrew.app, or download and run Millennium's **official** installer (only on click).
3. Asks before closing Steam, gets the plugin (below), places the `.star`.
4. Enables the plugin in `<Steam>\millennium\config\config.json` (`plugins.enabledPlugins`): timestamped backup
   (`config.json.nativefier-bak-<time>`), text-level merge so every other byte of the file stays. Skipped when already enabled.
5. Optional modules page (VHS Stylizer, emulator, Steamless; all ticked, "Recommended"). It writes
   `install_request.json` into the data folder; on the plugin's next start `backend/firstrun.lua` (exports at the end of `rpc_functions.lua`) + `frontend/firstRun.ts` install
   them with the plugin's own code, show Steam toasts, and delete the file (failed modules are retried on the next 2 starts).
6. Optionally starts Steam again (ticked).

Plugin source order: `/STAR=` switch, a `dev.hudock.gamepageenhancer*.star` next to the installer, the latest GitHub release
(`manifest.json`: version, file name, size, SHA-256 all validated; size and SHA-256 checked before use), and last the copy embedded
with `build.ps1 -Bundle`.

## Build

```powershell
winget install JRSoftware.InnoSetup        # once
.\installer\build.ps1                      # online installer -> installer\Output\SteamNativefierSetup.exe
.\installer\build.ps1 -Bundle path\to\dev.hudock.gamepageenhancer.star   # same, with the plugin embedded (offline / pre-release)
```

Needs Inno Setup 6.7 or newer (dark look, background picture). The pictures in `art/` are drawn from the logo by `python installer/art/make_art.py`.
`python installer/test/look.py OUT.png [--no-millennium | --install]` photographs every page on a hidden desktop, against a made-up Steam folder.

The version shown in the installer is read from `plugins/game-page-enhancer/millennium.toml`.

## Release

Commit the feature work, then one command does the rest:

```powershell
pwsh installer\publish.ps1 -Version 0.2.3 -Notes "What changed (first line is shown in the plugin)"
```

It bumps `version` in `millennium.toml`, type-checks, makes the release build in a temp folder (the dev build in Steam is left
alone), writes `installer\release\` (`make-release.ps1`) and the installer (`build.ps1 -Bundle`), commits + pushes the bump,
creates the GitHub release `v<version>` as *latest* with the three files, and waits until `.../releases/latest/download/manifest.json`
serves the new version (installed copies read that). `-DryRun` builds and checks everything and then undoes the bump.

Testing an update on your own Steam: `pwsh installer\dev-build-as.ps1 -Version <older>` deploys the dev build under an older
version number, so the running copy is offered the current release.

## Test (never touches the real Steam)

```powershell
.\installer\build.ps1
.\installer\test\run-tests.ps1 -Star <any copy of a built .star>
```

Builds fake Steam folders in `%TEMP%`, runs the installer silently against them (fresh install, reinstall over data, config
variants, Millennium missing, adjacent/offline star, download with bad checksum/size/name/no manifest via a local web server,
uninstall) and deletes everything afterwards.

Hidden switches (also usable by support): `/STEAMDIR="<folder>"` (also skips closing/starting the real Steam), `/STAR="<file>"`,
`/OFFLINE`, `/NOMODULES`, `/MODULES=stylizer,gbe,steamless`, `/CLOSESTEAM` (silent installs), `/MANIFESTURL=`, `/RELEASEBASE=`,
plus Inno's own `/VERYSILENT /SUPPRESSMSGBOXES /LOG=`.

## Notes

- Millennium's official Windows installer: <https://github.com/SteamClientHomebrew/Installer/releases/latest/download/MillenniumInstaller-Windows.exe>,
  linked from <https://docs.steambrew.app/users/getting-started/installation>.
- Uninstall leaves the plugin's entry in Millennium's `enabledPlugins` (harmless) and the whole data folder.
- No code signing: Windows SmartScreen may show "unknown publisher" the first time.
