; Windows setup program (Inno Setup 6). Don't run this file directly: installer\build.ps1
; gathers Node.js, ffmpeg and the app into a staging folder, then compiles this with the
; name, version and publisher read from server/brand.js (the only place the brand lives).
;
; Layout on the camera computer (default C:\<AppDirName>):
;   app\       the console (server, page, node_modules)      replaced on every install
;   runtime\   node.exe                                       replaced on every install
;   ffmpeg\    ffmpeg.exe and ffprobe.exe                     replaced on every install
;   service\   WinSW, which runs the console as a Windows service
;   logs\      what the console prints
;   data\      settings, camera passwords, recordings        NEVER touched by setup or upgrades

#ifndef AppName
  #error Run installer\build.ps1 instead of compiling this file directly.
#endif

[Setup]
; AppId ties every version together so upgrades replace the old one. Never change it.
AppId={{B6996767-DAA1-4DA6-B3EB-7AD111BFD067}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher={#AppPublisher}
VersionInfoVersion={#AppVersion}
DefaultDirName={sd}\{#AppDirName}
DisableDirPage=yes
UsePreviousAppDir=yes
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0
OutputDir={#OutputDir}
OutputBaseFilename={#OutputName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\runtime\node.exe
UninstallDisplayName={#AppName}
CloseApplications=no
SetupLogging=yes

[Messages]
WelcomeLabel2=This installs [name/ver] on this computer, with everything it needs.%n%nIt runs in the background and starts by itself whenever the computer starts. Your settings, cameras and recordings are kept when you install a newer version.%n%nIf you started it before with start-camera-console.bat, setup closes that window for you.
FinishedLabel=[name] is installed and running.%n%nOn this computer, open it from the Start menu or at http://localhost:8080.%n%nOn your phone, use http://<this computer's IP address>:8080 (the user guide shows how to find the address).

[Tasks]
Name: desktopicon; Description: "Put a shortcut on the desktop"

[Dirs]
Name: "{app}\data"; Flags: uninsneveruninstall
Name: "{app}\logs"

[InstallDelete]
; Program parts are replaced fresh each time. data\ is never listed here.
Type: filesandordirs; Name: "{app}\app"
Type: filesandordirs; Name: "{app}\runtime"
Type: filesandordirs; Name: "{app}\ffmpeg"
; Left over from installing by hand (ZIP download + npm install) into the same folder.
Type: filesandordirs; Name: "{app}\server"
Type: filesandordirs; Name: "{app}\public"
Type: filesandordirs; Name: "{app}\node_modules"
Type: filesandordirs; Name: "{app}\prototype"
Type: filesandordirs; Name: "{app}\test"
Type: filesandordirs; Name: "{app}\docs"
Type: files; Name: "{app}\start-camera-console.bat"
Type: files; Name: "{app}\package.json"
Type: files; Name: "{app}\package-lock.json"
Type: files; Name: "{app}\README.md"
Type: files; Name: "{app}\TODO.md"
Type: files; Name: "{app}\.gitignore"

[Files]
Source: "{#StageDir}\*"; DestDir: "{app}"; Flags: recursesubdirs createallsubdirs ignoreversion

[INI]
Filename: "{app}\Open {#AppName}.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:8080"

[Icons]
Name: "{autoprograms}\{#AppName}\Open {#AppName}"; Filename: "{app}\Open {#AppName}.url"
Name: "{autoprograms}\{#AppName}\Restart {#AppName}"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath '{app}\service\service.exe' -ArgumentList 'restart' -Verb RunAs -WindowStyle Hidden"""
Name: "{autoprograms}\{#AppName}\Settings and recordings folder"; Filename: "{app}\data"
Name: "{autoprograms}\{#AppName}\User guide"; Filename: "{app}\USER-GUIDE.pdf"
Name: "{autoprograms}\{#AppName}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Open {#AppName}.url"; Tasks: desktopicon

[Run]
; Only administrators and Windows itself may change the program (it runs as a service);
; everyone on this computer can still read it, including the data folder.
Filename: "{sys}\icacls.exe"; Parameters: """{app}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX /Q"; Flags: runhidden waituntilterminated; StatusMsg: "Setting folder permissions..."
; Let phones on your home network reach it (Private networks only, never Public).
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppName}"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#AppName}"" dir=in action=allow program=""{app}\runtime\node.exe"" enable=yes profile=private"; Flags: runhidden waituntilterminated; StatusMsg: "Allowing phones on your home network..."
Filename: "{app}\service\service.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Setting it to start with Windows..."
Filename: "{app}\service\service.exe"; Parameters: "start"; Flags: runhidden waituntilterminated; StatusMsg: "Starting {#AppName}..."
Filename: "http://localhost:8080"; Description: "Open {#AppName} now"; Flags: shellexec postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\service\service.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopService"
Filename: "{app}\service\service.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveService"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppName}"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveFirewallRule"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: files; Name: "{app}\Open {#AppName}.url"

[Code]
// Before copying files: stop the running service (an upgrade) and close a copy that was
// started by hand with start-camera-console.bat, so the new one can use port 8080.
procedure StopOldCopies;
var
  rc: Integer;
  svc: String;
begin
  svc := ExpandConstant('{app}\service\service.exe');
  if FileExists(svc) then
  begin
    Exec(svc, 'stop', '', SW_HIDE, ewWaitUntilTerminated, rc);
    Exec(svc, 'uninstall', '', SW_HIDE, ewWaitUntilTerminated, rc);
  end;
  // The .bat sets its window title to the app name. Only cmd.exe windows are matched,
  // so a browser tab with the same title is never closed.
  Exec(ExpandConstant('{sys}\taskkill.exe'), '/F /T /IM cmd.exe /FI "WINDOWTITLE eq {#AppName}*"',
    '', SW_HIDE, ewWaitUntilTerminated, rc);
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  StopOldCopies;
  Result := '';
end;

// Uninstalling keeps settings and recordings unless you say otherwise.
procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
var
  data: String;
begin
  if CurUninstallStep = usPostUninstall then
  begin
    data := ExpandConstant('{app}\data');
    if DirExists(data) and not UninstallSilent then
      if MsgBox('Also delete your settings, camera passwords and recordings?' + #13#10#13#10 +
                'Choose No to keep them in ' + data + ' for a later reinstall.',
                mbConfirmation, MB_YESNO or MB_DEFBUTTON2) = IDYES then
        DelTree(ExpandConstant('{app}'), True, True, True);
  end;
end;
