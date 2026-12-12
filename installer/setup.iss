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
Source: "{#StageDir}\*"; DestDir: "{app}"; Excludes: "\service\service.xml"; Flags: recursesubdirs createallsubdirs ignoreversion
; The service settings get the chosen web port written into them right after copying.
Source: "{#StageDir}\service\service.xml"; DestDir: "{app}\service"; Flags: ignoreversion; AfterInstall: WritePort

[INI]
Filename: "{app}\Open {#AppName}.url"; Section: "InternetShortcut"; Key: "URL"; String: "http://localhost:{code:GetPort}"

[Icons]
Name: "{autoprograms}\{#AppName}\Open {#AppName}"; Filename: "{app}\Open {#AppName}.url"
Name: "{autoprograms}\{#AppName}\Restart {#AppName}"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath '{app}\service\service.exe' -ArgumentList 'restart' -Verb RunAs -WindowStyle Hidden"""
Name: "{autoprograms}\{#AppName}\Reset console password"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath '{app}\service\reset-password.cmd' -Verb RunAs"""
; Camera Finder: the small app that finds cameras on the network (server/finder.js). It runs as
; the signed-in user, only on this computer (127.0.0.1), and quits by itself when its window closes.
Name: "{autoprograms}\{#AppName}\Camera Finder"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath '{app}\runtime\node.exe' -ArgumentList '{app}\app\server\finder.js --console-port {code:GetPort}' -WorkingDirectory '{app}\app' -WindowStyle Hidden"""; IconFilename: "{sys}\shell32.dll"; IconIndex: 22; Comment: "Find the cameras on your network"
Name: "{autoprograms}\{#AppName}\Settings and recordings folder"; Filename: "{app}\data"
Name: "{autoprograms}\{#AppName}\User guide"; Filename: "{app}\USER-GUIDE.pdf"
Name: "{autoprograms}\{#AppName}\Uninstall {#AppName}"; Filename: "{uninstallexe}"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\Open {#AppName}.url"; Tasks: desktopicon
Name: "{autodesktop}\Camera Finder"; Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -WindowStyle Hidden -Command ""Start-Process -FilePath '{app}\runtime\node.exe' -ArgumentList '{app}\app\server\finder.js --console-port {code:GetPort}' -WorkingDirectory '{app}\app' -WindowStyle Hidden"""; IconFilename: "{sys}\shell32.dll"; IconIndex: 22; Comment: "Find the cameras on your network"; Tasks: desktopicon

