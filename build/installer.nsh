!include LogicLib.nsh
!include nsDialogs.nsh

; Localized strings (LCIDs match electron-builder's NSIS languages)
LangString TV_OPEN_WITH 2052 "用 tiny-viewer 打开"
LangString TV_OPEN_WITH 1033 "Open with tiny-viewer"
LangString TV_MD_FILE_TYPE 2052 "Markdown 文档"
LangString TV_MD_FILE_TYPE 1033 "Markdown Document"
LangString TV_APP_DESCRIPTION 2052 "tiny-viewer：Markdown 阅读与编辑器"
LangString TV_APP_DESCRIPTION 1033 "tiny-viewer: Markdown reader and editor"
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

; 将文件类型处理器与右键动词注册到指定注册表上下文（SHCTX 或 HKCU）。
!macro TVRegisterHandler REGCTX
  WriteRegStr ${REGCTX} "Software\Classes\tiny-viewer.md" "" "$(TV_MD_FILE_TYPE)"
  WriteRegStr ${REGCTX} "Software\Classes\tiny-viewer.md\DefaultIcon" "" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr ${REGCTX} "Software\Classes\tiny-viewer.md\shell" "" "open"
  WriteRegStr ${REGCTX} "Software\Classes\tiny-viewer.md\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'

  ; 让应用出现在“打开方式”和默认应用列表中。
  WriteRegNone ${REGCTX} "Software\Classes\.md\OpenWithProgids" "tiny-viewer.md"
  WriteRegStr ${REGCTX} "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}" "FriendlyAppName" "tiny-viewer"
  WriteRegStr ${REGCTX} "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}\shell\open\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
  WriteRegStr ${REGCTX} "Software\tiny-viewer\Capabilities" "ApplicationName" "tiny-viewer"
  WriteRegStr ${REGCTX} "Software\tiny-viewer\Capabilities" "ApplicationDescription" "$(TV_APP_DESCRIPTION)"
  WriteRegStr ${REGCTX} "Software\tiny-viewer\Capabilities\FileAssociations" ".md" "tiny-viewer.md"
  WriteRegStr ${REGCTX} "Software\RegisteredApplications" "tiny-viewer" "Software\tiny-viewer\Capabilities"

  ; 注册静态右键动词（Windows 11 经典菜单/“显示更多选项”）。
  WriteRegStr ${REGCTX} "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer" "" "$(TV_OPEN_WITH)"
  WriteRegStr ${REGCTX} "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer" "Icon" "$INSTDIR\${APP_EXECUTABLE_FILENAME},0"
  WriteRegStr ${REGCTX} "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer\command" "" '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" "%1"'
!macroend

; 备份指定注册表上下文中原有的 .md 默认关联（仅首次且不是本应用时）。
!macro TVWriteMdBackup REGCTX
  ReadRegStr $0 ${REGCTX} "Software\Classes\.md" ""
  ReadRegStr $1 ${REGCTX} "Software\tiny-viewer\Backup" "HasMdAssociation"
  ${If} $0 != "tiny-viewer.md"
  ${AndIf} $1 == ""
    ${If} $0 != ""
      WriteRegStr ${REGCTX} "Software\tiny-viewer\Backup" "MdAssociation" "$0"
      WriteRegStr ${REGCTX} "Software\tiny-viewer\Backup" "HasMdAssociation" "1"
    ${Else}
      WriteRegStr ${REGCTX} "Software\tiny-viewer\Backup" "HasMdAssociation" "0"
    ${EndIf}
  ${EndIf}
!macroend

; 从指定注册表上下文移除本应用创建的关联、处理器与备份，并恢复原有默认值。
!macro TVUnregister REGCTX
  DeleteRegKey ${REGCTX} "Software\Classes\SystemFileAssociations\.md\shell\tiny-viewer"
  DeleteRegValue ${REGCTX} "Software\Classes\.md\OpenWithProgids" "tiny-viewer.md"

  ReadRegStr $0 ${REGCTX} "Software\Classes\.md" ""
  ${If} $0 == "tiny-viewer.md"
    ReadRegStr $1 ${REGCTX} "Software\tiny-viewer\Backup" "HasMdAssociation"
    ${If} $1 == "1"
      ReadRegStr $2 ${REGCTX} "Software\tiny-viewer\Backup" "MdAssociation"
      WriteRegStr ${REGCTX} "Software\Classes\.md" "" "$2"
    ${Else}
      DeleteRegValue ${REGCTX} "Software\Classes\.md" ""
    ${EndIf}
  ${EndIf}

  DeleteRegKey ${REGCTX} "Software\Classes\tiny-viewer.md"
  DeleteRegKey ${REGCTX} "Software\Classes\Applications\${APP_EXECUTABLE_FILENAME}"
  DeleteRegValue ${REGCTX} "Software\RegisteredApplications" "tiny-viewer"
  DeleteRegKey ${REGCTX} "Software\tiny-viewer\Capabilities"
  DeleteRegKey ${REGCTX} "Software\tiny-viewer\Backup"
  DeleteRegKey /ifempty ${REGCTX} "Software\tiny-viewer"
!macroend

!macro customInstall
  ; 安装已开始，清理提权时临时保存的语言记录。
  DeleteRegValue HKCU "Software\tiny-viewer\Installer" "Language"
  DeleteRegKey /ifempty HKCU "Software\tiny-viewer\Installer"

  ; 写入 SHCTX（当前用户安装对应当前用户，所有用户安装对应机器级上下文）。
  !insertmacro TVRegisterHandler SHCTX
  !insertmacro TVWriteMdBackup SHCTX
  WriteRegStr SHCTX "Software\Classes\.md" "" "tiny-viewer.md"

  ; 所有用户安装还需覆盖当前用户的 HKCU\Software\Classes\.md，
  ; 否则用户级旧关联会在 HKCR 合并视图里遮蔽机器级写入。
  ${If} $installMode == "all"
    !insertmacro TVRegisterHandler HKCU
    !insertmacro TVWriteMdBackup HKCU
    WriteRegStr HKCU "Software\Classes\.md" "" "tiny-viewer.md"
  ${EndIf}

  ; 通知资源管理器刷新关联与右键菜单。
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)'
!macroend

!macro customUnInstall
  ; 移除右键动词、处理器并恢复原有关联。
  !insertmacro TVUnregister SHCTX
  ${If} $installMode == "all"
    !insertmacro TVUnregister HKCU
  ${EndIf}
  DeleteRegKey HKCU "Software\tiny-viewer\Installer"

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

  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x1000, i 0, i 0)'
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
