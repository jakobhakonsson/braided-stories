; What Braid adds to the installer that electron-builder makes: it writes down each step in
; %APPDATA%\Braid\error.log. If the last line is not "finished", the installer was stopped
; after the step above it. electron-builder finds this file by its name.

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var logText
    ; Adds one line to the log, and leaves everything else as it was.
    Function braidLog
      Exch $logText
      Push $0
      Push $1
      Push $2
      Push $3
      Push $4
      Push $5
      Push $6
      ${GetTime} "" "LS" $0 $1 $2 $3 $4 $5 $6
      CreateDirectory "$APPDATA\Braid"
      FileOpen $3 "$APPDATA\Braid\error.log" a
      FileSeek $3 0 END
      FileWrite $3 "$2-$1-$0T$4:$5:$6Z installer ${VERSION}: $logText$\n"
      FileClose $3
      Pop $6
      Pop $5
      Pop $4
      Pop $3
      Pop $2
      Pop $1
      Pop $0
      Pop $logText
      ClearErrors
    FunctionEnd
  !endif
!macroend

!macro log TEXT
  Push "${TEXT}"
  Call braidLog
!macroend

; The very first thing. An installer that is still running in the background, without a window,
; would make this one end without a word.
!macro preInit
  !ifndef BUILD_UNINSTALLER
    !insertmacro log "started"
    System::Call 'kernel32::OpenMutex(i 0x100000, i 0, t "${APP_GUID}") p .r0'
    ${if} $0 P<> 0
      System::Call 'kernel32::CloseHandle(p r0)'
      !insertmacro log "stopped, because another installer of Braid is still running"
      MessageBox MB_OK|MB_ICONEXCLAMATION "Another installer of Braid is still running, maybe without a window.$\n$\nRestart your computer and run this one again." /SD IDOK
      SetErrorLevel 2
      Quit
    ${endif}
  !endif
!macroend

!macro customInit
  !insertmacro log "installing in $INSTDIR"
!macroend

; After the older version was taken away. The same as electron-builder does by itself, with a note.
!macro customUnInstallCheck
  ${if} ${errors}
    !insertmacro log "the older version could not be asked to go, so installing over it"
  ${elseif} $R0 != 0
    !insertmacro log "stopped, because the older version could not be removed (code $R0)"
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    SetErrorLevel 2
    Quit
  ${else}
    !insertmacro log "no older version in the way"
  ${endif}
!macroend

!macro customFiles_x64
  !insertmacro log "files are in place"
!macroend

!macro customInstall
  !insertmacro log "finished"
!macroend
