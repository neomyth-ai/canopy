; Canopy for Windows — Modern Per-User / All-Users Inno Setup 6 Installer
; Built by NeoMyth.ai (https://github.com/neomyth-ai/canopy)

#ifndef AppVersion
  #define AppVersion "2.9.0"
#endif
#ifndef AppArch
  #define AppArch "x64"
#endif
#ifndef BinaryDir
  #define BinaryDir "target\x86_64-pc-windows-msvc\release"
#endif

[Setup]
AppId={{8E9D41B2-5A4C-4B28-9E27-7A3F1C50D942}
AppName=Canopy
AppVersion={#AppVersion}
AppVerName=Canopy {#AppVersion}
AppPublisher=NeoMyth.ai
AppPublisherURL=https://github.com/neomyth-ai/canopy
AppSupportURL=https://github.com/neomyth-ai/canopy/issues
AppUpdatesURL=https://github.com/neomyth-ai/canopy/releases
DefaultDirName={autopf}\Canopy
DefaultGroupName=Canopy
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
ArchitecturesAllowed=x64compatible arm64
ArchitecturesInstallIn64BitMode=x64compatible arm64
SetupIconFile=..\assets\canopy.ico
UninstallDisplayIcon={app}\Canopy.exe
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
CloseApplications=force
RestartApplications=no
OutputDir=..\..\build
OutputBaseFilename=Canopy-Setup-{#AppVersion}-Windows-{#AppArch}

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"
Name: "addtopath"; Description: "Add 'canopy' CLI & AI Agent MCP command to user PATH"; GroupDescription: "Developer & AI Agent Integration:"

[Files]
Source: "..\{#BinaryDir}\Canopy.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\{#BinaryDir}\canopy-cli.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\{#BinaryDir}\canopy-cli.exe"; DestDir: "{app}\bin"; DestName: "canopy.exe"; Flags: ignoreversion
Source: "..\..\LICENSE"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\README.md"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Canopy"; Filename: "{app}\Canopy.exe"; Comment: "Canopy — Spatial File Workspace & Offline Drive Vault"
Name: "{autodesktop}\Canopy"; Filename: "{app}\Canopy.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Environment"; ValueType: expandsz; ValueName: "Path"; ValueData: "{olddata};{app}\bin"; Tasks: addtopath; Check: NeedsAddPath(ExpandConstant('{app}\bin'))

[Run]
Filename: "{app}\Canopy.exe"; Parameters: "--cli install-cli-shim"; Flags: runhidden skipifdoesntexist; Tasks: addtopath
Filename: "{app}\Canopy.exe"; Description: "Launch Canopy"; Flags: nowait postinstall skipifsilent

[Code]
function NeedsAddPath(Param: string): boolean;
var
  OrigPath: string;
begin
  if not RegQueryStringValue(HKEY_CURRENT_USER, 'Environment', 'Path', OrigPath) then
  begin
    Result := True;
    exit;
  end;
  Result := Pos(';' + Uppercase(Param) + ';', ';' + Uppercase(OrigPath) + ';') = 0;
end;

function HasWebView2Runtime(): Boolean;
var
  Ver: String;
begin
  Result :=
    (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0')) or
    (RegQueryStringValue(HKLM, 'SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0')) or
    (RegQueryStringValue(HKCU, 'Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'pv', Ver) and (Ver <> '') and (Ver <> '0.0.0.0'));
end;
