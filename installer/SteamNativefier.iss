; Steam Nativefier installer (Inno Setup 6). Build with installer\build.ps1.
;
; What it does (see README.md): finds Steam, checks Millennium, closes Steam (asks first), downloads the plugin's .star
; (manifest.json + size + SHA-256 checked) or uses a bundled / adjacent one, puts ONLY that file in <Steam>\millennium\plugins,
; enables the plugin in Millennium's config.json (backup first, merge only), writes the modules request file the plugin
; installs on its next start, and optionally restarts Steam.
;
; The data folder <Steam>\millennium\plugins\dev.hudock.gamepageenhancer\ belongs to the user: the installer never deletes
; or overwrites anything in it (it only creates install_request.json there). The uninstaller removes the .star only.
;
; Hidden switches (tests / support):
;   /STEAMDIR="<folder>"   use this folder as Steam; also skips closing / restarting the real Steam
;   /STAR="<file>"         install this .star, never download
;   /OFFLINE               never touch the network (uses /STAR, a .star next to the installer, or the bundled one)
;   /MODULES=a,b,c         modules to request: stylizer,gbe,steamless (default all); /MODULES= (empty) = none
;   /CLOSESTEAM            silent installs: close a running Steam without asking (otherwise a silent install stops)
;   /MANIFESTURL="<url>" /RELEASEBASE="<url ending in />"   test against another server

#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define PluginId "dev.hudock.gamepageenhancer"
; module sizes for the Modules page: build.ps1 reads them from the live releases (/DStylizerDl= ...); these are only the fallback
#ifndef StylizerDl
  #define StylizerDl "391 MB"
#endif
#ifndef StylizerDisk
  #define StylizerDisk "569 MB"
#endif
#ifndef EmuDl
  #define EmuDl "13 MB"
#endif
#define Repo "DatBoi302/Steam-Nativefier"

