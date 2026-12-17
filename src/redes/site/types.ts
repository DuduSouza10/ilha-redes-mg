/** Base própria, Franquia ou SC (centro de triagem: não tem RM e quem responde é o gerente) */
export type Tipo = "Base" | "Franquia" | "SC" | "PA" | "DC";
export const TIPOS: Tipo[] = ["Base", "Franquia", "SC", "PA", "DC"];
export type Base = {
  id: string;
  nome: string;
  tipo: Tipo;
  lider: string | null;
  supervisor: string | null;
  rm: string | null;
  endereco: string | null;
  cidade: string | null;
  /** partes do endereço (a linha completa fica em endereco) */
  rua?: string | null;
  numero?: string | null;
  bairro?: string | null;
  cep?: string | null;
  criado_em: string;
  atualizado_em: string;
};

export type Perfil = {
  id: string;
  usuario: string;
  nome: string;
  /** Nome do cargo (ex.: "Editor"). */
  cargo: string;
  /** nomes dos cargos visíveis (os padrão ficam ocultos) */
  cargos?: string[];
  cargo_id: string;
  dev: boolean;
  permissoes: Record<string, boolean>;
};

export type CargoRow = {
  id: string;
  chave: string | null;
  nome: string;
  descricao: string | null;
  is_dev: boolean;
  sistema: boolean;
  padrao: boolean;
  ativo: boolean;
  permissoes: Record<string, boolean>;
};

export type UsuarioRow = {
  id: string;
  usuario: string;
  nome: string;
  cargo_id: string;
  ativo: boolean;
  /** conta criada pelo site que ainda espera a aprovação de um Dev */
  pendente: boolean;
  criado_em: string;
  ultimo_acesso: string | null;
  /** cargos extras (além do principal) */
  extras: string[];
};

/** Permissões que cada cargo pode ter. Novos módulos entram aqui. */
export const PERMISSOES: { grupo: string; legenda?: string; dica?: string; itens: { key: string; rotulo: string; desc: string }[] }[] = [
  {
    grupo: "Páginas",
    legenda: "Páginas que pode abrir",
    dica: "Desmarque para esconder a página deste cargo. Usuários, cargos e auditoria são só do Dev.",
    itens: [
      { key: "paginas.bases", rotulo: "Registro de bases", desc: "Ver a lista de bases e franquias" },
      { key: "paginas.relatorios", rotulo: "Relatórios", desc: "Ver os relatórios de preenchimento do cadastro" },
      { key: "paginas.indicadores", rotulo: "Indicadores · SLA", desc: "Ver o SLA das bases, RMs e supervisores" },
      { key: "paginas.semmov", rotulo: "Indicadores · Sem Movimentação", desc: "Ver os pacotes parados por base, RM e supervisor" },
      { key: "paginas.entregas", rotulo: "Indicadores · Entregas", desc: "Ver as entregas das bases e franquias" },
      { key: "paginas.backlog", rotulo: "Indicadores · Backlog Geral", desc: "Ver os pacotes retidos nas bases e franquias" },
      { key: "paginas.backlog_tiktok", rotulo: "Indicadores · Backlog TikTok", desc: "Ver os pacotes de pedidos do TikTok retidos nas bases e franquias" },
      { key: "paginas.c2c", rotulo: "Indicadores · C2C", desc: "Ver os pedidos C2C (de pessoa para pessoa) recebidos nas bases e franquias" },
      { key: "paginas.analises_5cd", rotulo: "Análises · 5CD", desc: "Importar a planilha do 5CD e ver a análise e os relatórios (os dados ficam só no navegador de quem importou)" },
      { key: "paginas.analises_3cd", rotulo: "Análises · 3CD", desc: "Importar a planilha do 3CD e ver a análise e os relatórios (os dados ficam só no navegador de quem importou)" },
      { key: "paginas.dyis", rotulo: "JetPeeky", desc: "Ver a página do JetPeeky (o app da ilha no topo da tela) e baixar a versão mais nova" },
      { key: "paginas.problematicos", rotulo: "Indicadores · Pacotes Problemáticos", desc: "Ver os pacotes problemáticos registrados pelas bases e franquias (todos os tipos, avaria e extravio)" },
      { key: "paginas.sacas", rotulo: "Indicadores · Controle de Sacas", desc: "Ver as sacas ecológicas e caixas retornáveis paradas nas unidades (em alerta e excedidas)" },
      { key: "paginas.motoristas", rotulo: "Indicadores · Eficiência de Motoristas", desc: "Ver os motoristas de cada base: pedidos que saíram para entrega, entregues, em aberto, tempo em rota e entregas por hora" },
      { key: "paginas.vol_indicador", rotulo: "Indicadores · Volumetria", desc: "Ver o resultado de hoje da Previsão de Volumetria (DCs, previsão por base e imagens para baixar)" },
      { key: "paginas.coletas", rotulo: "Indicadores · Monitoramento de coletas", desc: "Ver os pedidos dropoff e pickup que ficaram sem coleta" },
      { key: "paginas.rastreio", rotulo: "Indicadores · Status do Pacote", desc: "Consultar onde estão os pacotes pelos IDs (cada pessoa vê só o que consultou)" },
      { key: "paginas.mapa", rotulo: "Mapa", desc: "Ver o mapa das unidades de MG (Google Maps) dentro do site" },
      { key: "paginas.volumetria", rotulo: "Volumetria", desc: "Usar a Previsão de Volumetria (viagens, consolidado, volumetria dos DCs e previsão)" },
    ],
  },
  {
    grupo: "Registro de bases",
    itens: [
      { key: "bases.criar", rotulo: "Cadastrar bases", desc: "Criar novas bases e franquias" },
      { key: "bases.editar", rotulo: "Editar bases", desc: "Alterar e preencher os dados das bases existentes (importar planilha exige também Cadastrar bases)" },
      { key: "bases.excluir", rotulo: "Excluir bases", desc: "Remover bases do registro" },
      { key: "bases.exportar", rotulo: "Exportar para Excel", desc: "Baixar a lista de bases em planilha (.xlsx)" },
    ],
  },
  {
    grupo: "Indicadores",
    itens: [
      { key: "indicadores.atualizar", rotulo: "Atualizar indicadores pelo JMS", desc: "Usar o botão Atualizar e ligar a extensão Coletor JMS neste navegador." },
      { key: "bot.enviar", rotulo: "Enviar no Feishu pelo bot", desc: "Mandar o dashboard de um indicador, do jeito que está na tela, para um grupo do Feishu. Os grupos são cadastrados pelo Dev no módulo Bot." },
    ],
  },
];