[Run]
; Only administrators and Windows itself may change the program (it runs as a service);
; everyone on this computer can still read it, including the data folder.
Filename: "{sys}\icacls.exe"; Parameters: """{app}"" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-32-545:(OI)(CI)RX /Q"; Flags: runhidden waituntilterminated; StatusMsg: "Setting folder permissions..."
; Let phones on your home network reach it (Private networks only, never Public).
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppName}"""; Flags: runhidden waituntilterminated
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall add rule name=""{#AppName}"" dir=in action=allow program=""{app}\runtime\node.exe"" enable=yes profile=private"; Flags: runhidden waituntilterminated; StatusMsg: "Allowing phones on your home network..."
Filename: "{app}\service\service.exe"; Parameters: "install"; Flags: runhidden waituntilterminated; StatusMsg: "Setting it to start with Windows..."
Filename: "{app}\service\service.exe"; Parameters: "start"; Flags: runhidden waituntilterminated; StatusMsg: "Starting {#AppName}..."
Filename: "http://localhost:{code:GetPort}"; Description: "Open {#AppName} now"; Flags: shellexec postinstall nowait skipifsilent

[UninstallRun]
Filename: "{app}\service\service.exe"; Parameters: "stop"; Flags: runhidden waituntilterminated; RunOnceId: "StopService"
Filename: "{app}\service\service.exe"; Parameters: "uninstall"; Flags: runhidden waituntilterminated; RunOnceId: "RemoveService"
Filename: "{sys}\netsh.exe"; Parameters: "advfirewall firewall delete rule name=""{#AppName}"""; Flags: runhidden waituntilterminated; RunOnceId: "RemoveFirewallRule"

[UninstallDelete]
Type: filesandordirs; Name: "{app}\logs"
Type: files; Name: "{app}\Open {#AppName}.url"

[Code]
// ---- Web port ----
// 8080 is iSpy's web server, and both run side by side during the switchover, so the
// console starts looking at 8765. Upgrades keep the port chosen the first time.
// Silent installs can pass /PORT=1234.
const
  FirstPort = 8765;
var
  PortPage: TInputQueryWizardPage;
  PrevPort: String;

// True if some program is already listening on this TCP port (IPv4 or IPv6).
function PortInUse(Port: String): Boolean;
var
  rc: Integer;
begin
  Result := Exec(ExpandConstant('{cmd}'), '/C netstat -an | findstr /R /C:":' + Port + ' .*LISTENING" >nul',
    '', SW_HIDE, ewWaitUntilTerminated, rc) and (rc = 0);
end;

function FreePort: String;
var
  p: Integer;
begin
  Result := IntToStr(FirstPort);
  for p := FirstPort to FirstPort + 50 do
    if not PortInUse(IntToStr(p)) then
    begin
      Result := IntToStr(p);
      Exit;
    end;
end;

function GetPort(Param: String): String;
begin
  Result := Trim(PortPage.Values[0]);
end;

procedure InitializeWizard;
var
  p: String;
begin
  PrevPort := GetPreviousData('Port', '');
  p := ExpandConstant('{param:PORT|}');
  if p = '' then p := PrevPort;
  if p = '' then p := FreePort;
  PortPage := CreateInputQueryPage(wpSelectTasks, 'Web address',
    'The console opens in your browser at http://localhost:' + p + '.',
    'The number after the colon is the port. Setup picked one that no other program on this computer is using (iSpy uses 8080). Leave it as it is unless you have a reason to change it.');
  PortPage.Add('Port:', False);
  PortPage.Values[0] := p;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
var
  p: String;
  n: Integer;
begin
  Result := True;
  if CurPageID = PortPage.ID then
  begin
    p := GetPort('');
    n := StrToIntDef(p, 0);
    if (n < 1024) or (n > 65535) then
    begin
      MsgBox('Enter a number from 1024 to 65535.', mbError, MB_OK);
      Result := False;
    end
    else if (p <> PrevPort) and PortInUse(p) then
    begin
      MsgBox('Port ' + p + ' is already used by another program on this computer (iSpy uses 8080). Please pick another number, for example ' + FreePort + '.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;

procedure RegisterPreviousData(PreviousDataKey: Integer);
begin
  SetPreviousData(PreviousDataKey, 'Port', GetPort(''));
end;

procedure WritePort;
var
  f: String;
  s: AnsiString;
  t: String;
begin
  f := ExpandConstant('{app}\service\service.xml');
  if LoadStringFromFile(f, s) then
  begin
    t := String(s);
    StringChangeEx(t, '{{PORT}}', GetPort(''), True);
    SaveStringToFile(f, AnsiString(t), False);
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpFinished then
    WizardForm.FinishedLabel.Caption := '{#AppName} is installed and running.' + #13#10#13#10 +
      'On this computer, open it from the Start menu or at http://localhost:' + GetPort('') + '.' + #13#10#13#10 +
      'The console shows the address to use on your phone when you open it.';
end;

// Before copying files: stop the running service (an upgrade) and close a copy that was
// started by hand with start-camera-console.bat, so it can't hold the port or files.
// Camera Finder runs node.exe from runtime\, which would stop setup replacing it.
procedure StopFinder;
var
  rc: Integer;
begin
  Exec(ExpandConstant('{sys}\WindowsPowerShell\v1.0\powershell.exe'),
    '-NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq ''node.exe'' -and $_.CommandLine -like ''*finder.js*'' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"',
    '', SW_HIDE, ewWaitUntilTerminated, rc);
end;

procedure StopOldCopies;
var
  rc: Integer;
  svc: String;
begin
  StopFinder;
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
  if CurUninstallStep = usUninstall then StopFinder;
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
