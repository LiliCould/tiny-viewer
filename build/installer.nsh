!include LogicLib.nsh
!include nsDialogs.nsh

; Localized strings (LCIDs match electron-builder's NSIS languages)
LangString TV_OPEN_WITH 2052 "用 tiny-viewer 打开"
LangString TV_OPEN_WITH 1033 "Open with tiny-viewer"
LangString TV_MD_FILE_TYPE 2052 "Markdown 文档"
LangString TV_MD_FILE_TYPE 1033 "Markdown Document"
LangString TV_UNINSTALL_TITLE 2052 "卸载 tiny-viewer"
LangString TV_UNINSTALL_TITLE 1033 "Uninstall tiny-viewer"
LangString TV_UNINSTALL_SUBTITLE 2052 "确认卸载"
LangString TV_UNINSTALL_SUBTITLE 1033 "Confirm uninstall"
LangString TV_UNINSTALL_DESCRIPTION 2052 "将从计算机中移除 tiny-viewer。"
LangString TV_UNINSTALL_DESCRIPTION 1033 "tiny-viewer will be removed from your computer."
LangString TV_UNINSTALL_DELETE_DATA 2052 "同时删除用户数据（设置、项目记忆、恢复草稿）"
LangString TV_UNINSTALL_DELETE_DATA 1033 "Also delete user data (settings, project history, recovery drafts)"
LangString TV_UNINSTALL_DELETE_DATA_HINT 2052 "勾选后卸载更干净，但会永久删除未保存的恢复草稿与设置；取消勾选将保留这些数据。"
LangString TV_UNINSTALL_DELETE_DATA_HINT 1033 "Checked removes settings and any unsaved recovery drafts; uncheck to keep them."

!ifdef BUILD_UNINSTALLER
  Var TVDeleteUserData
  Var TVUnWelcomeDialog
  Var TVUnWelcomeLabel
  Var TVDeleteDataCheckbox
  Var TVCheckboxState
!endif

!ifndef BUILD_UNINSTALLER
  ; 选择“所有用户”触发 UAC 提权重启时，避免再次弹出语言选择框。
  !define MUI_LANGDLL_REGISTRY_ROOT "HKCU"
  !define MUI_LANGDLL_REGISTRY_KEY "Software\tiny-viewer\Installer"
  !define MUI_LANGDLL_REGISTRY_VALUENAME "Language"

  !macro preInit
    ; 每次新的安装尝试先清理上次可能残留的语言记录，确保仍显示语言选择。
    ${IfNot} ${UAC_IsInnerInstance}
      DeleteRegValue HKCU "Software\tiny-viewer\Installer" "Language"
    ${EndIf}
  !macroend

  !macro customInstallMode
    ; 提权前保存当前已选语言，供管理员内层实例复用。
    WriteRegStr HKCU "Software\tiny-viewer\Installer" "Language" "$LANGUAGE"
  !macroend
!endif

!macro customInstall
  ; 安装已开始，清理提权时临时保存的语言记录。
  DeleteRegValue HKCU "Software\tiny-viewer\Installer" "Language"
  DeleteRegKey /ifempty HKCU "Software\tiny-viewer\Installer"

  ; 备份原有 .md 默认关联（仅在尚未备份且当前不是本应用时）
  ReadRegStr $0 SHCTX "Software\Classes\.md" ""
  ReadRegStr $1 SHCTX "Software\tiny-viewer\Backup" "HasMdAssociation"
  ${If} $0 != "tiny-viewer.md"
  ${AndIf} $1 == ""
    ${If} $0 != ""
      WriteRegStr SHCTX "Software\tiny-viewer\Backup" "MdAssociation" "$0"
      WriteRegStr SHCTX "Software\tiny-viewer\Backup" "HasMdAssociation" "1"
    ${Else}
      WriteRegStr SHCTX "Software\tiny-viewer\Backup" "HasMdAssociation" "0"
    ${EndIf}
  ${EndIf}

  ; 注册 ProgID
  WriteRegStr SHCTX "Software\Classes\tiny-viewer.md" "" "$(TV_MD_FILE_TYPE)"
  WriteRegStr SHCTX "Software\Classes\tiny-viewer.md\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\Classes\tiny-viewer.md\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

  ; 设置 .md 默认关联
  WriteRegStr SHCTX "Software\Classes\.md" "" "tiny-viewer.md"

  ; 注册静态右键动词
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer" "" "$(TV_OPEN_WITH)"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

!macro customUnInstall
  ; 移除右键动词
  DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer"

  ; 若当前默认关联仍是本应用，则恢复原有关联或清理空值
  ReadRegStr $0 SHCTX "Software\Classes\.md" ""
  ${If} $0 == "tiny-viewer.md"
    ReadRegStr $1 SHCTX "Software\tiny-viewer\Backup" "HasMdAssociation"
    ${If} $1 == "1"
      ReadRegStr $2 SHCTX "Software\tiny-viewer\Backup" "MdAssociation"
      WriteRegStr SHCTX "Software\Classes\.md" "" "$2"
    ${Else}
      DeleteRegValue SHCTX "Software\Classes\.md" ""
    ${EndIf}
  ${EndIf}

  ; 清理本应用创建的程序标识与备份
  DeleteRegKey SHCTX "Software\Classes\tiny-viewer.md"
  DeleteRegKey SHCTX "Software\tiny-viewer\Backup"
  DeleteRegKey /ifempty SHCTX "Software\tiny-viewer"

  ; 卸载页默认勾选删除用户数据；静默卸载未设置变量时同样按默认删除
  ${If} $TVDeleteUserData != "0"
    ${If} $installMode == "all"
      SetShellVarContext current
    ${EndIf}
    RMDir /r "$APPDATA\${APP_FILENAME}"
    !ifdef APP_PRODUCT_FILENAME
      RMDir /r "$APPDATA\${APP_PRODUCT_FILENAME}"
    !endif
    !ifdef APP_PACKAGE_NAME
      RMDir /r "$APPDATA\${APP_PACKAGE_NAME}"
    !endif
    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  ${EndIf}
!macroend

!macro customUnWelcomePage
  Function un.TVUnWelcomeCreate
    !insertmacro MUI_HEADER_TEXT "$(TV_UNINSTALL_TITLE)" "$(TV_UNINSTALL_SUBTITLE)"
    nsDialogs::Create 1018
    Pop $TVUnWelcomeDialog
    ${If} $TVUnWelcomeDialog == error
      Abort
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 24u "$(TV_UNINSTALL_DESCRIPTION)"
    Pop $TVUnWelcomeLabel
    ${NSD_CreateLabel} 0 32u 100% 48u "$(TV_UNINSTALL_DELETE_DATA_HINT)"
    Pop $TVUnWelcomeLabel
    ${NSD_CreateCheckbox} 0 88u 100% 16u "$(TV_UNINSTALL_DELETE_DATA)"
    Pop $TVDeleteDataCheckbox
    ${NSD_Check} $TVDeleteDataCheckbox
    nsDialogs::Show
  FunctionEnd

  Function un.TVUnWelcomeLeave
    ${NSD_GetState} $TVDeleteDataCheckbox $TVCheckboxState
    ${If} $TVCheckboxState == 1
      StrCpy $TVDeleteUserData "1"
    ${Else}
      StrCpy $TVDeleteUserData "0"
    ${EndIf}
  FunctionEnd

  UninstPage custom un.TVUnWelcomeCreate un.TVUnWelcomeLeave
!macroend
