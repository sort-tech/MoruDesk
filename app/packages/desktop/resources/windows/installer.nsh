; electron-builder names a one-click per-user install directory after the package name, which every
; channel shares, so OpenCode, OpenCode Beta and OpenCode Dev all installed into one "@opencodedesktop"
; directory and each channel's installer and uninstaller replaced or deleted the others' files.
; Each channel now installs into a directory named after its product, "MoruDesk", "MoruDesk Beta" or "MoruDesk Dev".
; Only the installer moves, and NSIS rejects a variable that the uninstaller build never sets.
!ifndef BUILD_UNINSTALLER
  Var /GLOBAL sharedInstallDir
  Var /GLOBAL movedTaskbarPin
!endif

; MoruDesk: MultiCode 1.0.x used the official OpenCode app ID, so it is installed in
; %LOCALAPPDATA%\Programs\ai.opencode.desktop (with MultiCode.exe) and keeps its data in %APPDATA%\ai.opencode.desktop.
; Before this install, that app and its CLI (in the install folder or the data folder's cli\) are stopped, its data (settings, drafts, window positions,
; not the caches, logs or its copies of the CLI) is copied into this app's data folder unless that already exists,
; and it is uninstalled. Its data folder stays, sessions and the gateway key live in OpenCode's own folders and are
; untouched. Only a folder holding MultiCode.exe is touched, so an official OpenCode install is left alone.
!define OLD_MULTICODE_DIR "$LOCALAPPDATA\Programs\ai.opencode.desktop"
!define OLD_MULTICODE_DATA "$APPDATA\ai.opencode.desktop"
; electron-builder's registry GUID for the app ID ai.opencode.desktop (UUID v5 in its namespace).
!define OLD_MULTICODE_GUID "d074f30d-5f88-5885-b075-be1348cc7676"

!macro moveFromMultiCode
  StrCpy $movedTaskbarPin ""
  ${If} ${FileExists} "${OLD_MULTICODE_DIR}\MultiCode.exe"
    nsExec::Exec `"$SYSDIR\taskkill.exe" /F /IM MultiCode.exe`
    Pop $0
    ; This installer is 32-bit: its own PowerShell cannot read a 64-bit process's path, so use the 64-bit one.
    StrCpy $1 "$WINDIR\Sysnative\WindowsPowerShell\v1.0\powershell.exe"
    ${IfNot} ${FileExists} $1
      StrCpy $1 "$SYSDIR\WindowsPowerShell\v1.0\powershell.exe"
    ${EndIf}
    nsExec::Exec `"$1" -NoProfile -NonInteractive -Command "Get-Process opencode-cli -ErrorAction SilentlyContinue | Where-Object { $$_.Path -like '*\ai.opencode.desktop\*' } | Stop-Process -Force"`
    Pop $0
    Sleep 1000
    ${IfNot} ${FileExists} "$APPDATA\${APP_ID}\*.*"
    ${AndIf} ${FileExists} "${OLD_MULTICODE_DATA}\*.*"
      ; robocopy exits 0 to 7 when it copied what it could; a file it could not copy is left out.
      nsExec::Exec `"$SYSDIR\robocopy.exe" "${OLD_MULTICODE_DATA}" "$APPDATA\${APP_ID}" /E /R:0 /W:0 /NP /NJH /NJS /NFL /NDL /XD cli logs Cache "Code Cache" compile-cache Crashpad GPUCache GPUPersistentCache GrShaderCache ShaderCache DawnGraphiteCache DawnWebGPUCache Dictionaries /XF lockfile .updaterId *.bdic`
      Pop $0
    ${EndIf}
    ; _?= runs the uninstaller in place and waits for it. It keeps the data folder (no deleteAppDataOnUninstall).
    ${If} ${FileExists} "${OLD_MULTICODE_DIR}\Uninstall MultiCode.exe"
      ExecWait `"${OLD_MULTICODE_DIR}\Uninstall MultiCode.exe" /S _?=${OLD_MULTICODE_DIR}`
    ${EndIf}
    RMDir /r "${OLD_MULTICODE_DIR}"
    ; Run from here the old uninstaller leaves its Add/Remove Programs entry and shortcuts behind (seen on Windows 11
    ; with 1.0.4, though it removes them when started on its own), so remove them too. Start menu and desktop only:
    ; opencode:// is registered again by this app each time it starts.
    Delete "$DESKTOP\MultiCode.lnk"
    Delete "$SMPROGRAMS\MultiCode.lnk"
    DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${OLD_MULTICODE_GUID}"
    DeleteRegKey HKCU "Software\${OLD_MULTICODE_GUID}"
    ${If} ${FileExists} "$QUICKLAUNCH\User Pinned\TaskBar\MultiCode.lnk"
      Delete "$QUICKLAUNCH\User Pinned\TaskBar\MultiCode.lnk"
      StrCpy $movedTaskbarPin "1"
    ${EndIf}
  ${EndIf}