[Setup]
AppId={{6C0E4F0B-3B7D-4C55-9F0A-5E1D2A7B91C4}
AppName=Steam Nativefier
AppVersion={#AppVersion}
AppPublisher=DatBoi302
AppPublisherURL=https://github.com/{#Repo}
AppSupportURL=https://github.com/{#Repo}/issues
; Only the uninstaller lives here; the plugin goes into Steam's folder (chosen in code).
DefaultDirName={localappdata}\Programs\Steam Nativefier
; without this line Inno Setup never shows the first page
DisableWelcomePage=no
DisableDirPage=yes
DisableProgramGroupPage=yes
DisableReadyPage=no
DisableReadyMemo=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir=Output
OutputBaseFilename=SteamNativefierSetup
Compression=lzma2
SolidCompression=yes
; the look: dark like Steam, pictures drawn from the logo by art\make_art.py (needs Inno Setup 6.7 or newer)
WizardStyle=modern dark includetitlebar hidebevels
WizardSizePercent=112,108
WizardBackColor=#14171c
WizardBackImageFile=art\back.png
WizardImageFile=art\side.png
WizardSmallImageFile=art\small.png
SetupIconFile=steam-nativefier.ico
UninstallDisplayIcon={uninstallexe}
UninstallDisplayName=Steam Nativefier (Millennium plugin)
CloseApplications=no
RestartApplications=no
ShowLanguageDialog=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Messages]
WelcomeLabel1=Steam Nativefier
WelcomeLabel2=Gives games from Epic, GOG, itch.io and anywhere else a real Steam page: artwork, achievements, news and play time.%n%nSetup closes Steam for a moment, adds one plugin file, turns it on and can start Steam again. Your games and Steam settings are not touched.
FinishedHeadingLabel=You're all set
FinishedLabelNoIcons=Steam Nativefier is installed.%n%nExtras download inside Steam a few seconds after it starts.
FinishedLabel=Steam Nativefier is installed.%n%nExtras download inside Steam a few seconds after it starts.
ClickFinish=

[Files]
#ifdef Payload
Source: "{#Payload}"; DestName: "bundled.star"; Flags: dontcopy
#endif

[Registry]
; Where Steam was, so the uninstaller knows which folder to take the plugin file out of.
Root: HKCU; Subkey: "Software\SteamNativefierInstaller"; ValueType: string; ValueName: "SteamDir"; ValueData: "{code:GetSteamDir}"; Flags: uninsdeletekey

[Run]
Filename: "{code:GetSteamExe}"; Description: "Start Steam when setup finishes"; Flags: postinstall nowait skipifsilent; Check: ShowStartSteam
Filename: "{code:GetSteamExe}"; Flags: nowait runhidden; Check: StartSteamSilently

[Code]
const
  PLUGIN_ID = '{#PluginId}';
  MANIFEST_URL = 'https://github.com/{#Repo}/releases/latest/download/manifest.json';
  RELEASE_BASE = 'https://github.com/{#Repo}/releases/download/';
  MILLENNIUM_SITE = 'https://steambrew.app/';
  // Millennium's own signed, open-source Windows installer, linked from
  // https://docs.steambrew.app/users/getting-started/installation (source: github.com/SteamClientHomebrew/Installer)
  MILLENNIUM_INSTALLER_URL = 'https://github.com/SteamClientHomebrew/Installer/releases/latest/download/MillenniumInstaller-Windows.exe';
  MIN_STAR_BYTES = 100000;

var
  SteamDir: String;
  TestMode: Boolean;            // /STEAMDIR given
  StarPath: String;             // the verified .star to install (set in PrepareToInstall)
  StarIsTemp: Boolean;
  HadMillennium: Boolean;
  SteamWasRunning: Boolean;
  MillenniumPage: TWizardPage;
  MillenniumStatus: TNewStaticText;
  MillenniumLink: TNewStaticText;
  ModulesPage: TWizardPage;
  ModuleBoxes: array[0..2] of TNewCheckBox;
  DownloadPage: TDownloadWizardPage;

procedure GetSystemTimeAsFileTime(var ft: Int64);
  external 'GetSystemTimeAsFileTime@kernel32.dll stdcall';

// ---------------------------------------------------------------------------------------------------------------- helpers

function Slash(const S: String): String;
begin
  Result := S;
  StringChangeEx(Result, '/', '\', True);
  while (Length(Result) > 3) and (Result[Length(Result)] = '\') do
    Delete(Result, Length(Result), 1);
end;

function PluginsDir: String;
begin
  Result := SteamDir + '\millennium\plugins';
end;

function StarTarget: String;
begin
  Result := PluginsDir + '\' + PLUGIN_ID + '.star';
end;

function DataDir: String;
begin
  Result := PluginsDir + '\' + PLUGIN_ID;
end;

function GetSteamDir(Param: String): String;
begin
  Result := SteamDir;
  if Result = '' then
    if not RegQueryStringValue(HKCU, 'Software\SteamNativefierInstaller', 'SteamDir', Result) then Result := '';
end;

function GetSteamExe(Param: String): String;
begin
  Result := SteamDir + '\steam.exe';
end;

// /NAME on the command line (a switch with no value)
function HasSwitch(const Name: String): Boolean;
var
  i: Integer;
begin
  Result := False;
  for i := 1 to ParamCount do
    if CompareText(ParamStr(i), '/' + Name) = 0 then Result := True;
end;

function UnixNow: Int64;
var
  ft: Int64;
begin
  GetSystemTimeAsFileTime(ft);
  Result := (ft div 10000000) - 11644473600;
end;

function SteamRunning: Boolean;
var
  rc: Integer;
begin
  // tasklist exits 0 either way; find exits 0 only when steam.exe is in the list
  Result := Exec(ExpandConstant('{cmd}'), '/c tasklist /FI "IMAGENAME eq steam.exe" /NH | find /I "steam.exe" >nul', '', SW_HIDE, ewWaitUntilTerminated, rc) and (rc = 0);
end;

function MillenniumPresent: Boolean;
begin
  Result := (SteamDir <> '') and FileExists(SteamDir + '\millennium\lib\millennium.dll') and FileExists(SteamDir + '\wsock32.dll');
end;

function FindSteam: String;
var
  v: String;
begin
  Result := '';
  if RegQueryStringValue(HKCU, 'Software\Valve\Steam', 'SteamPath', v) then
    if FileExists(Slash(v) + '\steam.exe') then begin
      Result := Slash(v);
      Exit;
    end;
  if RegQueryStringValue(HKLM32, 'SOFTWARE\Valve\Steam', 'InstallPath', v) then
    if FileExists(Slash(v) + '\steam.exe') then
      Result := Slash(v);
end;

// ---------------------------------------------------------------------------------------------------- tiny JSON field reads
// The manifest is a flat object we publish ourselves; every value is validated after reading.

function JsonField(const J, Key: String): String;
var
  p, q: Integer;
  rest: String;
begin
  Result := '';
  p := Pos('"' + Key + '"', J);
  if p = 0 then Exit;
  rest := Copy(J, p + Length(Key) + 2, Length(J));
  p := Pos(':', rest);
  if p = 0 then Exit;
  rest := Trim(Copy(rest, p + 1, Length(rest)));
  if (rest <> '') and (rest[1] = '"') then begin
    rest := Copy(rest, 2, Length(rest));
    q := Pos('"', rest);
    if q = 0 then Exit;
    Result := Copy(rest, 1, q - 1);
    if Pos('\', Result) > 0 then Result := ''; // no escapes in anything we publish
  end else begin
    q := 1;
    while (q <= Length(rest)) and (rest[q] >= '0') and (rest[q] <= '9') do q := q + 1;
    Result := Copy(rest, 1, q - 1);
  end;
end;

function AllIn(const S, Allowed: String): Boolean;
var
  i: Integer;
begin
  Result := S <> '';
  for i := 1 to Length(S) do
    if Pos(S[i], Allowed) = 0 then begin
      Result := False;
      Exit;
    end;
end;

const
  ALNUM = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

// ---------------------------------------------------------------------------------------------------------- config.json edit
// Millennium keeps the enabled plugins in <Steam>\millennium\config\config.json as {"plugins":{"enabledPlugins":[...]}}.
// A text-level merge (not parse + rewrite) keeps every other byte of the user's file as it was.

function AfterWs(const S: AnsiString; From: Integer): Integer;
begin
  Result := From;
  while (Result <= Length(S)) and ((S[Result] = ' ') or (S[Result] = #9) or (S[Result] = #13) or (S[Result] = #10)) do
    Result := Result + 1;
end;

procedure AnsiInsert(const Text: String; var S: AnsiString; At: Integer);
begin
  S := Copy(S, 1, At - 1) + AnsiString(Text) + Copy(S, At, Length(S));
end;

// Inserts Text right after the '{' at BracePos, with a comma after it when the object already has members.
procedure InsertInObject(var S: AnsiString; BracePos: Integer; const Text: AnsiString);
var
  n: Integer;
begin
  n := AfterWs(S, BracePos + 1);
  if (n <= Length(S)) and (S[n] = '}') then
    AnsiInsert(Text, S, BracePos + 1)
  else
    AnsiInsert(Text + ',', S, BracePos + 1);
end;

// Returns: 0 = already enabled, 1 = changed S, -1 = file does not look like Millennium's config
function MergeEnabled(var S: AnsiString; const Id: AnsiString): Integer;
var
  p, o, c, lastQ, firstQ, ls, i, br: Integer;
  inner: AnsiString;
  ind, nl: AnsiString;
begin
  Result := -1;
  p := Pos('"enabledPlugins"', S);
  if p > 0 then begin
    o := p;
    while (o <= Length(S)) and (S[o] <> '[') do o := o + 1;
    if o > Length(S) then Exit;
    c := o;
    while (c <= Length(S)) and (S[c] <> ']') do c := c + 1;
    if c > Length(S) then Exit;
    inner := Copy(S, o + 1, c - o - 1);
    if Pos('"' + Id + '"', inner) > 0 then begin
      Result := 0;
      Exit;
    end;
    lastQ := 0;
    for i := Length(inner) downto 1 do
      if inner[i] = '"' then begin
        lastQ := i;
        Break;
      end;
    if lastQ = 0 then begin
      AnsiInsert('"' + Id + '"', S, o + 1);          // empty array
    end else begin
      // copy the previous entry's line break + indentation so a pretty-printed file stays pretty-printed
      firstQ := lastQ - 1;
      while (firstQ >= 1) and (inner[firstQ] <> '"') do firstQ := firstQ - 1;
      ls := firstQ - 1;
      while (ls >= 1) and ((inner[ls] = ' ') or (inner[ls] = #9)) do ls := ls - 1;
      ind := Copy(inner, ls + 1, firstQ - ls - 1);
      nl := '';
      if (ls >= 1) and (inner[ls] = #10) then begin
        nl := #10;
        if (ls >= 2) and (inner[ls - 1] = #13) then nl := #13#10;
      end else
        ind := ' ';
      AnsiInsert(',' + nl + ind + '"' + Id + '"', S, o + lastQ + 1);
    end;
    Result := 1;
    Exit;
  end;
  p := Pos('"plugins"', S);
  if p > 0 then begin
    br := p;
    while (br <= Length(S)) and (S[br] <> '{') do br := br + 1;
    if br > Length(S) then Exit;
    InsertInObject(S, br, '"enabledPlugins": ["' + Id + '"]');
    Result := 1;
    Exit;
  end;
  br := Pos('{', S);
  if br = 0 then Exit;
  InsertInObject(S, br, '"plugins": {"enabledPlugins": ["' + Id + '"]}');
  Result := 1;
end;

function SizeOf64(const P: String): Int64;
begin
  if not FileSize64(P, Result) then Result := -1;
end;

function StampNow: String;
begin
  Result := GetDateTimeString('yyyymmdd-hhnnss', #0, #0);
end;

// Returns '' on success (or nothing to do) or a message for the user.
function EnablePlugin: String;
var
  cfg: String;
  S: AnsiString;
  r: Integer;
begin
  Result := '';
  cfg := SteamDir + '\millennium\config\config.json';
  if not FileExists(cfg) then begin
    Log('config.json not found: ' + cfg);
    Result := 'Millennium has not created its settings file yet, so the plugin could not be turned on automatically. ' +
              'Start Steam once, then open Millennium''s settings > Plugins and switch "Steam Nativefier" on.';
    Exit;
  end;
  if not LoadStringFromFile(cfg, S) then begin
    Result := 'Could not read Millennium''s settings file (' + cfg + ').';
    Exit;
  end;
  r := MergeEnabled(S, PLUGIN_ID);
  if r = 0 then begin
    Log('Plugin already enabled in config.json');
    Exit;
  end;
  if r < 0 then begin
    Result := 'Millennium''s settings file has an unexpected layout, so it was left alone. Open Millennium''s settings > Plugins and switch "Steam Nativefier" on.';
    Exit;
  end;
  if not FileCopy(cfg, cfg + '.nativefier-bak-' + StampNow, False) then begin
    Result := 'Could not back up Millennium''s settings file, so it was left alone. Switch "Steam Nativefier" on in Millennium''s settings > Plugins.';
    Exit;
  end;
  if not SaveStringToFile(cfg + '.nativefier-new', S, False) or not DeleteFile(cfg) or not RenameFile(cfg + '.nativefier-new', cfg) then begin
    Result := 'Could not write Millennium''s settings file. Switch "Steam Nativefier" on in Millennium''s settings > Plugins.';
    Exit;
  end;
  Log('Enabled ' + PLUGIN_ID + ' in ' + cfg);
end;

// ------------------------------------------------------------------------------------------------------------ star source

function OnDownloadProgress(const Url, FileName: String; const Progress, ProgressMax: Int64): Boolean;
begin
  if Progress = ProgressMax then
    Log(Format('Downloaded %s', [Url]));
  Result := True;
end;

// A .star next to the installer: the newest-named dev.hudock.gamepageenhancer*.star
function AdjacentStar: String;
var
  rec: TFindRec;
  dir: String;
begin
  Result := '';
  dir := ExtractFilePath(ExpandConstant('{srcexe}'));
  if FindFirst(dir + PLUGIN_ID + '*.star', rec) then
    try
      repeat
        if (rec.Attributes and FILE_ATTRIBUTE_DIRECTORY) = 0 then
          Result := dir + rec.Name;
      until not FindNext(rec);
    finally
      FindClose(rec);
    end;
end;

// Downloads + verifies the release .star. Returns '' on success (StarPath set) or the reason it failed.
function DownloadStar: String;
var
  url, mf, ver, fname, sha: String;
  size: Int64;
  json: AnsiString;
  p: String;
begin
  Result := '';
  url := ExpandConstant('{param:MANIFESTURL|' + MANIFEST_URL + '}');
  DownloadPage.Clear;
  DownloadPage.Add(url, 'manifest.json', '');
  DownloadPage.Show;
  try
    try
      DownloadPage.Download;
    except
      Result := 'The list of releases could not be downloaded (' + GetExceptionMessage + ').';
      Exit;
    end;
    mf := ExpandConstant('{tmp}\manifest.json');
    if not LoadStringFromFile(mf, json) then begin
      Result := 'The release list could not be read.';
      Exit;
    end;
    ver := JsonField(json, 'version');
    fname := JsonField(json, 'file');
    sha := JsonField(json, 'sha256');
    size := StrToInt64Def(JsonField(json, 'size'), 0);
    if not AllIn(ver, ALNUM + '.-+') or (Length(ver) > 40) then begin
      Result := 'The release list has no valid version.';
      Exit;
    end;
    // releases up to 0.4.1 had the version in the file name
    if (fname <> PLUGIN_ID + '.star') and (fname <> PLUGIN_ID + '-' + ver + '.star') then begin
      Result := 'The release list names an unexpected file.';
      Exit;
    end;
    if (Length(sha) <> 64) or not AllIn(sha, '0123456789abcdef') then begin
      Result := 'The release list has no valid checksum.';
      Exit;
    end;
    if (size < MIN_STAR_BYTES) or (size > 200000000) then begin
      Result := 'The release list has no valid file size.';
      Exit;
    end;
    DownloadPage.Clear;
    DownloadPage.Add(ExpandConstant('{param:RELEASEBASE|' + RELEASE_BASE + '}') + 'v' + ver + '/' + fname, fname, sha);   // Inno checks the SHA-256 and deletes a bad file
    DownloadPage.Show;
    try
      DownloadPage.Download;
    except
      Result := 'The plugin could not be downloaded or did not match its checksum (' + GetExceptionMessage + ').';
      Exit;
    end;
    p := ExpandConstant('{tmp}\' + fname);
    if not FileExists(p) then begin
      Result := 'The downloaded plugin file is missing.';
      Exit;
    end;
    if SizeOf64(p) <> size then begin
      Result := 'The downloaded plugin has the wrong size.';
      Exit;
    end;
    StarPath := p;
    StarIsTemp := True;
    Log('Downloaded and verified ' + fname + ' (' + IntToStr(size) + ' bytes)');
  finally
    DownloadPage.Hide;
  end;
end;

// ------------------------------------------------------------------------------------------------------------ Steam control

function CloseSteam: Boolean;
var
  rc, i: Integer;
begin
  Exec(SteamDir + '\steam.exe', '-shutdown', SteamDir, SW_HIDE, ewNoWait, rc);
  for i := 1 to 60 do begin
    Sleep(500);
    if not SteamRunning then begin
      Sleep(1500);  // let steamwebhelper and Millennium finish writing
      Result := True;
      Exit;
    end;
  end;
  // it did not quit by itself: end it
  Exec(ExpandConstant('{cmd}'), '/c taskkill /f /im steam.exe /im steamwebhelper.exe >nul 2>&1', '', SW_HIDE, ewWaitUntilTerminated, rc);
  Sleep(2000);
  Result := not SteamRunning;
end;

function ShowStartSteam: Boolean;
begin
  Result := (not TestMode) and (WizardSilent = False);
end;

function StartSteamSilently: Boolean;
begin
  Result := (not TestMode) and WizardSilent and SteamWasRunning;
end;

// ---------------------------------------------------------------------------------------------------------- wizard pages

procedure RefreshMillenniumStatus;
begin
  if MillenniumPresent then
    MillenniumStatus.Caption := 'Millennium is installed. Click Next to continue.'
  else
    MillenniumStatus.Caption := 'Millennium was not found in ' + SteamDir + '.';
  MillenniumStatus.Font.Style := [fsBold];
end;

procedure OpenMillenniumSite(Sender: TObject);
var
  rc: Integer;
begin
  ShellExec('open', MILLENNIUM_SITE, '', '', SW_SHOWNORMAL, ewNoWait, rc);
end;

// Only on the user's click: downloads Millennium's OWN installer from its official GitHub release and starts it.
procedure RunMillenniumInstaller(Sender: TObject);
var
  rc: Integer;
  exe: String;
begin
  if TestMode then begin
    MsgBox('Test mode (/STEAMDIR): Millennium''s installer is not started.', mbInformation, MB_OK);
    Exit;
  end;
  if MsgBox('This downloads Millennium''s official installer from github.com/SteamClientHomebrew and runs it. ' +
            'Follow its steps, then come back here. Continue?', mbConfirmation, MB_YESNO) <> IDYES then Exit;
  DownloadPage.Clear;
  DownloadPage.Add(MILLENNIUM_INSTALLER_URL, 'MillenniumInstaller-Windows.exe', '');
  DownloadPage.Show;
  try
    try
      DownloadPage.Download;
    except
      MsgBox('Could not download it (' + GetExceptionMessage + '). Use the website link instead.', mbError, MB_OK);
      Exit;
    end;
  finally
    DownloadPage.Hide;
  end;
  exe := ExpandConstant('{tmp}\MillenniumInstaller-Windows.exe');
  if not Exec(exe, '', '', SW_SHOWNORMAL, ewWaitUntilTerminated, rc) then
    MsgBox('Could not start Millennium''s installer.', mbError, MB_OK);
  RefreshMillenniumStatus;
  WizardForm.NextButton.Enabled := MillenniumPresent;
end;

// Text on a page; quiet = the greyer colour of explanations
function AddText(Page: TWizardPage; const S: String; X, Y, W, H: Integer; Quiet: Boolean): TNewStaticText;
begin
  Result := TNewStaticText.Create(Page);
  Result.Parent := Page.Surface;
  Result.WordWrap := True;
  Result.AutoSize := False;
  Result.SetBounds(X, Y, W, H);
  Result.Caption := S;
  if Quiet then begin
    Result.StyleElements := [seClient, seBorder];
    Result.Font.Color := $B5AAA0;
  end;
end;

// One extra: a ticked box with its name, the size at the right, one line about it below. Returns where the next one starts
function AddModule(Index, Y: Integer; const Name, Size, About: String): Integer;
var
  c: TNewCheckBox;
  s: TNewStaticText;
begin
  c := TNewCheckBox.Create(ModulesPage);
  c.Parent := ModulesPage.Surface;
  c.Caption := Name;
  c.Font.Style := [fsBold];
  c.Checked := True;
  c.SetBounds(0, Y, ModulesPage.SurfaceWidth - ScaleX(170), ScaleY(20));
  ModuleBoxes[Index] := c;
  s := AddText(ModulesPage, Size, 0, Y + ScaleY(2), ScaleX(160), ScaleY(16), True);
  s.AutoSize := True;
  s.WordWrap := False;
  s.Left := ModulesPage.SurfaceWidth - s.Width - ScaleX(4);
  AddText(ModulesPage, About, ScaleX(20), Y + ScaleY(21), ModulesPage.SurfaceWidth - ScaleX(24), ScaleY(18), True);
  Result := Y + ScaleY(50);
end;

procedure InitializeWizard;
var
  b: TNewButton;
  y: Integer;
begin
  DownloadPage := CreateDownloadPage(SetupMessage(msgWizardPreparing), SetupMessage(msgPreparingDesc), @OnDownloadProgress);

  MillenniumPage := CreateCustomPage(wpWelcome, 'Millennium is needed first',
    'Steam Nativefier is a plugin for Millennium, a free add-on loader for the Steam client.');
  AddText(MillenniumPage, 'It is not on this PC yet. It is open source and has its own installer, which only starts when you click below.' + #13#10#13#10 +
    'Next turns on once Millennium is installed.', 0, 0, MillenniumPage.SurfaceWidth, ScaleY(72), False);
  MillenniumStatus := TNewStaticText.Create(MillenniumPage);
  MillenniumStatus.Parent := MillenniumPage.Surface;
  MillenniumStatus.WordWrap := True;
  MillenniumStatus.AutoSize := False;
  MillenniumStatus.SetBounds(0, ScaleY(80), MillenniumPage.SurfaceWidth, ScaleY(34));
  b := TNewButton.Create(MillenniumPage);
  b.Parent := MillenniumPage.Surface;
  b.Caption := 'Install Millennium';
  b.SetBounds(0, ScaleY(122), ScaleX(200), ScaleY(32));
  b.OnClick := @RunMillenniumInstaller;
  // a text and not a link control: that one is dark blue on dark
  MillenniumLink := TNewStaticText.Create(MillenniumPage);
  MillenniumLink.Parent := MillenniumPage.Surface;
  MillenniumLink.Caption := 'What is Millennium? (opens the website)';
  MillenniumLink.StyleElements := [seClient, seBorder];
  MillenniumLink.Font.Color := $F4C066;
  MillenniumLink.Font.Style := [fsUnderline];
  MillenniumLink.Cursor := crHand;
  MillenniumLink.Left := ScaleX(2);
  MillenniumLink.Top := ScaleY(166);
  MillenniumLink.OnClick := @OpenMillenniumSite;

  ModulesPage := CreateCustomPage(MillenniumPage.ID, 'Extras',
    'All recommended. Add or remove them later in Settings, Modules.');
  y := AddModule(0, 0, 'VHS Stylizer', '{#StylizerDl} download, {#StylizerDisk} on disk', 'Turns game art into VHS tape covers.');
  y := AddModule(1, y, 'Emulator module: Steam API', '{#EmuDl} download', 'Lets non-Steam games use Steam features such as achievements.');
  y := AddModule(2, y, 'Emulator module: exe unpacker', 'under 1 MB', 'Removes the copy-protection wrapper some game exes have.');
  AddText(ModulesPage, 'Windows Security flags every Steam emulator and may block the Steam API module ("Threat blocked"). To allow it: ' +
    'Windows Security > Protection history > the blocked item > Actions > Allow. Then add it again in the plugin''s settings.',
    0, y + ScaleY(6), ModulesPage.SurfaceWidth, ScaleY(64), True);
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := False;
  if (MillenniumPage <> nil) and (PageID = MillenniumPage.ID) then
    Result := MillenniumPresent;
  if (ModulesPage <> nil) and (PageID = ModulesPage.ID) then
    Result := HasSwitch('NOMODULES');
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if (MillenniumPage <> nil) and (CurPageID = MillenniumPage.ID) then begin
    RefreshMillenniumStatus;
    WizardForm.NextButton.Enabled := MillenniumPresent;
  end;
  if CurPageID = wpReady then
    WizardForm.ReadyLabel.AutoSize := False;
    WizardForm.ReadyLabel.Height := ScaleY(140);
    WizardForm.ReadyLabel.Caption := 'Steam folder:  ' + SteamDir + #13#10#13#10 +
      '1.  Close Steam (you are asked first)' + #13#10 + '2.  Add the plugin and turn it on' + #13#10 + '3.  Start Steam again, if you like';
end;

// ---------------------------------------------------------------------------------------------------------------- setup flow

function InitializeSetup: Boolean;
begin
  Result := True;
  SteamDir := Slash(ExpandConstant('{param:STEAMDIR|}'));
  TestMode := SteamDir <> '';
  if not TestMode then
    SteamDir := FindSteam;
  if SteamDir = '' then begin
    Log('Steam not found');
    if not WizardSilent then
      MsgBox('Steam was not found on this PC. Install Steam and start it once, then run this setup again.', mbError, MB_OK);
    Result := False;
    Exit;
  end;
  Log('Steam folder: ' + SteamDir + ' (test mode: ' + IntToStr(Ord(TestMode)) + ')');
  HadMillennium := MillenniumPresent;
  if WizardSilent and not MillenniumPresent then begin
    Log('Millennium not found; a silent setup cannot install it.');
    Result := False;
  end;
end;

function WantedModules: String;
var
  arg: String;
  all: TArrayOfString;
  i: Integer;
begin
  arg := ExpandConstant('{param:MODULES|-}');
  if arg <> '-' then begin
    Result := arg;
    Exit;
  end;
  Result := '';
  begin
    if not HasSwitch('NOMODULES') then Result := 'stylizer,gbe,steamless';
  end;
  if WizardSilent or (ModulesPage = nil) or (Result = '') then Exit;
  // the boxes on the page stand in the order of these names
  all := StringSplit(Result, [','], stExcludeEmpty);
  Result := '';
  for i := 0 to 2 do
    if ModuleBoxes[i].Checked then Result := Result + ',' + all[i];
  if Result <> '' then Delete(Result, 1, 1);
end;

function BuildRequest: AnsiString;
var
  list, id, rest: String;
  p: Integer;
  items: String;
begin
  items := '';
  rest := WantedModules;
  while rest <> '' do begin
    p := Pos(',', rest);
    if p = 0 then begin id := rest; rest := ''; end
    else begin id := Copy(rest, 1, p - 1); rest := Copy(rest, p + 1, Length(rest)); end;
    id := Trim(id);
    if (id = 'stylizer') or (id = 'gbe') or (id = 'steamless') then begin
      if items <> '' then items := items + ',';
      items := items + '"' + id + '"';
    end;
  end;
  if items = '' then Result := '' else
    Result := '{"modules":[' + items + '],"at":' + IntToStr(UnixNow) + '}';
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  src, why: String;
  explicitStar: String;
  online: Boolean;
begin
  Result := '';
  StarPath := '';
  StarIsTemp := False;

  // 1) Steam must not be running (it holds the plugin and Millennium's settings)
  SteamWasRunning := False;
  if not TestMode and SteamRunning then begin
    SteamWasRunning := True;
    if WizardSilent then begin
      if not HasSwitch('CLOSESTEAM') then begin
        Result := 'Steam is running. Close it and run the setup again (or add /CLOSESTEAM).';
        Exit;
      end;
    end else if MsgBox('Steam is running and has to be closed to install the plugin. Close Steam now?', mbConfirmation, MB_YESNO) <> IDYES then begin
      Result := 'Close Steam, then run the setup again.';
      Exit;
    end;
    if not CloseSteam then begin
      Result := 'Steam did not close. Close it yourself (right-click its tray icon > Exit), then try again.';
      Exit;
    end;
  end;

  // 2) the .star: /STAR, one next to the installer, the release download, or the bundled copy
  online := not HasSwitch('OFFLINE');
  explicitStar := ExpandConstant('{param:STAR|}');
  if explicitStar <> '' then begin
    if not FileExists(explicitStar) then begin
      Result := 'The plugin file given with /STAR was not found.';
      Exit;
    end;
    StarPath := explicitStar;
  end else begin
    src := AdjacentStar;
    if src <> '' then begin
      StarPath := src;
      Log('Using the plugin file next to the installer: ' + src);
    end else begin
      why := '';
      if online then begin
        why := DownloadStar;
        if why <> '' then Log('Download failed: ' + why);
      end else
        why := 'Offline mode.';
#ifdef Payload
      if StarPath = '' then begin
        ExtractTemporaryFile('bundled.star');
        StarPath := ExpandConstant('{tmp}\bundled.star');
        Log('Using the plugin file bundled in this installer (' + why + ')');
      end;
#endif
      if StarPath = '' then begin
        Result := 'The plugin could not be downloaded. ' + why + #13#10#13#10 +
          'Check your internet connection and run the setup again. If a download page stays unreachable, ' +
          'put the plugin file (dev.hudock.gamepageenhancer.star) next to this installer and run it again.';
        Exit;
      end;
    end;
  end;
  if SizeOf64(StarPath) < MIN_STAR_BYTES then begin
    Result := 'The plugin file is too small to be right (' + StarPath + ').';
    Exit;
  end;
  if not DirExists(PluginsDir) and not ForceDirectories(PluginsDir) then begin
    Result := 'Could not create ' + PluginsDir + '. Run the setup as administrator, or check the folder''s permissions.';
    Exit;
  end;
end;

// Copies of the plugin file under another name (the release download put there by hand, a browser's "(1)") would load as a second plugin.
// They move to Keep, or are deleted when Keep = '' (uninstall).
procedure ClearCopies(Dir, Keep: String);
var
  rec: TFindRec;
  names: TStringList;
  i: Integer;
  c: String;
begin
  names := TStringList.Create;
  try
    if FindFirst(Dir + '\' + PLUGIN_ID + '*.star', rec) then
      try
        repeat
          c := Copy(rec.Name, Length(PLUGIN_ID) + 1, 1);
          if ((rec.Attributes and FILE_ATTRIBUTE_DIRECTORY) = 0) and (Pos(c, '-_ (') > 0) then names.Add(rec.Name);
        until not FindNext(rec);
      finally
        FindClose(rec);
      end;
    if (Keep <> '') and (names.Count > 0) then ForceDirectories(Keep);
    for i := 0 to names.Count - 1 do begin
      if Keep = '' then DeleteFile(Dir + '\' + names[i])
      else begin
        DeleteFile(Keep + '\' + names[i]);
        if RenameFile(Dir + '\' + names[i], Keep + '\' + names[i]) then Log('Moved a second copy away: ' + names[i])
        else Log('WARNING: could not move a second copy: ' + names[i]);
      end;
    end;
  finally
    names.Free;
  end;
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  tmp, req: String;
  r: AnsiString;
  warn: String;
begin
  if CurStep <> ssInstall then Exit;

  // place ONLY the .star: copy beside it, then swap, so a failed copy never leaves the plugin missing
  tmp := StarTarget + '.nativefier-new';
  DeleteFile(tmp);
  if not FileCopy(StarPath, tmp, False) then
    RaiseException('Could not write the plugin file into ' + PluginsDir + '.');
  if FileExists(StarTarget) and not DeleteFile(StarTarget) then begin
    DeleteFile(tmp);
    RaiseException('Could not replace the old plugin file. Is Steam still running?');
  end;
  if not RenameFile(tmp, StarTarget) then
    RaiseException('Could not put the plugin file in place.');
  Log('Installed ' + StarTarget);
  ClearCopies(PluginsDir, DataDir + '\old_copies');

  // turn it on (never fatal: the plugin file is already in place)
  warn := EnablePlugin;
  if warn <> '' then begin
    Log('WARNING: ' + warn);
    if not WizardSilent then MsgBox(warn, mbInformation, MB_OK);
  end;

  // the modules request for the plugin's first run (a new file; nothing existing is touched)
  r := BuildRequest;
  if r <> '' then begin
    if not DirExists(DataDir) then ForceDirectories(DataDir);
    req := DataDir + '\install_request.json';
    if SaveStringToFile(req, r, False) then Log('Wrote ' + req + ': ' + r)
    else Log('WARNING: could not write ' + req);
  end;
end;

procedure DeinitializeSetup;
begin
  if StarIsTemp then DeleteFile(StarPath);
end;

// ---------------------------------------------------------------------------------------------------------------- uninstall

function InitializeUninstall: Boolean;
begin
  Result := True;
  if not UninstallSilent then
    Result := MsgBox('This removes the Steam Nativefier plugin file from Steam.' + #13#10#13#10 +
      'Your settings, saved covers, achievement memory and downloaded add-ons (the folder "' + PLUGIN_ID +
      '" next to it) are NOT deleted, so a later reinstall picks up where you left off. Millennium itself stays installed.' + #13#10#13#10 +
      'Close Steam first if it is running. Continue?', mbConfirmation, MB_YESNO) = IDYES;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  dir, star: String;
begin
  if CurUninstallStep <> usUninstall then Exit;
  dir := GetSteamDir('');
  if dir = '' then Exit;
  star := dir + '\millennium\plugins\' + PLUGIN_ID + '.star';
  ClearCopies(dir + '\millennium\plugins', '');
  if FileExists(star) and not DeleteFile(star) and not UninstallSilent then
    MsgBox('The plugin file could not be removed. Close Steam and run the uninstaller again.', mbError, MB_OK);
end;
