!macro NSIS_HOOK_POSTINSTALL
  FileOpen $0 "$INSTDIR\Uninstall-Quizard.bat" w
  IfErrors uninstallHelperOpenFailed
  FileWrite $0 "@echo off$\r$\n"
  FileWrite $0 "$\"%~dp0uninstall.exe$\" %*$\r$\n"
  FileWrite $0 "exit /b %errorlevel%$\r$\n"
  IfErrors uninstallHelperWriteFailed
  FileClose $0
  Goto uninstallHelperDone

  uninstallHelperOpenFailed:
    MessageBox MB_ICONEXCLAMATION|MB_OK "Could not create the Quizard uninstall helper."
    Goto uninstallHelperDone

  uninstallHelperWriteFailed:
    FileClose $0
    Delete "$INSTDIR\Uninstall-Quizard.bat"
    MessageBox MB_ICONEXCLAMATION|MB_OK "Could not write the Quizard uninstall helper."

  uninstallHelperDone:
!macroend