!macroend

!macro customInit
  StrCpy $sharedInstallDir ""
  ${StdUtils.GetParentPath} $R0 $INSTDIR
  ${If} $INSTDIR == "$R0\${APP_FILENAME}"
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      StrCpy $sharedInstallDir $INSTDIR
      ; The old uninstaller would delete every channel's files from the shared directory, so the
      ; install skips it and removes only this channel's files afterwards. The install writes the
      ; uninstall entry again for the new directory.
      DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" UninstallString
      !ifdef UNINSTALL_REGISTRY_KEY_2
        DeleteRegValue SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY_2}" UninstallString
      !endif
    ${EndIf}
    StrCpy $INSTDIR "$R0\${PRODUCT_FILENAME}"
  ${EndIf}
  ; Before the install, so the old uninstaller cannot remove what this one registers (the opencode:// link).
  !insertmacro moveFromMultiCode
!macroend

!macro customInstall
  ; Chromium's sandbox needs read/execute access to the installed runtime files.
  ; https://github.com/electron/electron/issues/49143#issuecomment-3618354787
  nsExec::ExecToLog '"$SYSDIR\icacls.exe" "$INSTDIR" /grant "*S-1-15-2-2:(OI)(CI)(RX)"'
  Pop $0
  !insertmacro leaveSharedInstall
  ${If} $movedTaskbarPin == "1"
    CreateShortCut "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
    WinShell::SetLnkAUMI "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "${APP_ID}"
  ${EndIf}
!macroend

; Removes this channel's files from the shared directory, and the directory with the files every
; channel shared once no other channel's uninstaller is left in it. A taskbar pin still starts the
; old executable, so it is pointed at the new one.
!macro leaveSharedInstall
  ${If} $sharedInstallDir != ""
    Delete "$sharedInstallDir\${APP_EXECUTABLE_FILENAME}"
    Delete "$sharedInstallDir\${UNINSTALL_FILENAME}"
    !insertmacro removeStagedUpdates $sharedInstallDir
    FindFirst $R0 $R1 "$sharedInstallDir\Uninstall *.exe"
    FindClose $R0
    ${If} $R1 == ""
      RMDir /r $sharedInstallDir
    ${EndIf}
    ${If} ${FileExists} "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk"
      CreateShortCut "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" 0
      WinShell::SetLnkAUMI "$QUICKLAUNCH\User Pinned\TaskBar\${SHORTCUT_NAME}.lnk" "${APP_ID}"
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnInstall
  ${IfNot} ${isUpdated}
    !insertmacro removeStagedUpdates $INSTDIR
  ${EndIf}
!macroend

; The stock check starts Windows PowerShell up to five times per installer and again in the old
; uninstaller, about 1.2 s each. This walks the process list in-process instead and keeps the stock
; behaviour: stop every process whose image lives under $INSTDIR. An update gives the quitting app
; 10 s to exit on its own; a manual install asks first, then stops it at once.
!macro customCheckAppRunning
  System::Call "kernel32::GetCurrentProcessId() i .R9"
  ; $R8 is the tick count after which processes still running are terminated.
  System::Call "kernel32::GetTickCount() i .R8"
  IntOp $R8 $R8 + 10000
  StrCpy $0 ""

  ${Do}
    System::Call "kernel32::GetTickCount() i .r1"
    IntOp $1 $1 - $R8
    StrCpy $R7 0
    System::Call "kernel32::CreateToolhelp32Snapshot(i 2, i 0) p .R0"
    ${If} $R0 <> -1
      ; PROCESSENTRY32W for the 32-bit installer: nine 4-byte fields, then WCHAR szExeFile[260].
      System::Alloc 556
      Pop $R1
      System::Call "*$R1(i 556)"
      System::Call "kernel32::Process32FirstW(p R0, p R1) i .R2"
      ${DoWhile} $R2 != 0
        System::Call "*$R1(i, i, i .R3)"
        ${If} $R3 != $R9
          System::Call "kernel32::OpenProcess(i 0x1000, i 0, i R3) p .R4"
          ${If} $R4 != 0
            System::Call "kernel32::QueryFullProcessImageNameW(p R4, i 0, w .R5, *i ${NSIS_MAX_STRLEN}) i .R6"
            System::Call "kernel32::CloseHandle(p R4)"
            ${If} $R6 != 0
              ; A channel leaving the shared directory stops its own app there, but not the others'.
              StrCpy $2 0
              !ifndef BUILD_UNINSTALLER
                ${If} $sharedInstallDir != ""
                ${AndIf} $R5 == "$sharedInstallDir\${APP_EXECUTABLE_FILENAME}"
                  StrCpy $2 1
                ${EndIf}
              !endif
              StrLen $R6 "$INSTDIR\"
              StrCpy $R5 $R5 $R6
              ${If} $R5 == "$INSTDIR\"
                StrCpy $2 1
              ${EndIf}
              ${If} $2 == 1
                IntOp $R7 $R7 + 1
                ${If} $1 >= 0
                  System::Call "kernel32::OpenProcess(i 1, i 0, i R3) p .R4"
                  ${If} $R4 != 0
                    System::Call "kernel32::TerminateProcess(p R4, i 1)"
                    System::Call "kernel32::CloseHandle(p R4)"
                  ${EndIf}
                ${EndIf}
              ${EndIf}
            ${EndIf}
          ${EndIf}
        ${EndIf}
        System::Call "kernel32::Process32NextW(p R0, p R1) i .R2"
      ${Loop}
      System::Free $R1
      System::Call "kernel32::CloseHandle(p R0)"
    ${EndIf}

    ${If} $R7 == 0
      ${ExitDo}
    ${EndIf}

    ${If} $0 == ""
      StrCpy $0 "running"
      ${IfNot} ${isUpdated}
        ${If} ${Cmd} `MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDCANCEL`
          Quit
        ${EndIf}
        System::Call "kernel32::GetTickCount() i .R8"
      ${EndIf}
      DetailPrint "$(appClosing)"
      !ifmacrodef setInstallStatus
        !insertmacro setInstallStatus "$(appClosing)"
      !endif
    ${ElseIf} $1 >= 2000
      ${If} ${Cmd} `MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(appCannotBeClosed)" /SD IDCANCEL IDCANCEL`
        Quit
      ${EndIf}
      System::Call "kernel32::GetTickCount() i .R8"
    ${EndIf}

    !ifmacrodef advanceInstallProgress
      !insertmacro advanceInstallProgress 300 5400
    !endif
    Sleep 100
  ${Loop}
!macroend

; Staged updates. Once an update has downloaded, the running app starts its installer with --stage.
; That unpacks the app next to the install directory, as "<install dir>.update-<payload hash>",
; while the user keeps working. After the restart, the install renames that directory into place
; instead of decompressing 700 MB. Anything unexpected falls back to the normal extraction.
!macro removeStagedUpdates DIR
  RMDir /r "${DIR}.staging"
  ${StdUtils.GetParentPath} $R8 "${DIR}"
  FindFirst $R9 $R7 "${DIR}.update-*"
  ${DoWhile} $R7 != ""
    RMDir /r "$R8\$R7"
    FindNext $R9 $R7
  ${Loop}
  FindClose $R9
!macroend

!ifndef BUILD_UNINSTALLER
!ifdef APP_64 | APP_ARM64
  !ifdef APP_64 & APP_ARM64
    !error "Staged updates expect one architecture per installer"
  !endif
  !ifdef APP_ARM64
    !define STAGED_PACKAGE "${APP_ARM64}"
    !define STAGED_PACKAGE_HASH "${APP_ARM64_HASH}"
    !define STAGED_PACKAGE_SIZE "${APP_ARM64_UNPACKED_SIZE}"
  !else
    !define STAGED_PACKAGE "${APP_64}"
    !define STAGED_PACKAGE_HASH "${APP_64_HASH}"
    !define STAGED_PACKAGE_SIZE "${APP_64_UNPACKED_SIZE}"
  !endif

  ; Runs first in .onInit, before the single-instance check, and exits 0 only when this payload is staged.
  !macro preInit
    ${StdUtils.TestParameter} $R0 "stage"
    ${If} $R0 == "true"
      SetErrorLevel 2
      ReadRegStr $R1 HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${If} $R1 != ""
      ${AndIf} ${FileExists} "$R1\${APP_EXECUTABLE_FILENAME}"
        ; Leave room for the staged copy and as much again, in MB.
        ${DriveSpace} "$R1" "/D=F /S=M" $R2
        IntOp $R3 ${STAGED_PACKAGE_SIZE} / 512
        ; Stage beside the directory the install will use, which customInit moves out of the shared one.
        ${StdUtils.GetParentPath} $R5 $R1
        ${If} $R1 == "$R5\${APP_FILENAME}"
          !insertmacro removeStagedUpdates $R1
          StrCpy $R1 "$R5\${PRODUCT_FILENAME}"
        ${EndIf}
        StrCpy $R4 "${STAGED_PACKAGE_HASH}" 16
        ; The app stages its downloaded update again on every start until it installs. Staging renames the
        ; directory into place only once it is complete, so a copy of this payload is kept instead of unpacked again.
        ${If} ${FileExists} "$R1.update-$R4\${APP_EXECUTABLE_FILENAME}"
          SetErrorLevel 0
        ${ElseIf} $R2 > $R3
          !insertmacro removeStagedUpdates $R1
          InitPluginsDir
          ; Stored like the template's copy, so the installer keeps one copy of the payload.
          !ifdef COMPRESS
            SetCompress off
          !endif
          File /oname=$PLUGINSDIR\staged.7z "${STAGED_PACKAGE}"
          !ifdef COMPRESS
            SetCompress "${COMPRESS}"
          !endif
          ClearErrors
          SetOutPath "$R1.staging"
          ${IfNot} ${Errors}
            Nsis7z::Extract "$PLUGINSDIR\staged.7z"
            SetOutPath $PLUGINSDIR
            ClearErrors
            Rename "$R1.staging" "$R1.update-$R4"
            ${IfNot} ${Errors}
              SetErrorLevel 0
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}
      Quit
    ${EndIf}
  !macroend

  ; Called by the patched app-builder-lib template in place of extraction. Sets $R0 to "installed"
  ; when it moved the staged app into the empty install directory.
  !macro customInstallStagedApp
    StrCpy $R0 ""
    StrCpy $R1 "${STAGED_PACKAGE_HASH}" 16
    ${If} ${FileExists} "$INSTDIR.update-$R1\${APP_EXECUTABLE_FILENAME}"
      !ifmacrodef setInstallStatus
        !insertmacro setInstallStatus "$(applyingStaged)"
      !endif
      SetOutPath $PLUGINSDIR
      ; Removes the directory only while it is empty, so the rename never mixes two versions.
      RMDir $INSTDIR
      ClearErrors
      Rename "$INSTDIR.update-$R1" $INSTDIR
      ${IfNot} ${Errors}
        StrCpy $R0 "installed"
        !ifmacrodef setInstallProgress
          !insertmacro setInstallProgress 22500
        !endif
      ${EndIf}
      SetOutPath $INSTDIR
    ${EndIf}
    !insertmacro removeStagedUpdates $INSTDIR
  !macroend
!endif
!endif
