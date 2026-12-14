; Textos e aparência do instalador da Ilha Redes MG.
; Este arquivo é incluído pelo Tauri antes das páginas do instalador, por isso os
; !define abaixo personalizam as telas de boas-vindas e de conclusão.

!define MUI_WELCOMEPAGE_TITLE "Bem-vindo à Ilha Redes MG"
!define MUI_WELCOMEPAGE_TEXT "Os indicadores do Redes MG no topo da sua tela: SLA, sem movimentação, entregas, backlog e coletas, do jeito que o seu cargo vê no site.$\r$\n$\r$\nA instalação leva menos de um minuto e não precisa de administrador.$\r$\n$\r$\nClique em Avançar para continuar."
!define MUI_ABORTWARNING
!define MUI_ABORTWARNING_TEXT "Quer mesmo cancelar a instalação da Ilha Redes MG?"

!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_FINISHPAGE_TITLE "Tudo pronto!"
  !define MUI_FINISHPAGE_TEXT "A Ilha Redes MG foi instalada.$\r$\n$\r$\nNa primeira abertura, entre com o mesmo usuário e senha do site do Redes. A ilha aparece no topo da tela e o ícone dela fica perto do relógio do Windows."
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir a Ilha Redes MG agora"
!macroend
