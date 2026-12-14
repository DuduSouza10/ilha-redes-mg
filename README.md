# Ilha Redes MG

App do Windows que deixa uma "ilha" fixa no topo da tela com os indicadores do
[Redes MG](https://redes-mg.vercel.app): SLA atual, sem movimentação, entregas,
backlog e coletas, com rankings por base, RM e supervisor, status do pacote,
lembretes e alertas. Feito com [Tauri 2](https://tauri.app).

## Como funciona

- **Login:** a pessoa entra com o mesmo usuário e senha do site (função `entrar`
  do schema `dados_mg`). A sessão fica no Gerenciador de Credenciais do Windows.
- **Permissões:** cada indicador usa a mesma permissão da página dele no site
  (`paginas.indicadores`, `paginas.semmov`, `paginas.entregas`, `paginas.backlog`,
  `paginas.coletas`, `paginas.rastreio`). Quem garante é o RLS do Supabase; a ilha
  só esconde o que o cargo não vê.
- **Contas iguais às do site:** `src/redes/site/` são cópias dos arquivos de
  `lib/` do repositório `dados-redes-mg`. Quando a conta de um indicador mudar no
  site, copie o arquivo de novo para cá.
- **Atualização automática:** a ilha consulta
  `releases/latest/download/latest.json` deste repositório ao abrir e a cada 4 horas.
  Quando acha uma versão nova, mostra "Nova versão" na ilha; a pessoa clica e ela
  baixa, instala e reabre.

## Lançar uma versão (e testar a atualização)

1. Escreva o que mudou em `NOVIDADES.md` (aparece na ilha).
2. `npm run versao 0.2.0`
3. `git commit -am "v0.2.0" && git push`

(Também dá para lançar pelo botão **Run workflow** na aba Actions.)

O GitHub Actions gera o instalador e publica o Release em uns 15 minutos.
Quem já tem a ilha instalada recebe o aviso sozinho.

### Segredos do GitHub (uma vez só)

Em **Settings › Secrets and variables › Actions**, crie:

| Nome | Valor |
| --- | --- |
| `TAURI_SIGNING_PRIVATE_KEY` | o conteúdo inteiro do arquivo `ilha-redes-mg.key` |
| `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` | deixe vazio (a chave não tem senha) |

A chave assina as atualizações: a ilha só instala pacotes assinados por ela.
Guarde o arquivo em lugar seguro e **nunca** o coloque no repositório. Se perder a
chave, gere outra (`npx tauri signer generate`), troque o `pubkey` em
`src-tauri/tauri.conf.json` e reinstale a ilha nos computadores.

## Rodar no seu computador (opcional)

Precisa de Node 22, Rust e do "Desenvolvimento para desktop com C++" do Visual Studio Build Tools.

```
npm install
npm run tauri dev      # abre a ilha em modo de desenvolvimento
npm run tauri build    # gera o instalador em src-tauri/target/release/bundle/nsis
```

## Atalhos

- Clique na ilha ou **Ctrl + Shift + Espaço** para perguntar (dá para trocar na configuração).
- **Esc** recolhe. **Alt + ←** volta para a tela anterior do painel.
- O ícone perto do relógio do Windows abre o painel, a configuração, verifica atualizações e sai da conta.

Developed by: Eduardo Rodrigues
