!macro NSIS_HOOK_PREINSTALL
  ; Preserve existing user data ($INSTDIR\data) across installs and updates.
  ${If} ${FileExists} "$INSTDIR\data\*.*"
    DetailPrint "Preserving existing user data in $INSTDIR\data"
  ${EndIf}
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ; Always remove temporary updater staging files on non-update uninstall.
  ${If} $UpdateMode <> 1
    ${If} ${FileExists} "$INSTDIR\updates\*.*"
      RMDir /r "$INSTDIR\updates"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\updates"
      RMDir /r "$INSTDIR\updates"
    ${EndIf}
  ${EndIf}

  ; Preserve $INSTDIR\data on updates; on uninstall, prompt unless running silently.
  ${If} $UpdateMode <> 1
  ${AndIf} ${FileExists} "$INSTDIR\data\*.*"
    ${If} ${Silent}
      ${If} $DeleteAppDataCheckboxState = 1
        RMDir /r "$INSTDIR\data"
        RMDir "$INSTDIR"
      ${EndIf}
    ${Else}
      MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "Remove saved settings, route progress, screenshots, and logs in:$\r$\n$INSTDIR\data?" /SD IDNO IDNO _brs_keep_data
        RMDir /r "$INSTDIR\data"
        RMDir "$INSTDIR"
      _brs_keep_data:
    ${EndIf}
  ${EndIf}
!macroend