export type Evento = {
  id: number;
  criado_em: string;
  categoria: "acesso" | "usuario" | "cargo" | "base";
  acao: string;
  ator_id?: string | null;
  ator_login: string | null;
  ator_nome: string | null;
  alvo_id?: string | null;
  alvo_nome: string | null;
  detalhes: {
    ip?: string | null;
    navegador?: string | null;
    usuario_existe?: boolean;
    alteracoes?: Record<string, { de: unknown; para: unknown }>;
    permissoes?: Record<string, boolean>;
    dados?: Record<string, unknown>;
  };
  nova?: boolean;
};

export type Historico = {
  id: number;
  tabela: string;
  registro_id: string | null;
  registro_nome: string | null;
  acao: "INSERT" | "UPDATE" | "DELETE";
  alteracoes: Record<string, { de: string | null; para: string | null }> | null;
  dados_antes: Record<string, string | null> | null;
  dados_depois: Record<string, string | null> | null;
  usuario_id: string | null;
  usuario_login: string | null;
  usuario_nome: string | null;
  criado_em: string;
};

// Campos que podem ficar em branco e ser preenchidos por quem acessa.
export const CAMPOS = ["lider", "supervisor", "rm", "cidade", "endereco"] as const;
export type CampoKey = (typeof CAMPOS)[number];

/** campos que cada tipo precisa ter preenchidos (SC não tem RM) */
export const camposDe = (tipo: Tipo | string | null | undefined): readonly CampoKey[] => (tipo === "SC" ? CAMPOS.filter((c) => c !== "rm") : CAMPOS);
export const pedeCampo = (tipo: Tipo | string | null | undefined, c: CampoKey) => !(tipo === "SC" && c === "rm");
/** nome do campo para o tipo (no SC, o supervisor é o gerente) */
export const rotuloCampo = (c: string, tipo?: Tipo | string | null) => (tipo === "SC" && c === "supervisor" ? "Gerente" : ROTULOS[c] ?? c);

export const ROTULOS: Record<string, string> = {
  nome: "Nome da base",
  tipo: "Tipo",
  lider: "Líder",
  supervisor: "Supervisor",
  rm: "RM",
  cidade: "Cidade",
  endereco: "Endereço",
  rua: "Rua/Avenida",
  numero: "Número",
  bairro: "Bairro",
  cep: "CEP",
};

/** páginas do site e a permissão que libera cada uma */
export const PAGINAS: { href: string; perm: string }[] = [
  { href: "/bases", perm: "paginas.bases" },
  { href: "/relatorios", perm: "paginas.relatorios" },
  { href: "/indicadores/sem-movimentacao", perm: "paginas.semmov" },
  { href: "/indicadores/entregas", perm: "paginas.entregas" },
  { href: "/indicadores/backlog-tiktok", perm: "paginas.backlog_tiktok" },
  { href: "/indicadores/c2c", perm: "paginas.c2c" },
  { href: "/indicadores/volumetria", perm: "paginas.vol_indicador" },
  { href: "/indicadores/problematicos", perm: "paginas.problematicos" },
  { href: "/indicadores/backlog", perm: "paginas.backlog" },
  { href: "/indicadores/coletas", perm: "paginas.coletas" },
  { href: "/indicadores/sacas", perm: "paginas.sacas" },
  { href: "/indicadores/motoristas", perm: "paginas.motoristas" },
  { href: "/indicadores/rastreio", perm: "paginas.rastreio" },
  { href: "/indicadores", perm: "paginas.indicadores" },
  { href: "/volumetria", perm: "paginas.volumetria" },
  { href: "/jetpeeky", perm: "paginas.dyis" },
  { href: "/mapa", perm: "paginas.mapa" },
  { href: "/analises/5cd", perm: "paginas.analises_5cd" },
  { href: "/analises/3cd", perm: "paginas.analises_3cd" },
];
