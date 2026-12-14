; Textos e aparência do instalador do DYIS - MG.
; Este arquivo é incluído pelo Tauri antes das páginas do instalador, por isso os
; !define abaixo personalizam as telas de boas-vindas e de conclusão.

!define MUI_WELCOMEPAGE_TITLE "Bem-vindo ao DYIS - MG"
!define MUI_WELCOMEPAGE_TEXT "Os indicadores do Redes MG no topo da sua tela: SLA, sem movimentação, entregas, backlog e coletas, do jeito que o seu cargo vê no site.$\r$\n$\r$\nA instalação leva menos de um minuto e não precisa de administrador.$\r$\n$\r$\nClique em Avançar para continuar."
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "Quer mesmo cancelar a instalação do DYIS - MG?"

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TITLE "Tudo pronto!"
  !define MUI_FINISHPAGE_TEXT "O DYIS - MG foi instalado.$\r$\n$\r$\nNa primeira abertura, entre com o mesmo usuário e senha do site do Redes. Ele aparece no topo da tela e o ícone fica perto do relógio do Windows."
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir o DYIS - MG agora"
!macroend

; ao desinstalar, devolve os balões de notificação que a ilha escondeu
!macro NSIS_HOOK_PREUNINSTALL
  StrCpy $R1 0
  ilha_baloes_loop:
    EnumRegValue $R2 HKCU "Software\IlhaRedesMG\Baloes" $R1
    StrCmp $R2 "" ilha_baloes_fim
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Notifications\Settings\$R2" "ShowBanner"
    IntOp $R1 $R1 + 1
    Goto ilha_baloes_loop
  ilha_baloes_fim:
  DeleteRegKey HKCU "Software\IlhaRedesMG"
!macroend

; O app se chamava "Ilha Redes MG". Ao instalar com o nome novo, remove a instalação antiga
; (atalhos, pasta e registro) para não ficarem dois, e leva junto o "abrir com o Windows".
!macro NSIS_HOOK_PREINSTALL
  Push $R0
  Push $R1
  Push $R2
  ; lido antes de desinstalar a versão antiga, caso o desinstalador apague
  ReadRegStr $R2 HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ilha Redes MG"
  ReadRegStr $R0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ilha Redes MG" "InstallLocation"
  StrCmp $R0 "" dyis_antiga_fim
  StrCpy $R1 $R0 1
  StrCmp $R1 '"' 0 +2
  StrCpy $R0 $R0 -1 1
  StrCmp $R0 "" dyis_antiga_fim
  nsExec::Exec 'taskkill /F /IM ilha-redes-mg.exe'
  Pop $R1
  IfFileExists "$R0\uninstall.exe" 0 +4
    ExecWait '"$R0\uninstall.exe" /S _?=$R0'
    Delete "$R0\uninstall.exe"
    RMDir "$R0"
  DeleteRegKey HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ilha Redes MG"
  dyis_antiga_fim:
  ; abrir com o Windows: se estava ligado no nome antigo, liga no novo
  StrCmp $R2 "" dyis_run_fim
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "Ilha Redes MG"
    WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${PRODUCTNAME}" '"$INSTDIR\${MAINBINARYNAME}.exe" --autostart'
  dyis_run_fim:
  Pop $R2
  Pop $R1
  Pop $R0
!macroend
