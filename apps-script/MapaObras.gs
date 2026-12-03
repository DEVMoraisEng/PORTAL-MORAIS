/*************************************************************************
 * MapaObras.gs · PORTAL-MORAIS — 28/09/2026 (mo3 em 16/10/2026)
 * -----------------------------------------------------------------------
 * Vai nos TRÊS projetos (PORTAL-LEITURA, PORTAL-ESCRITA e PORTAL-ATIVIDADES),
 * IGUAL nos três. Atende o MAPA DE OBRAS (repositório OBRAS-GERAL), que usa o
 * MESMO login do portal (mesmo endereço devmoraiseng.github.io → mesma sessão).
 *
 * AÇÕES (roteadas pelo Melhorias.gs → moRotear_):
 *   mapaBoot       quem pode editar / medir / conferir + opções das colunas
 *   mapaDocUpdate  grava um dos 6 campos do quadro STATUS DA OBRA (DOCUMENTOS)
 *   medLista       medições da semana do setor (Supabase obra_medicoes)
 *   medSalvar      grava a medição de uma obra na semana
 *   mapaVendaUpdate  processo de ENTREGA de uma casa (BANCO DE DADOS VENDAS) —
 *                  mo3: com os CONTADORES da casa apta e dos reparos (ver abaixo)
 *   vistoriaDados  (mo3) cliente/CPF/telefone da casa para o formulário de vistoria
 *   vistoriaEnviar (mo3) recebe um PDF da vistoria e anexa na linha da casa
 *   vistoriaArquivos (mo3) PDFs da vistoria já anexados (links novos do Notion)
 *   obraEndValidar (mo3) ADM confirma o alerta "endereço alterado" da obra
 *   atvOutraAbrir  (mo3) abre, na aba Atividades, uma atividade de Obras/Vendas/
 *                  Documentos — quem é RESPONSÁVEL dela edita mesmo sem acesso
 *                  à aba de origem
 *   atvOutraGravar (mo3) grava o que foi mudado nessa atividade
 *   ocLista        (mo13, 16/11) CONFERÊNCIA DE COMPRAS — OCs dos fornecedores que só
 *                  são pagos depois do SIM do engenheiro (tabela oc_conferencia do
 *                  Supabase, alimentada pelo robô ocs do servidor)
 *   orcCatalogo    (mo14, 16/11) catálogo do Mais Controle (insumos + composições, bases Própria e
 *                  Condomínio) lido pelo robô do servidor nas tabelas mc_* do Supabase — a aba
 *                  "3D e Orçamento" da obra busca, troca e precifica as linhas com ele
 *   orcPreviaLer   (mo14) a planilha prévia do orçamento salva da obra (tabela orc_previas)
 *   orcPreviaSalvar (mo14) grava a planilha prévia (quem tem acesso OBRAS ou DOCUMENTOS, ou ADM)
 *   orcEnviarMC    (mo16/mo17, 17/11) "Enviar ao Mais Controle" de UM item (orçamento ou um contrato): TRAVA esse item e deixa o pedido "NA FILA" em
 *                  orc_previas.envio; o robô do servidor (orcamento-mc) faz o resto e escreve o andamento ali
 *   orcSyncLerAgora (mo22, 01/12) obra sincronizada com o MC: pede ao robô do servidor para reler o MC já na próxima
 *                  rodada (até 2 min), sem esperar os 10 min (zera envio.sync.mc_lido_em e grava envio.sync.ler_agora)
 *   orcEnvioDesbloquear (mo16/mo17) destrava o envio de um item — com a SENHA DA PAULA ou do FELIPE (mo19, 30/11; logins
 *                  no LOGINS; Propriedade ORC_DESBLOQUEIO_LOGIN, separada por vírgula, se precisar fixar quais), 5 erros = bloqueia por um tempo
 *   ocSolicitacoes (mo18, 19/11) SOLICITAÇÕES SEM OC — solicitações de compra com item de Bancada,
 *                  Janela, Calhas/Rufos ou Portão que ainda não viraram OC (tabela oc_solicitacao,
 *                  alimentada pelo robô ocs; supabase/oc_solicitacao.sql)
 *   ocResponder    (mo13) grava SERVIÇO FINALIZADO? = SIM / NÃO de uma OC; com SIM,
 *                  pede ao servidor para rodar o robô na hora (FILA DO ROBÔ, se a
 *                  Propriedade DB_FILA_ROBO existir neste projeto; senão ele roda no
 *                  horário dele)
 *
 * ===================== mo3 — VISTORIAS DE ENTREGA =====================
 * CASA APTA P/ VISTORIA (atividade VISTORIA PRÉVIA)
 *   - o contador começa na DATA EM QUE A ATIVIDADE FOI CRIADA (prazo 7 dias);
 *   - engenheiro marca SIM  → o contador TRAVA e espera a conferência;
 *   - CONFERÊNCIA DA CONCLUSÃO (só Caio + ADM):
 *        CONFERIDO OK                → sai da lista / atividade concluída
 *        NECESSITA DE INTERVENÇÕES   → casa apta volta para EXECUTANDO REPAROS
 *                                       e o contador volta a contar (somando)
 *   - OBS. CONFERÊNCIA: o que ficou pendente (texto com várias linhas).
 * REPAROS DA PRÉ-VISTORIA (atividade REPAROS VISTORIA)
 *   - o contador começa na DATA DA PRÉ-VISTORIA (prazo 15 dias);
 *   - engenheiro marca SIM → o contador trava; a casa NÃO sai da lista;
 *   - só sai quando ENTREGOU A CASA = SIM;
 *   - ENTREGOU = NÃO ENTREGUE - NOVAS OBSERVAÇÕES → reparos volta para
 *        EXECUTANDO REPAROS e começa um PERÍODO NOVO (zera e conta de novo);
 *   - ENTREGOU = NÃO ENTREGUE - FALTOU CORREÇÕES → reparos volta para
 *        EXECUTANDO REPAROS e o contador CONTINUA de onde estava.
 * O estado dos dois contadores fica na coluna CONTADOR VISTORIA (PORTAL), em
 * texto, na própria linha da casa — o mapa (e o celular sem internet) faz a
 * mesma conta a partir dela.
 *
 * COLUNAS NOVAS NO BANCO DE DADOS VENDAS (criadas sozinhas no 1º mapaBoot, ou
 * rode moPrepararVendas pelo menu Executar):
 *   CONFERÊNCIA DA CONCLUSÃO  (seleção: CONFERIDO OK / NECESSITA DE INTERVENÇÕES)
 *   OBS. CONFERÊNCIA          (texto)
 *   CONTADOR VISTORIA (PORTAL)(texto — não editar à mão)
 *   VISTORIA - RELATÓRIO COMPLETO (arquivos)
 *   VISTORIA - POR PRESTADOR      (arquivos — um PDF por prestador)
 *   + opções novas em ENTREGOU A CASA…: NÃO ENTREGUE - NOVAS OBSERVAÇÕES e
 *     NÃO ENTREGUE - FALTOU CORREÇÕES
 *
 * ================ mo3 — ENDEREÇO ALTERADO NA OBRA ================
 * O obraUpdate_ (Código.gs) chama moEnderecoMudou_ quando o título da obra
 * muda. Na hora: DOCUMENTOS, VENDAS, PÓS OBRA e LIGAÇÕES da obra recebem o
 * endereço novo (e o endereço dentro do nome das atividades de vendas e
 * documentos); se a obra já existe no Mais Controle, o nome antigo fica em
 * MC NOME ANTERIOR e o robô de obras renomeia lá. Tudo fica escrito em
 * ENDEREÇO ALTERADO da obra → aparece nos Alertas da aba Obras até o ADM
 * validar (obraEndValidar). Trocou DIRETO NO NOTION? O gatilho moVerificarNotion
 * (10 min, ESCRITA) percebe pela comparação com o último título visto e faz o mesmo.
 *
 * PROPRIEDADES (opcionais): MAPA_OBRAS_REPO (padrão "DEVMoraisEng/OBRAS-GERAL"),
 * MO_CONFERENTES (padrão "CAIO" — nomes/logins separados por vírgula que podem
 * fazer a conferência da conclusão, além do ADM).
 *************************************************************************/

var MO_VERSAO = "2026-12-02 mo23";   // mo23: orcPendenciaResolver (✓ Resolvido nas pendências do envio ao MC) · mo22: envio do orçamento também com modo "ligar" (só liga a sincronização: MC com itens = base) e orcSyncLerAgora (forçar a leitura do MC) · mo21: envio do orçamento com modo (editar | novo) · mo19: o Felipe também desbloqueia o envio ao MC (além da Paula) · mo18: conferência de OC com a data da solicitação + ocSolicitacoes (solicitações de Bancada / Janela / Calhas e rufos / Portão ainda sem OC) · mo17: um envio por item (orçamento e cada contrato) · mo16: Enviar ao Mais Controle (trava o envio; só a senha da Paula desbloqueia) · mo15: catálogo do orçamento lido em páginas (passava de 1.000 linhas) · mo14: orçamento da obra (catálogo do MC + prévia salva) · mo13: conferência de compras (OC) — ocLista / ocResponder ·   // mo12: vistoria na nuvem (quem criou edita de qualquer aparelho) · mo11: estagiários lançam a medição
var MO_EVENTO = "obras_notion_update";            // TEM que bater com o types: do fetch_notion.yml
var MO_JANELA_MS = 2 * 60 * 1000;                  // no máximo 1 build a cada 2 min
var MO_CAMPOS = {
  previsao_inicio_obra: "PREVISÃO DE INÍCIO DE OBRA",
  mestre:               "MESTRE",
  obra_iniciada:        "OBRA INCIADA",             // grafia original do Notion
  data_inicio_obra:     "DATA DE INÍCIO DA OBRA",
  obra_finalizada:      "OBRA FINALIZADA?",
  data_termino_obra:    "DATA DE TÉRMINO DE OBRA"
};
var MO_MEDICAO = ["nao_realizada", "lancada_aguardando", "em_andamento", "finalizada"];
/* chave do mapa → [coluna do VENDAS, tipo, outros nomes aceitos] */
var MO_VENDA = {
  processo_conforme:    ["PROCESSO CONFORME?", "select"],
  casa_apta_vistoria:   ["CASA APTA PARA A VISTORIA", "select"],
  agendou_pre_vistoria: ["AGENDOU PRE VISTORIA?", "select", ["AGENDOU PRÉ VISTORIA?"]],
  data_pre_vistoria:    ["DATA DA PRÉ-VISTORIA", "date", ["DATA DA PRE-VISTORIA"]],
  reparos_pre_vistoria: ["REPAROS PRE VISTORIA REALIZADOS", "select"],
  /* 01/10 o nome foi corrigido no Notion (era ENTEGOU) — aceita os dois */
  entregou_casa:        ["ENTREGOU A CASA E PEGOU TERMO DE ENTREGA?", "select", ["ENTEGOU A CASA E PEGOU TERMO DE ENTREGA?"]],
  conferencia:          ["CONFERÊNCIA DA CONCLUSÃO", "select"],
  obs_conferencia:      ["OBS. CONFERÊNCIA", "rich_text"],
  contador:             ["CONTADOR VISTORIA (PORTAL)", "rich_text"],
  vist_completo:        ["VISTORIA - RELATÓRIO COMPLETO", "files"],
  vist_prestador:       ["VISTORIA - POR PRESTADOR", "files"],
  /* 16/10: telefone do corretor (planilha de vendas, logo depois de CORRETOR) */
  telefone_corretor:    ["TELEFONE CORRETOR", "phone_number"]
};
/* colunas que a tela pode gravar pelo mapaVendaUpdate (as outras são do sistema) */
var MO_VENDA_EDITAVEIS = ["processo_conforme", "casa_apta_vistoria", "agendou_pre_vistoria", "data_pre_vistoria",
                          "reparos_pre_vistoria", "entregou_casa", "conferencia", "obs_conferencia"];
var MO_CONF_OK = "CONFERIDO OK", MO_CONF_NAO = "NECESSITA DE INTERVENÇÕES";
var MO_ENT_NOVAS = "NÃO ENTREGUE - NOVAS OBSERVAÇÕES", MO_ENT_FALTOU = "NÃO ENTREGUE - FALTOU CORREÇÕES";
var MO_EXECUTANDO = "EXECUTANDO REPAROS";
var MO_OPCOES_NOVAS = {
  conferencia:   [MO_CONF_OK, MO_CONF_NAO],
  entregou_casa: [MO_ENT_NOVAS, MO_ENT_FALTOU],
  casa_apta_vistoria: [MO_EXECUTANDO],
  reparos_pre_vistoria: [MO_EXECUTANDO]
};
var MO_PRAZO_APTA = 7, MO_PRAZO_REPAROS = 15;
var MO_TIPO_APTA = "VISTORIA PRÉVIA", MO_TIPO_REPAROS = "REPAROS VISTORIA";

function moRotear_(action, sess, p) {
  switch (action) {
    case "mapaBoot":         return moBoot_(sess, p);
    case "mapaDocUpdate":    return moDocUpdate_(sess, p || {});
    case "medLista":         return moMedLista_(sess, p || {});
    case "medSalvar":        return moMedSalvar_(sess, p || {});
    case "mapaVendaUpdate":  return moVendaUpdate_(sess, p || {});
    case "vistoriaDados":    return moVistoriaDados_(sess, p || {});
    case "vistoriaEnviar":   return moVistoriaEnviar_(sess, p || {});
    case "vistoriaArquivos": return moVistoriaArquivos_(sess, p || {});
    case "obraEndValidar":   return moEndValidar_(sess, p || {});
    case "atvOutraAbrir":    return moOutraAbrir_(sess, p || {});
    case "atvOutraGravar":   return moOutraGravar_(sess, p || {});
    case "mapaRecontarApta": return moRecontarApta_(sess, p || {});
    case "mapaPrepararVendas": return ehAdm_(sess) ? moGarantirColunas_() : { ok: false, erro: "APENAS_ADM" };
    case "obraAtvTexto":     return moAtvTexto_(sess, p || {});
    case "obraAtvAnexo":     return moAtvAnexo_(sess, p || {});
    case "obraAtvArquivos":  return moAtvArquivos_(sess, p || {});
    case "obraAtvTirar":     return moAtvTirar_(sess, p || {});
    case "atvOutraConteudo": return moOutraConteudo_(sess, p || {});
    case "atvOutraCheck":    return moOutraCheck_(sess, p || {});
    case "vistNuvemSalvar":  return moVistNuvemSalvar_(sess, p || {});
    case "vistNuvemLista":   return moVistNuvemLista_(sess, p || {});
    case "vistNuvemAbrir":   return moVistNuvemAbrir_(sess, p || {});
    case "vistNuvemApagar":  return moVistNuvemApagar_(sess, p || {});
    case "ocLista":          return moOcLista_(sess, p || {});
    case "ocResponder":      return moOcResponder_(sess, p || {});
    case "ocSolicitacoes":   return moOcSolicitacoes_(sess, p || {});
    case "orcCatalogo":      return moOrcCatalogo_(sess, p || {});
    case "orcPreviaLer":     return moOrcPreviaLer_(sess, p || {});
    case "orcPreviaSalvar":  return moOrcPreviaSalvar_(sess, p || {});
    case "orcEnviarMC":      return moOrcEnviarMC_(sess, p || {});
    case "orcEnvioDesbloquear": return moOrcDesbloquear_(sess, p || {});
    case "orcSyncLerAgora":  return moOrcSyncLerAgora_(sess, p || {});
    case "orcPendenciaResolver": return moOrcPendenciaResolver_(sess, p || {});
    case "posFeriasLer":     return moPosFeriasLer_(sess);
    case "posFeriasSalvar":  return moPosFeriasSalvar_(sess, p || {});
    case "mapaVersao":       return { ok: true, versao: MO_VERSAO };
    default:                 return null;
  }
}

function moPodeMedir_(sess) { return !ehTestes_(sess) && (temAcesso_(sess, "OBRAS") || temAcesso_(sess, "DOCUMENTOS") || moEhEstagiario_(sess)); }
/* 29/10/26 — estagiários de obra também lançam a MEDIÇÃO DA SEMANA (só ela:
   continuam sem editar DOCUMENTOS/VENDAS). Vale quem tiver, no banco LOGINS:
   TIPO com "ESTAGIÁRIO", ou na coluna ACESSOS uma opção com "ESTAGIÁRIO" ou
   "MEDIÇÕES"; ou estiver na propriedade do script MO_MEDIDORES (primeiro nome
   ou login, separados por vírgula — padrão: os estagiários das equipes de
   obra, ALEFE, IAN e ICARO). */
function moEhEstagiario_(sess) {
  if (!sess) return false;
  if (normDist_(sess.t || "").indexOf("ESTAGI") >= 0) return true;
  if ((sess.a || []).some(function (a) { var n = normDist_(a); return n.indexOf("ESTAGI") >= 0 || n.indexOf("MEDIC") >= 0; })) return true;
  var lista = String(prop_("MO_MEDIDORES") || "ALEFE,IAN,ICARO").split(",").map(function (x) { return normDist_(x); }).filter(Boolean);
  var prim = normDist_(sess.n || "").split(" ")[0], login = normDist_(sess.u || "");
  return lista.some(function (c) { return c === prim || c === login || login.split(/[ ._@-]/)[0] === c; });
}
function moPodeEditar_(sess) { return !ehTestes_(sess) && temAcesso_(sess, "DOCUMENTOS"); }
function moPodeVendas_(sess) { return !ehTestes_(sess) && (temAcesso_(sess, "VENDAS") || temAcesso_(sess, "OBRAS")); }
/* Conferência da conclusão: Caio (ou quem estiver em MO_CONFERENTES) + ADM */
function moPodeConferir_(sess) {
  if (!sess || ehTestes_(sess)) return false;
  if (ehAdm_(sess)) return true;
  var lista = String(prop_("MO_CONFERENTES") || "CAIO").split(",").map(function (x) { return normDist_(x); }).filter(Boolean);
  var nome = normDist_(sess.n || ""), login = normDist_(sess.u || "");
  return lista.some(function (c) { return nome.indexOf(c) === 0 || login.indexOf(c) === 0; });
}
function moHoje_() { return Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd"); }
function moDia_(s) { s = String(s || "").slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : ""; }
function moDif_(a, b) {   // dias corridos de a até b (yyyy-mm-dd)
  if (!a || !b) return 0;
  var pa = a.split("-"), pb = b.split("-");
  var da = Date.UTC(+pa[0], +pa[1] - 1, +pa[2]), db = Date.UTC(+pb[0], +pb[1] - 1, +pb[2]);
  return Math.round((db - da) / 864e5);
}

/* ---------------------------- boot ---------------------------- */
function moBoot_(sess, p) {
  try { moGarantirColunasUmaVez_(); } catch (e) { console.log("MAPA boot: colunas — " + e); }
  var opcoes = { mestre: [], obra_iniciada: [], obra_finalizada: [] };
  try {
    var s = docsSchema_();
    var ops = function (nome) {
      var alvo = normDist_(nome);
      for (var i = 0; i < s.campos.length; i++) if (normDist_(s.campos[i].nome) === alvo) return s.campos[i].opcoes || [];
      return [];
    };
    opcoes.mestre = ops(MO_CAMPOS.mestre);
    opcoes.obra_iniciada = ops(MO_CAMPOS.obra_iniciada);
    opcoes.obra_finalizada = ops(MO_CAMPOS.obra_finalizada);
  } catch (e) { console.log("MAPA boot: schema — " + e); }
  var opcoesVendas = {};
  try {
    var sv = moColunasVendas_();
    Object.keys(MO_VENDA).forEach(function (k) { var c = sv[k]; if (c && c.opcoes) opcoesVendas[k] = c.opcoes; });
  } catch (e) { console.log("MAPA boot: vendas — " + e); }
  return { ok: true, versao: MO_VERSAO, podeEditar: moPodeEditar_(sess), podeMedir: moPodeMedir_(sess),
           podeVendas: moPodeVendas_(sess), podeConferir: moPodeConferir_(sess),
           eu: sess.n || sess.u || "", opcoes: opcoes, opcoesVendas: opcoesVendas };
}

/* --------------------- quadro STATUS DA OBRA --------------------- */
function moDocUpdate_(sess, p) {
  var prop = MO_CAMPOS[p.campo];
  if (!prop) return { ok: false, erro: "CAMPO_NAO_LIBERADO_NO_MAPA: " + p.campo };
  if (!p.pageId) return { ok: false, erro: "FALTA_PARAM" };
  var r = docsRotear_("docUpdate", sess, { pageId: p.pageId, prop: prop, valor: p.valor === "" ? null : p.valor });
  if (r && r.ok) { try { moAvisarGitHub_("mapa: " + p.campo); } catch (e) {} }
  return r || { ok: false, erro: "SEM_RESPOSTA" };
}

/* --------------- processo de ENTREGA (BANCO DE DADOS VENDAS) --------------- */
function moAcharColuna_(props, nomes) {
  for (var i = 0; i < nomes.length; i++) {
    var alvo = normDist_(nomes[i]);
    for (var n in props) if (normDist_(n) === alvo) return n;
  }
  return null;
}
function moColunasVendas_() {
  return comCache_("mo_colunas_vendas_v3", 1800, function () {
    var props = notion_("GET", "/databases/" + CONFIG.DB.VENDAS, null).properties || {}, out = {};
    Object.keys(MO_VENDA).forEach(function (k) {
      var achou = moAcharColuna_(props, [MO_VENDA[k][0]].concat(MO_VENDA[k][2] || []));
      if (!achou) return;
      var t = props[achou].type;
      out[k] = { nome: achou, tipo: t, opcoes: (t === "select" || t === "status") ? (props[achou][t].options || []).map(function (o) { return o.name; }) : null };
    });
    return out;
  });
}

/* Cria o que falta no BANCO DE DADOS VENDAS (colunas e opções). Nunca apaga. */
function moPrepararVendas() {
  var r = moGarantirColunas_();
  Logger.log(JSON.stringify(r));
  return r;
}
function moGarantirColunasUmaVez_() {
  var pr = PropertiesService.getScriptProperties();
  if (pr.getProperty("MO_COLS_V3") === "1") return;
  var r = moGarantirColunas_();
  if (r && r.ok) pr.setProperty("MO_COLS_V3", "1");
}
function moGarantirColunas_() {
  var db = notion_("GET", "/databases/" + CONFIG.DB.VENDAS, null), props = db.properties || {}, patch = {}, feito = [];
  var novas = {
    conferencia:     { select: { options: MO_OPCOES_NOVAS.conferencia.map(function (n) { return { name: n }; }) } },
    obs_conferencia: { rich_text: {} },
    contador:        { rich_text: {} },
    vist_completo:   { files: {} },
    vist_prestador:  { files: {} },
    telefone_corretor: { phone_number: {} }
  };
  Object.keys(novas).forEach(function (k) {
    if (moAcharColuna_(props, [MO_VENDA[k][0]].concat(MO_VENDA[k][2] || []))) return;
    patch[MO_VENDA[k][0]] = novas[k]; feito.push("coluna " + MO_VENDA[k][0]);
  });
  ["entregou_casa", "casa_apta_vistoria", "reparos_pre_vistoria", "conferencia"].forEach(function (k) {
    var nome = moAcharColuna_(props, [MO_VENDA[k][0]].concat(MO_VENDA[k][2] || []));
    if (!nome || props[nome].type !== "select") return;
    var atuais = props[nome].select.options || [], tem = {};
    atuais.forEach(function (o) { tem[normDist_(o.name)] = 1; });
    var falta = (MO_OPCOES_NOVAS[k] || []).filter(function (n) { return !tem[normDist_(n)]; });
    if (!falta.length || atuais.length + falta.length > 100) return;
    patch[nome] = { select: { options: atuais.map(function (o) { return { id: o.id, name: o.name, color: o.color }; })
                                        .concat(falta.map(function (n) { return { name: n }; })) } };
    feito.push("opções " + falta.join(" / ") + " em " + nome);
  });
  if (Object.keys(patch).length) notion_("PATCH", "/databases/" + CONFIG.DB.VENDAS, { properties: patch });
  try { cacheRemover_("mo_colunas_vendas_v3"); } catch (e) {}
  return { ok: true, feito: feito };
}

/* ---- contadores (casa apta = "a", reparos = "r") ----
 * { a:{ini, acc, ret, trav}, r:{ini, acc, ret, trav} }
 *   ini  = início do período atual       acc = dias já somados
 *   ret  = desde quando está contando    trav = travado em (não conta) */
function moContLer_(txt) {
  try { var o = JSON.parse(String(txt || "")); if (o && typeof o === "object") return o; } catch (e) {}
  return {};
}
function moTravar_(t, dia) { if (t.ret && !t.trav) { t.acc = (t.acc || 0) + Math.max(0, moDif_(t.ret, dia)); t.trav = dia; } }
function moRetomar_(t, dia) { if (t.trav || !t.ret) { t.ret = dia; t.trav = null; } }
function moReiniciar_(t, dia) { t.ini = dia; t.acc = 0; t.ret = dia; t.trav = null; }

/* v5 (16/10): a atividade VISTORIA PRÉVIA nasce quando PROCESSO CONFORME? = SIM,
   então a data dela É o início do prazo de 7 dias (nada a ver com a venda).
   Índice venda → data da atividade mais antiga, tolerante ao nome da coluna
   (TIPO/Tipo, OBRA/qualquer relação com "OBRA" ou "VENDA") e ao acento do tipo. */
function moEhTipoApta_(t) { var n = normDist_(t || ""); return n.indexOf("VISTORIA PREVIA") >= 0 || n.indexOf("VISTORIA PRE") === 0; }
function moAtvAptaIndice_() {
  var c = null; try { c = cacheGet_("mo_atv_apta_idx"); } catch (e) {}
  if (c && c.datas) return c;
  var datas = {}, tipos = {}, total = 0, erro = "", titulos = [], amostra = [];
  try {
    queryAll_(CONFIG.DB.ATIVIDADES_VENDAS, {}).forEach(function (r) {
      total++;
      var R = r.properties || {}, t = sel_(getTol_(R, "TIPO")) || "";
      var nt = normDist_(t); tipos[nt] = (tipos[nt] || 0) + 1;
      if (!moEhTipoApta_(t)) return;
      /* data = quando a atividade foi CRIADA (é quando PROCESSO CONFORME? virou SIM) */
      var d = moDia_(r.created_time) || moDia_(dt_(getTol_(R, "DATA INICIAL")));
      var fin = R["ATIVIDADE FINALIZADA"] && R["ATIVIDADE FINALIZADA"].formula, aberta = true;
      if (fin) aberta = !(fin.boolean === true || /SIM|FINALIZ|TRUE|✅/i.test(String(fin.string || "")));
      var tit = "";
      for (var n in R) {
        if (!R[n]) continue;
        if (R[n].type === "title") tit = (R[n].title || []).map(function (x) { return x.plain_text || ""; }).join("");
        if (R[n].type === "relation")   /* qualquer relação: a da VENDA é a que bate com o id da casa */
          (R[n].relation || []).forEach(function (x) { var k = String(x.id).replace(/-/g, ""); if (d && moAptaMelhor_(datas[k], d, aberta)) datas[k] = { d: d, aberta: aberta }; });
      }
      if (d) titulos.push({ t: normDist_(tit), d: d, aberta: aberta });
      if (amostra.length < 4) amostra.push({ titulo: tit, criada: r.created_time, props: Object.keys(R).map(function (n) { var q = R[n] || {}; return n + ":" + q.type + (q.type === "relation" ? "(" + (q.relation || []).length + ")" : ""); }) });
    });
  } catch (e) { erro = String(e).slice(0, 160); console.log("MAPA índice VISTORIA PRÉVIA: " + e); }
  var out = { datas: datas, tipos: tipos, total: total, erro: erro, titulos: titulos, amostra: amostra };
  if (!erro) { try { cachePut_("mo_atv_apta_idx", out, 1800); } catch (e) {} }
  return out;
}
/* a atividade que vale: a EM ABERTO mais recente; sem nenhuma aberta, a mais recente */
function moAptaMelhor_(atual, d, aberta) {
  if (!atual) return true;
  if (aberta !== atual.aberta) return aberta;
  return d > atual.d;
}
function moAptaData_(idx, id, endereco, casa) {
  var r = idx.datas[id];
  if (r) return typeof r === "string" ? r : r.d;
  return moAptaPorTitulo_(idx, endereco, casa);
}
/* sem relação com a casa: procura pelo título da atividade
   ("CONFERIR SE A CASA 1TB 21 QD 51 LT 35 ESTA APTA PARA A VISTORIA") */
function moAptaPorTitulo_(idx, endereco, casa) {
  var e = normDist_(endereco || ""); if (!e || !idx.titulos) return "";
  var best = null;
  idx.titulos.forEach(function (x) {
    var i = x.t.indexOf(e); if (i < 0) return;
    var depois = x.t.slice(i + e.length);
    if (/^\s*-?\s*\d/.test(depois) && !/^\s*(CS|CASA)/.test(depois)) return;     /* LT 3 ≠ LT 35 */
    var m = x.t.slice(0, i).match(/(?:CASA|CS)\s*0*(\d+)\s*$/) || depois.match(/^\s*-?\s*(?:CASA|CS)\s*0*(\d+)/);
    if (m && casa != null && String(+m[1]) !== String(casa)) return;
    if (moAptaMelhor_(best, x.d, x.aberta)) best = { d: x.d, aberta: x.aberta };
  });
  return best ? best.d : "";
}
/* ADM: refaz o início do prazo "casa apta" pela data da atividade (onde ficou
   com a data da venda). Sem p.aplicar só mostra o que mudaria. */
function moRecontarApta_(sess, p) {
  if (!ehAdm_(sess)) return { ok: false, erro: "APENAS_ADM" };
  try { cacheRemover_("mo_atv_apta_idx"); } catch (e) {}
  var idx = moAtvAptaIndice_(), cols = moColunasVendas_();
  if (!cols.contador) return { ok: false, erro: "COLUNA_NAO_ENCONTRADA" };
  var nomes = ["contador", "processo_conforme", "entregou_casa", "conferencia"].map(function (k) { return cols[k] && cols[k].nome; }).filter(Boolean).concat(["DATA DA VENDA", "ENDEREÇO", "CASA"]);
  var ler = function (P, k) { var cc = cols[k]; var pp = cc && P[cc.nome]; return pp ? (sel_(pp) || texto_(pp) || "") : ""; };
  var linhas = alQueryColunas_(CONFIG.DB.VENDAS, nomes), hoje = moHoje_(), lista = [], mudou = 0;
  linhas.forEach(function (pg) {
    var P = pg.properties || {};
    if (normDist_(ler(P, "processo_conforme")) !== "SIM") return;
    var ent = normDist_(ler(P, "entregou_casa")); if (ent === "SIM" || ent === "AGIO" || ent === "INEXISTE") return;
    if (normDist_(ler(P, "conferencia")) === normDist_(MO_CONF_OK)) return;
    var id = String(pg.id).replace(/-/g, ""), c = null; try { c = JSON.parse(ler(P, "contador") || "null"); } catch (e) {}
    var end = moTextoProp_(P["ENDEREÇO"]) || "", ncasa = (P["CASA"] && P["CASA"].number);
    var a = (c && c.a) || null, nova = moAptaData_(idx, id, end, ncasa) || "";
    var item = { id: id, endereco: end, casa: (P["CASA"] && P["CASA"].number) || null,
                 venda: P["DATA DA VENDA"] && P["DATA DA VENDA"].date ? moDia_(P["DATA DA VENDA"].date.start) : "", ini: a && a.ini || "", atividade: nova };
    lista.push(item);
    if (!nova || !a || a.ini === nova) return;
    var antigo = a.ini;
    if (a.ret === antigo) a.ret = nova;
    if (a.trav && a.ret === nova) a.acc = Math.max(0, moDif_(nova, a.trav));
    a.ini = nova; c.a = a; c.origem = "atividade"; c.em = new Date().toISOString();
    item.mudou = true;
    if (p.aplicar) {
      var pr = {}; pr[cols.contador.nome] = moRich_(JSON.stringify(c));
      try { notion_("PATCH", "/pages/" + pg.id, { properties: pr }); mudou++; } catch (e) { item.erro = String(e).slice(0, 80); }
    }
  });
  if (mudou) { try { moAvisarGitHub_("contadores", true); } catch (e) {} }
  var tipos = Object.keys(idx.tipos).sort(function (x, y) { return idx.tipos[y] - idx.tipos[x]; }).slice(0, 25).map(function (k) { return k + " (" + idx.tipos[k] + ")"; });
  return { ok: true, aplicado: !!p.aplicar, mudou: mudou, atividades: idx.total, comData: Object.keys(idx.datas).length, erro: idx.erro, tipos: tipos, amostra: idx.amostra, casas: lista };
}

/* Data em que a atividade VISTORIA PRÉVIA desta casa foi criada (a mais antiga em aberto) */
function moAtvCriada_(vendaId, tipo) {
  try {
    var l = queryAll_(CONFIG.DB.ATIVIDADES_VENDAS, { filter: { property: "OBRA", relation: { contains: vendaId } } });
    var datas = l.filter(function (r) { var t = sel_(getTol_(r.properties || {}, "TIPO")) || ""; return tipo === MO_TIPO_APTA ? moEhTipoApta_(t) : normDist_(t) === normDist_(tipo); })
                 .map(function (r) { return moDia_(dt_(getTol_(r.properties || {}, "DATA INICIAL")) || r.created_time); })
                 .filter(Boolean).sort();
    return datas[0] || "";
  } catch (e) { console.log("MAPA atividade criada: " + e); return ""; }
}

function moVendaUpdate_(sess, p) {
  if (!moPodeVendas_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  return moVendaAplicar_(sess, p);
}
/* Grava uma coluna da entrega e aplica as regras dos contadores. Quem chama
   já conferiu a permissão de VENDAS (ou de responsável pela atividade). */
function moVendaAplicar_(sess, p) {
  if (!p.pageId || MO_VENDA_EDITAVEIS.indexOf(p.campo) < 0) return { ok: false, erro: "FALTA_PARAM" };
  if (p.campo === "conferencia" && !moPodeConferir_(sess)) return { ok: false, erro: "SO_CAIO_OU_ADM_CONFEREM" };
  var cols = moColunasVendas_(), c = cols[p.campo];
  if (!c) { try { moGarantirColunas_(); cols = moColunasVendas_(); c = cols[p.campo]; } catch (e) {} }
  if (!c) return { ok: false, erro: "COLUNA_NAO_ENCONTRADA: " + MO_VENDA[p.campo][0] };
  var pg = notion_("GET", "/pages/" + p.pageId, null);
  if (normDist_(String((pg.parent || {}).database_id || "").replace(/-/g, "")) !== normDist_(CONFIG.DB.VENDAS)) return { ok: false, erro: "NAO_E_VENDA" };
  var P = pg.properties || {};
  var ler = function (k) { var cc = cols[k]; if (!cc) return ""; var pp = P[cc.nome]; return pp ? (sel_(pp) || (pp.date && pp.date.start) || texto_(pp) || "") : ""; };
  var opReal = function (k, v) {
    var cc = cols[k]; if (!v || !cc || !cc.opcoes) return v;
    var real = null; cc.opcoes.forEach(function (o) { if (normDist_(o) === normDist_(v)) real = o; });
    return real;
  };
  var valor = p.valor === "" || p.valor === undefined ? null : p.valor;
  if (valor && (c.tipo === "select" || c.tipo === "status")) {
    var real = opReal(p.campo, valor);
    if (!real) {
      try { cacheRemover_("mo_colunas_vendas_v3"); moGarantirColunas_(); cols = moColunasVendas_(); real = opReal(p.campo, valor); } catch (e) {}
      if (!real) return { ok: false, erro: "OPCAO_INEXISTENTE: " + valor };
    }
    valor = real;
  }
  var dia = moDia_(p.quando) || moHoje_();
  if (dia > moHoje_()) dia = moHoje_();
  var muda = {};                       // chave → valor novo
  muda[p.campo] = valor;

  /* contadores */
  var cont = moContLer_(ler("contador"));
  var a = cont.a || {}, rr = cont.r || {};
  if (!a.ini) { a.ini = moAtvCriada_(pg.id, MO_TIPO_APTA) || moDia_(pg.created_time) || dia; a.acc = 0; a.ret = a.ini; a.trav = null;
                if (normDist_(ler("casa_apta_vistoria")) === "SIM") { a.acc = Math.max(0, moDif_(a.ini, dia)); a.trav = dia; } }
  var dpv = moDia_(ler("data_pre_vistoria"));
  if (!rr.ini && dpv) { rr.ini = dpv; rr.acc = 0; rr.ret = dpv; rr.trav = null;
                        if (normDist_(ler("reparos_pre_vistoria")) === "SIM") { rr.acc = Math.max(0, moDif_(dpv, dia)); rr.trav = dia; } }
  var V = normDist_(valor || "");
  switch (p.campo) {
    case "casa_apta_vistoria":
      if (V === "SIM") { moTravar_(a, dia); if (normDist_(ler("conferencia")) === normDist_(MO_CONF_NAO)) muda.conferencia = null; }
      else moRetomar_(a, dia);
      break;
    case "conferencia":
      if (V === normDist_(MO_CONF_NAO)) { muda.casa_apta_vistoria = opReal("casa_apta_vistoria", MO_EXECUTANDO) || MO_EXECUTANDO; moRetomar_(a, dia); }
      else if (V === normDist_(MO_CONF_OK)) moTravar_(a, dia);
      break;
    case "data_pre_vistoria":
      if (valor && (!rr.ini || (!rr.acc && !rr.trav))) { rr.ini = moDia_(valor); rr.ret = rr.ini; rr.acc = 0; rr.trav = null; }
      break;
    case "reparos_pre_vistoria":
      if (!rr.ini) moReiniciar_(rr, dia);
      if (V === "SIM") moTravar_(rr, dia); else moRetomar_(rr, dia);
      break;
    case "entregou_casa":
      if (V === normDist_(MO_ENT_NOVAS)) { muda.reparos_pre_vistoria = opReal("reparos_pre_vistoria", MO_EXECUTANDO) || MO_EXECUTANDO; moReiniciar_(rr, dia); }
      else if (V === normDist_(MO_ENT_FALTOU)) { muda.reparos_pre_vistoria = opReal("reparos_pre_vistoria", MO_EXECUTANDO) || MO_EXECUTANDO; if (!rr.ini) moReiniciar_(rr, dia); else moRetomar_(rr, dia); }
      else if (V === "SIM") { moTravar_(a, dia); moTravar_(rr, dia); }
      break;
  }
  cont = { a: a, r: rr, em: new Date().toISOString(), por: sess.n || sess.u || "" };
  if (cols.contador) muda.contador = JSON.stringify(cont);

  var props = {};
  Object.keys(muda).forEach(function (k) {
    var cc = cols[k]; if (!cc) return;
    if (cc.tipo === "rich_text") props[cc.nome] = moRich_(muda[k]);
    else props[cc.nome] = buildValue_(cc.tipo, muda[k]);
  });
  notion_("PATCH", "/pages/" + p.pageId, { properties: props });
  console.log("MAPA: " + (sess.u || "?") + " gravou " + Object.keys(muda).join(", ") + " na venda " + p.pageId);
  try { cacheRemover_(AL_CH_VENDAS); } catch (e) {}
  try { if (typeof RF_SNAP_OUT !== "undefined") cacheRemover_(RF_SNAP_OUT); } catch (e) {}
  /* Pós Obra acompanha VENDAS */
  try {
    if (Object.keys(muda).some(function (k) { return cols[k] && posObraEhGatilho_(cols[k].nome); })) {
      var pgAtual = notion_("GET", "/pages/" + p.pageId, null);
      posObraSincronizar_(pgAtual.properties);
    }
  } catch (e) { console.log("PÓS OBRA sync (mapa): " + e); }
  try { moAvisarGitHub_("mapa venda: " + p.campo); } catch (e) {}
  var outVal = {}; Object.keys(muda).forEach(function (k) { if (k !== "contador") outVal[k] = muda[k]; });
  return { ok: true, valores: outVal, contador: cont };
}
function moRich_(txt) {
  txt = String(txt == null ? "" : txt);
  if (!txt) return { rich_text: [] };
  var partes = [];
  for (var i = 0; i < txt.length && partes.length < 50; i += 1900) partes.push({ text: { content: txt.slice(i, i + 1900) } });
  return { rich_text: partes };
}

/* Contadores das casas que ainda não têm (casas antigas e atividade VISTORIA
   PRÉVIA nova): grava o início = data da atividade (ou da venda, se não houver
   atividade) e a data da pré-vistoria. Roda no gatilho de 10 min (ESCRITA) e
   pode ser rodada à mão (moPreencherContadores). Só casas não entregues. */
function moPreencherContadores() { var n = moPreencherContadores_(200); Logger.log(n + " casa(s) com contador novo"); return n; }
function moPreencherContadores_(limite) {
  var cols = moColunasVendas_(); if (!cols.contador) return 0;
  var nomes = ["contador", "processo_conforme", "entregou_casa", "casa_apta_vistoria", "reparos_pre_vistoria", "data_pre_vistoria"]
              .map(function (k) { return cols[k] && cols[k].nome; }).filter(Boolean).concat(["DATA DA VENDA", "CLIENTES", "ENDEREÇO", "CASA"]);
  var linhas = alQueryColunas_(CONFIG.DB.VENDAS, nomes), hoje = moHoje_(), atv = null, n = 0;
  var ler = function (P, k) { var c = cols[k]; var pp = c && P[c.nome]; return pp ? (sel_(pp) || texto_(pp) || (pp.date && pp.date.start) || "") : ""; };
  linhas.forEach(function (pg) {
    if (n >= limite) return;
    var P = pg.properties || {};
    if (ler(P, "contador")) return;
    var ent = normDist_(ler(P, "entregou_casa"));
    if (ent === "SIM" || ent === "AGIO" || ent === "INEXISTE") return;
    if (normDist_(ler(P, "processo_conforme")) !== "SIM") return;
    if (atv === null) atv = moAtvAptaIndice_().datas;
    var id = String(pg.id).replace(/-/g, "");
    var dv = P["DATA DA VENDA"] && P["DATA DA VENDA"].date ? moDia_(P["DATA DA VENDA"].date.start) : "";
    var aT = moAptaData_(moAtvAptaIndice_(), id, moTextoProp_(P["ENDEREÇO"]), P["CASA"] && P["CASA"].number);
    var ini = aT || dv || moDia_(pg.created_time) || hoje;
    var a = { ini: ini, acc: 0, ret: ini, trav: null }, rr = {};
    if (normDist_(ler(P, "casa_apta_vistoria")) === "SIM") { a.acc = Math.max(0, moDif_(ini, hoje)); a.trav = hoje; }
    var dpv = moDia_(ler(P, "data_pre_vistoria"));
    if (dpv) { rr = { ini: dpv, acc: 0, ret: dpv, trav: null }; if (normDist_(ler(P, "reparos_pre_vistoria")) === "SIM") { rr.acc = Math.max(0, moDif_(dpv, hoje)); rr.trav = hoje; } }
    var pr = {}; pr[cols.contador.nome] = moRich_(JSON.stringify({ a: a, r: rr, em: new Date().toISOString(), por: "sistema", origem: aT ? "atividade" : "venda" }));
    try { notion_("PATCH", "/pages/" + pg.id, { properties: pr }); n++; } catch (e) { console.log("MAPA contador " + id + ": " + e); }
  });
  if (n) { try { moAvisarGitHub_("contadores", true); } catch (e) {} }
  return n;
}

/* ------------------------ formulário de vistoria ------------------------ */
function moPaginaVenda_(pageId) {
  var pg = notion_("GET", "/pages/" + pageId, null);
  if (normDist_(String((pg.parent || {}).database_id || "").replace(/-/g, "")) !== normDist_(CONFIG.DB.VENDAS)) throw "NAO_E_VENDA";
  return pg;
}
function moTextoProp_(pp) {
  if (!pp) return "";
  var t = pp.type, v = pp[t];
  if (t === "title" || t === "rich_text") return (v || []).map(function (x) { return x.plain_text || ""; }).join("");
  if (t === "select" || t === "status") return (v && v.name) || "";
  if (t === "multi_select") return (v || []).map(function (x) { return x.name; }).join(", ");
  if (t === "people") return (v || []).map(function (x) { return x.name || ""; }).join(", ");
  if (t === "phone_number" || t === "email" || t === "url") return v || "";
  if (t === "number") return v == null ? "" : String(v);
  if (t === "formula" && v) return v[v.type] == null ? "" : String(v[v.type]);
  if (t === "rollup" && v && v.type === "array") return (v.array || []).map(moTextoProp_).filter(Boolean).join(", ");
  return "";
}
function moPrimeira_(P, testes) {
  for (var i = 0; i < testes.length; i++) for (var n in P) {
    if (testes[i](normDist_(n))) { var t = moTextoProp_(P[n]); if (t) return t; }
  }
  return "";
}
function moVistoriaDados_(sess, p) {
  if (!moPodeVendas_(sess) && !moEhRespDaVenda_(sess, p.pageId)) return { ok: false, erro: "SEM_PERMISSAO" };
  if (!p.pageId) return { ok: false, erro: "FALTA_PARAM" };
  var pg; try { pg = moPaginaVenda_(p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  var P = pg.properties || {};
  var r = {
    ok: true,
    endereco: moPrimeira_(P, [function (n) { return n === "ENDERECO"; }]),
    casa: moPrimeira_(P, [function (n) { return n === "CASA"; }]),
    cliente: moPrimeira_(P, [function (n) { return n === "CLIENTES" || n === "CLIENTE"; }, function (n) { return n.indexOf("PROPONENTE") === 0 && n.indexOf("CPF") < 0; }]),
    cpf: moPrimeira_(P, [function (n) { return n === "CPF" || n === "CPF CLIENTE" || n === "CPF DO CLIENTE"; }, function (n) { return n.indexOf("CPF") === 0; }]),
    telefone: moPrimeira_(P, [function (n) { return n.indexOf("WHATSAPP") >= 0 || n.indexOf("TELEFONE") >= 0 || n.indexOf("CELULAR") >= 0; }]),
    eng: moPrimeira_(P, [function (n) { return n.indexOf("ENG. RESPONS") === 0; }]),
    cidade: moPrimeira_(P, [function (n) { return n === "CIDADE" || n === "CIDADE V1"; }])
  };
  return r;
}
/* responsável por alguma atividade aberta desta casa (Vendas) → pode usar o formulário */
function moEhRespDaVenda_(sess, vendaId) {
  try {
    var me = String(sess.p || "").replace(/-/g, ""); if (!me || !vendaId) return false;
    var id = String(vendaId).replace(/-/g, "");
    return (alVendasAbertas_(false).atividades || []).some(function (a) {
      return String(a.obraId || "").replace(/-/g, "") === id && (a.respIds || []).indexOf(me) >= 0;
    });
  } catch (e) { return false; }
}
function moVistoriaEnviar_(sess, p) {
  if (ehTestes_(sess)) return { ok: false, erro: "MODO_TESTE" };
  if (!moPodeVendas_(sess) && !moEhRespDaVenda_(sess, p.pageId)) return { ok: false, erro: "SEM_PERMISSAO" };
  if (!p.pageId || !p.dataBase64 || !p.filename) return { ok: false, erro: "FALTA_PARAM" };
  var ja = opIdLer_(p.opId); if (ja) return ja;
  var cols = moColunasVendas_();
  if (!cols.vist_completo || !cols.vist_prestador) { moGarantirColunas_(); cols = moColunasVendas_(); }
  var c = p.tipo === "prestador" ? cols.vist_prestador : cols.vist_completo;
  if (!c) return { ok: false, erro: "COLUNA_NAO_ENCONTRADA" };
  try { moPaginaVenda_(p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  if (String(p.dataBase64).length > 26 * 1024 * 1024) return { ok: false, erro: "ARQUIVO_GRANDE_DEMAIS" };
  opIdIniciar_(p.opId);
  var r = upload_(sess, { pageId: p.pageId, prop: c.nome, filename: String(p.filename).slice(0, 180),
                          mimeType: p.mimeType || "application/pdf", dataBase64: p.dataBase64 });
  if (r && r.ok) {
    r = { ok: true, coluna: c.nome, arquivo: p.filename };
    console.log("VISTORIA: " + (sess.u || "?") + " anexou " + p.filename + " em " + p.pageId);
    try { moAvisarGitHub_("vistoria"); } catch (e) {}
  }
  opIdGravar_(p.opId, r);
  return r;
}
function moVistoriaArquivos_(sess, p) {
  if (!moPodeVendas_(sess) && !moEhRespDaVenda_(sess, p.pageId) && !temAcesso_(sess, "OBRAS")) return { ok: false, erro: "SEM_PERMISSAO" };
  if (!p.pageId) return { ok: false, erro: "FALTA_PARAM" };
  var pg; try { pg = moPaginaVenda_(p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  var cols = moColunasVendas_(), out = {};
  ["vist_completo", "vist_prestador"].forEach(function (k) {
    var c = cols[k]; var pp = c && pg.properties[c.nome];
    out[k] = ((pp && pp.files) || []).map(function (f) {
      return { nome: f.name, url: (f.file && f.file.url) || (f.external && f.external.url) || "" };
    });
  });
  return { ok: true, completo: out.vist_completo, prestador: out.vist_prestador };
}

/* ====================== ENDEREÇO ALTERADO NA OBRA ====================== */
var MO_COL_END_ALT = "ENDEREÇO ALTERADO", MO_COL_MC_ANT = "MC NOME ANTERIOR";
function moColunasObra_() {
  var db = notion_("GET", "/databases/" + OBRAS_DB_PORTAL, null), props = db.properties || {}, patch = {};
  if (!moAcharColuna_(props, [MO_COL_END_ALT])) patch[MO_COL_END_ALT] = { rich_text: {} };
  if (!moAcharColuna_(props, [MO_COL_MC_ANT])) patch[MO_COL_MC_ANT] = { rich_text: {} };
  if (Object.keys(patch).length) { notion_("PATCH", "/databases/" + OBRAS_DB_PORTAL, { properties: patch }); props = notion_("GET", "/databases/" + OBRAS_DB_PORTAL, null).properties || {}; }
  return { alt: moAcharColuna_(props, [MO_COL_END_ALT]), ant: moAcharColuna_(props, [MO_COL_MC_ANT]), mc: moAcharColuna_(props, ["MAIS CONTROLE"]) };
}
function moTitulo_(P) { for (var n in P) if (P[n] && P[n].type === "title") return { col: n, txt: titulo_(P[n]) }; return { col: null, txt: "" }; }
/* troca o endereço velho pelo novo dentro de um texto (sem ligar para caixa/acento) */
function moTrocarEnd_(txt, antigo, novo) {
  txt = String(txt || ""); if (!antigo) return txt;
  var esc = String(antigo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
  return txt.replace(new RegExp(esc, "i"), novo);
}
function moEnderecoMudou_(sess, obraId, antigo, novo) {
  var t0 = Date.now(), res = { documentos: 0, vendas: 0, posObra: 0, ligacoes: 0, atividades: 0, mc: "", erros: [] };
  if (!antigo || !novo || normDist_(antigo) === normDist_(novo)) return res;
  var nA = normDist_(antigo);
  var semHifen = String(obraId).replace(/-/g, "");
  var mexeTitulo = function (pg, novoTit) {
    var t = moTitulo_(pg.properties || {}); if (!t.col) return false;
    var pt = {}; pt[t.col] = { title: [{ text: { content: novoTit } }] };
    notion_("PATCH", "/pages/" + pg.id, { properties: pt }); return true;
  };
  var porRelOuTitulo = function (dbId, relCol) {
    var vistos = {}, l = [];
    try { queryAll_(dbId, { filter: { property: relCol, relation: { contains: obraId } } }).forEach(function (pg) { vistos[pg.id] = 1; l.push(pg); }); }
    catch (e) { res.erros.push(relCol + ": " + String(e).slice(0, 80)); }
    try {
      var tcol = moTitulo_(notion_("GET", "/databases/" + dbId, null).properties || {}).col;
      if (tcol) queryAll_(dbId, { filter: { property: tcol, title: { equals: antigo } } }).forEach(function (pg) { if (!vistos[pg.id]) { vistos[pg.id] = 1; l.push(pg); } });
    } catch (e) {}
    return l;
  };
  /* 1) DOCUMENTOS e VENDAS */
  var docs = porRelOuTitulo(CONFIG.DB.DOCUMENTOS, "OBRA-AUTO"), vendas = porRelOuTitulo(CONFIG.DB.VENDAS, "OBRA-AUTO");
  docs.forEach(function (pg) { try { if (normDist_(moTitulo_(pg.properties).txt) !== normDist_(novo) && mexeTitulo(pg, novo)) res.documentos++; } catch (e) { res.erros.push("doc: " + String(e).slice(0, 80)); } });
  var chavesPos = [];
  vendas.forEach(function (pg) {
    try {
      var tt = moTitulo_(pg.properties).txt;
      if (normDist_(tt) !== normDist_(novo) && mexeTitulo(pg, novo)) res.vendas++;
    } catch (e) { res.erros.push("venda: " + String(e).slice(0, 80)); }
  });
  /* 2) PÓS OBRA — o vínculo com VENDAS é ENDEREÇO + CASA: muda o "Nome" junto,
        senão a sincronia criaria uma linha nova */
  try {
    queryAll_(CONFIG.DB.POS_OBRA, { filter: { property: "Nome", title: { equals: antigo } } }).forEach(function (pg) {
      try { if (mexeTitulo(pg, novo)) res.posObra++; } catch (e) { res.erros.push("pós obra: " + String(e).slice(0, 80)); }
    });
    try { cacheRemover_("pos_obra_indice"); } catch (e) {}
  } catch (e) { res.erros.push("pós obra: " + String(e).slice(0, 80)); }
  /* 3) LIGAÇÕES ("<obra> CS N" / "<obra> Única") */
  try {
    var sL = notion_("GET", "/databases/" + CONFIG.DB.LIGACOES, null).properties || {};
    var colVinc = obraColReal_(sL, "Vínculo Obra");
    var ligs = colVinc ? queryAll_(CONFIG.DB.LIGACOES, { filter: { property: colVinc, relation: { contains: obraId } } }) : [];
    ligs.forEach(function (pg) {
      var tt = moTitulo_(pg.properties).txt;
      if (normDist_(tt).indexOf(nA) !== 0) return;
      try { if (mexeTitulo(pg, moTrocarEnd_(tt, antigo, novo))) res.ligacoes++; } catch (e) { res.erros.push("ligação: " + String(e).slice(0, 80)); }
    });
    ["lig_indice_obra", "ligacoes_vivo", "lig_sens", "lig_sens_vendas"].forEach(function (c) { try { cacheRemover_(c); } catch (e) {} });
  } catch (e) { res.erros.push("ligações: " + String(e).slice(0, 80)); }
  /* 4) endereço dentro do NOME das atividades de vendas e documentos */
  var trocarNome = function (dbId, rel) {
    rel.forEach(function (id) {
      if (Date.now() - t0 > 240000) return;
      try {
        queryAll_(dbId, { filter: { property: "OBRA", relation: { contains: id } } }).forEach(function (pg) {
          var t = moTitulo_(pg.properties || {});
          if (!t.col || normDist_(t.txt).indexOf(nA) < 0) return;
          var pt = {}; pt[t.col] = { title: [{ text: { content: moTrocarEnd_(t.txt, antigo, novo) } }] };
          notion_("PATCH", "/pages/" + pg.id, { properties: pt }); res.atividades++;
        });
      } catch (e) {}
    });
  };
  trocarNome(CONFIG.DB.ATIVIDADES_VENDAS, vendas.map(function (x) { return x.id; }));
  if (typeof DB_ATIVIDADES_DOCS !== "undefined") trocarNome(DB_ATIVIDADES_DOCS, docs.map(function (x) { return x.id; }));
  /* 5) obra: alerta + nome anterior para o robô do Mais Controle */
  try {
    var co = moColunasObra_(), obra = notion_("GET", "/pages/" + obraId, null), OP = obra.properties || {};
    var mc = co.mc ? (sel_(OP[co.mc]) || "") : "";
    var jaAnt = co.ant ? texto_(OP[co.ant]) : "";
    var noMc = normDist_(mc) === "CRIADA";
    res.mc = noMc ? "aguardando o robô renomear no Mais Controle" : (mc ? "obra ainda não está no Mais Controle (" + mc + ")" : "sem Mais Controle");
    var quando = Utilities.formatDate(new Date(), "America/Sao_Paulo", "dd/MM/yyyy HH:mm");
    var txt = "DE " + antigo + " PARA " + novo + " · por " + (sess.n || sess.u || "?") + " em " + quando +
              " · DOCUMENTOS " + res.documentos + " · VENDAS " + res.vendas + " · PÓS OBRA " + res.posObra +
              " · LIGAÇÕES " + res.ligacoes + " · ATIVIDADES " + res.atividades + " · MAIS CONTROLE: " + res.mc +
              (res.erros.length ? " · ERROS: " + res.erros.join(" | ") : "");
    var anterior = co.alt ? texto_(OP[co.alt]) : "";
    var props = {};
    if (co.alt) props[co.alt] = moRich_((anterior ? anterior + "\n" : "") + txt);
    if (co.ant && noMc && !jaAnt) props[co.ant] = moRich_(antigo);    // o nome que ESTÁ no MC (o mais antigo)
    if (Object.keys(props).length) notion_("PATCH", "/pages/" + obraId, { properties: props });
    if (noMc) { try { dispararRobosMc(); } catch (e) { res.erros.push("robô MC: " + String(e).slice(0, 60)); } }
  } catch (e) { res.erros.push("obra: " + String(e).slice(0, 100)); }
  [AL_CH_VENDAS, AL_CH_DOCS, "docs_atividades_v1"].forEach(function (k) { try { cacheRemover_(k); } catch (e) {} });
  try { if (typeof RF_SNAP_OUT !== "undefined") cacheRemover_(RF_SNAP_OUT); } catch (e) {}
  try { avisarGitHub_("endereço alterado"); } catch (e) {}
  try { moAvisarGitHub_("endereço alterado", true); } catch (e) {}
  moSnapUm_(obraId, novo);
  console.log("OBRAS: endereço " + antigo + " -> " + novo + " · " + JSON.stringify(res) + " · " + (Date.now() - t0) + " ms");
  return res;
}
/* Endereço trocado DIRETO NO NOTION (na base de obras): o gatilho de 10 min
   (moVerificarNotion, só no ESCRITA) compara o título de cada obra editada com
   o último que viu e, se mudou, faz a mesma propagação do portal. Na primeira
   rodada só fotografa (não gera alerta do que mudou antes). */
var MO_END_SNAP = "MO_END_SNAP_", MO_END_PEDACO = 90;
function moSnapLer_() {
  var pr = PropertiesService.getScriptProperties(), out = {}, n = Number(pr.getProperty(MO_END_SNAP + "N") || 0);
  for (var i = 0; i < n; i++) { try { var o = JSON.parse(pr.getProperty(MO_END_SNAP + i) || "{}"); for (var k in o) out[k] = o[k]; } catch (e) {} }
  return { mapa: out, tem: n > 0 };
}
function moSnapGravar_(mapa) {
  var pr = PropertiesService.getScriptProperties(), ks = Object.keys(mapa), n = 0;
  for (var i = 0; i < ks.length; i += MO_END_PEDACO) {
    var o = {}; ks.slice(i, i + MO_END_PEDACO).forEach(function (k) { o[k] = mapa[k]; });
    pr.setProperty(MO_END_SNAP + n, JSON.stringify(o)); n++;
  }
  var antes = Number(pr.getProperty(MO_END_SNAP + "N") || 0);
  for (var j = n; j < antes; j++) pr.deleteProperty(MO_END_SNAP + j);
  pr.setProperty(MO_END_SNAP + "N", String(n));
}
function moSnapUm_(obraId, titulo) {
  try { var s = moSnapLer_(); if (!s.tem) return; s.mapa[String(obraId).replace(/-/g, "")] = titulo; moSnapGravar_(s.mapa); } catch (e) {}
}
function moConferirEnderecos() {
  var pr = PropertiesService.getScriptProperties();
  var s = moSnapLer_(), ult = pr.getProperty("MO_END_ULT") || "", agora = new Date();
  var filtro = (s.tem && ult) ? { filter: { timestamp: "last_edited_time", last_edited_time: { on_or_after: ult } } } : {};
  var linhas = queryAll_(OBRAS_DB_PORTAL, filtro), n = 0;
  linhas.forEach(function (pg) {
    var id = String(pg.id).replace(/-/g, ""), tit = moTitulo_(pg.properties || {}).txt;
    if (!tit) return;
    var antes = s.mapa[id];
    if (s.tem && antes && normDist_(antes) !== normDist_(tit)) {
      try { moEnderecoMudou_({ n: "Notion (alterado direto na base de obras)", u: "notion" }, pg.id, antes, tit); n++; }
      catch (e) { console.log("OBRAS endereço (Notion) " + id + ": " + e); }
    }
    s.mapa[id] = tit;
  });
  moSnapGravar_(s.mapa);
  pr.setProperty("MO_END_ULT", new Date(agora.getTime() - 3 * 60000).toISOString());
  if (n) console.log("OBRAS: " + n + " endereço(s) alterado(s) direto no Notion — propagados");
  return n;
}
function moEndValidar_(sess, p) {
  if (!ehAdm_(sess)) return { ok: false, erro: "APENAS_ADM" };
  if (!p.pageId) return { ok: false, erro: "FALTA_PARAM" };
  var co = moColunasObra_(); if (!co.alt) return { ok: false, erro: "COLUNA_NAO_ENCONTRADA" };
  var pr = {}; pr[co.alt] = { rich_text: [] };
  notion_("PATCH", "/pages/" + p.pageId, { properties: pr });
  try { avisarGitHub_("endereço validado"); } catch (e) {}
  return { ok: true };
}

/* ============ ATIVIDADES DAS OUTRAS ABAS, EDITADAS NA ABA ATIVIDADES ============ */
/* só o retrato que JÁ está pronto (refazer aqui custava ~15 s por clique) */
function moOutraItem_(id) {
  var alvo = String(id || "").replace(/-/g, "");
  var s = (typeof RF_SNAP_OUT !== "undefined") ? cacheGet_(RF_SNAP_OUT) : null;
  for (var i = 0; i < ((s && s.itens) || []).length; i++) if (s.itens[i].id === alvo) return s.itens[i];
  return null;
}
/* responsável direto na página da atividade (quando o retrato não tem o item) */
function moRespDaPagina_(P, me) {
  for (var n in P) if (P[n] && P[n].type === "people" && normDist_(n).indexOf("RESPONS") >= 0)
    if ((P[n].people || []).some(function (u) { return String(u.id).replace(/-/g, "") === me; })) return true;
  return false;
}
function moOutraPode_(sess, item, origem, P) {
  if (vePorTodos_(sess) && !ehTestes_(sess)) return true;
  var me = String(sess.p || "").replace(/-/g, "");
  if (item && me && (item.resp || []).indexOf(me) >= 0) return true;
  if (!item && P && me && moRespDaPagina_(P, me)) return true;
  var aba = { Vendas: "VENDAS", Documentos: "DOCUMENTOS", Obras: "OBRAS" }[origem || (item && item.origem)];
  return !!(aba && temAcesso_(sess, aba) && !ehTestes_(sess));
}
function moDataProp_(P, nomes) { var n = moAcharColuna_(P, nomes); return n && P[n] && P[n].type === "date" ? n : null; }

/* 25/11/26: atividade de Vendas SEM a relação com a casa (a VISTORIA PRÉVIA nasce assim) — acha a venda pelo título
   ("CONFERIR SE A CASA 1RPB 24 QD 26A LT 13 ESTA APTA PARA A VISTORIA" → casa 1, endereço RPB 24 QD 26A LT 13).
   Sem isso o portal mandava a gravação sem vendaId e voltava "faltou informação na chamada". */
function moVendaPorTitulo_(titulo) {
  var t = normDist_(titulo || "").toUpperCase().replace(/\s+/g, " ").trim();
  var m = t.match(/(?:CASA|CS)\s*0*(\d+)\s*-?\s*(.+?)\s+(?:ESTA|FOI|ENTREGOU|PARA)\b/) || t.match(/(?:CASA|CS)\s*0*(\d+)\s*-?\s*(.+)$/);
  if (!m) return null;
  var casa = Number(m[1]), chave = function (s) { return normDist_(s || "").toUpperCase().replace(/[^A-Z0-9]/g, ""); }, alvo = chave(m[2]);
  if (!alvo) return null;
  var ck = "mo_vtit_" + casa + "_" + alvo;
  try { var c = cacheGet_(ck); if (c && c.id) return c.id; } catch (e) {}
  var achou = null, semCasa = null;
  alQueryColunas_(CONFIG.DB.VENDAS, ["ENDEREÇO", "CASA"]).forEach(function (pg) {
    if (achou) return;
    var P = pg.properties || {};
    if (chave(moTextoProp_(P["ENDEREÇO"])) !== alvo) return;
    var n = P["CASA"] && P["CASA"].number;
    if (n === casa) achou = pg.id; else if (n == null && !semCasa) semCasa = pg.id;
  });
  var id = achou || semCasa; id = id ? String(id).replace(/-/g, "") : null;
  if (id) { try { cachePut_(ck, { id: id }, 21600); } catch (e) {} }
  console.log("ATIVIDADES venda pelo título: " + titulo + " → " + (id || "não achei"));
  return id;
}
function moOutraAbrir_(sess, p) {
  var item = moOutraItem_(p.id);
  var origem = (item && item.origem) || p.origem;
  if (!origem) return { ok: false, erro: "ATIVIDADE_NAO_ENCONTRADA" };
  var atv = notion_("GET", "/pages/" + p.id, null), P = atv.properties || {};
  if (!moOutraPode_(sess, item, origem, P)) return { ok: false, erro: "SEM_PERMISSAO" };
  var out = { ok: true, id: String(atv.id).replace(/-/g, ""), origem: origem, titulo: tituloDe_(P), campos: [],
              link: (item && item.link) || ({ Vendas: "vendas.html", Documentos: "documentos.html", Obras: "obras.html" }[origem] || ""), podeAba: temAcesso_(sess, { Vendas: "VENDAS", Documentos: "DOCUMENTOS", Obras: "OBRAS" }[origem]),
              podeConferir: moPodeConferir_(sess) };
  if (origem === "Obras") {
    var sch = obraAtvSchema_();
    var st = obraColReal_(sch, "Status"), dc = obraColReal_(sch, "Data De Conclusão da Atividade"), df = obraColReal_(sch, "Data Final Prevista");
    out.tipo = sel_(getTol_(P, "Tipo")) || "";
    if (st) out.campos.push({ k: "status", label: "Status", tipo: sch[st].type, valor: sel_(P[st]) || "",
                              opcoes: ((sch[st][sch[st].type] || {}).options || []).map(function (o) { return o.name; }) });
    if (df) out.campos.push({ k: "fim", label: "Data final prevista", tipo: "date", valor: dt_(P[df]) || "" });
    if (dc) out.campos.push({ k: "conclusao", label: "Data de conclusão", tipo: "date", valor: dt_(P[dc]) || "" });
    return out;
  }
  var tipo = sel_(getTol_(P, "TIPO")) || "";
  out.tipo = tipo;
  var rel = []; for (var nm in P) if (P[nm].type === "relation" && normDist_(nm).indexOf("OBRA") >= 0) rel = P[nm].relation || [];
  out.obraId = rel[0] ? String(rel[0].id).replace(/-/g, "") : null;
  var dfn = moDataProp_(P, ["DATA FINAL PREVISTA", "DATA FINAL"]);
  if (origem === "Vendas") {
    var vendaRef = rel[0] ? rel[0].id : moVendaPorTitulo_(tituloDe_(P));   /* 25/11/26: sem relação, acha a casa pelo título */
    var venda = vendaRef ? notion_("GET", "/pages/" + vendaRef, null) : null, VP = venda ? venda.properties || {} : {};
    out.endereco = venda ? (moTitulo_(VP).txt + (moTextoProp_(getTol_(VP, "CASA")) ? " · Casa " + moTextoProp_(getTol_(VP, "CASA")) : "")) : "";
    var cols = moColunasVendas_();
    var lerV = function (k) { var c = cols[k]; return c && VP[c.nome] ? (sel_(VP[c.nome]) || texto_(VP[c.nome]) || (VP[c.nome].date && VP[c.nome].date.start) || "") : ""; };
    var addV = function (k, label, so) {
      var c = cols[k]; if (!c) return;
      out.campos.push({ k: "v:" + k, label: label, tipo: c.tipo, valor: lerV(k), opcoes: c.opcoes || null, soLeitura: !!so });
    };
    var nT = normDist_(tipo);
    if (nT === normDist_(MO_TIPO_APTA)) {
      addV("casa_apta_vistoria", "Casa apta p/ vistoria");
      addV("conferencia", "Conferência da conclusão", !moPodeConferir_(sess));
      addV("obs_conferencia", "Observações", !moPodeConferir_(sess) && !moPodeVendas_(sess));
      out.vistoria = true;
    } else if (nT === normDist_(MO_TIPO_REPAROS)) {
      addV("data_pre_vistoria", "Data da pré-vistoria", true);
      addV("reparos_pre_vistoria", "Reparos da pré-vistoria");
      addV("entregou_casa", "Entregou a casa?");
      out.vistoria = true;
    } else {
      var coluna = alColunaVendas_(tipo);
      if (coluna) {
        var props = notion_("GET", "/databases/" + CONFIG.DB.VENDAS, null).properties || {};
        var real = moAcharColuna_(props, [coluna, coluna.replace("ENTREGOU", "ENTEGOU")]);
        if (real) out.campos.push({ k: "baixa", label: real, tipo: props[real].type, valor: VP[real] ? (sel_(VP[real]) || "") : "",
                                    opcoes: props[real].type === "select" ? (props[real].select.options || []).map(function (o) { return o.name; }) : null });
      }
    }
    out.vendaId = venda ? String(venda.id).replace(/-/g, "") : null;
  } else if (origem === "Documentos") {
    var colD = docsColunaDaBaixa_(tipo, docsColunasSim_()), campo = colD ? docsCampo_(colD) : null;
    var doc = rel[0] ? notion_("GET", "/pages/" + rel[0].id, null) : null, DP = doc ? doc.properties || {} : {};
    out.endereco = doc ? moTitulo_(DP).txt : "";
    if (campo) out.campos.push({ k: "baixa", label: campo.nome, tipo: campo.tipo, valor: DP[campo.nome] ? (sel_(DP[campo.nome]) || "") : "", opcoes: campo.opcoes || null });
  }
  if (dfn) out.campos.push({ k: "fim", label: "Data final prevista", tipo: "date", valor: dt_(P[dfn]) || "" });
  return out;
}

function moOutraGravar_(sess, p) {
  if (ehTestes_(sess)) return { ok: false, erro: "MODO_TESTE" };
  var item = moOutraItem_(p.id), origem = (item && item.origem) || p.origem;
  if (!origem) return { ok: false, erro: "ATIVIDADE_NAO_ENCONTRADA" };
  var atvP = null;
  if (!item && !vePorTodos_(sess)) { try { atvP = notion_("GET", "/pages/" + p.id, null).properties || {}; } catch (e) {} }
  if (!moOutraPode_(sess, item, origem, atvP)) return { ok: false, erro: "SEM_PERMISSAO" };
  var k = String(p.k || ""), valor = p.valor === "" ? null : p.valor, r;
  if (origem === "Obras") {
    var mapa = { status: "Status", fim: "Data Final Prevista", conclusao: "Data De Conclusão da Atividade" };
    if (!mapa[k]) return { ok: false, erro: "CAMPO_NAO_LIBERADO" };
    r = obraAtvUpdate_(sess, { pageId: p.id, prop: mapa[k], valor: valor, conclusaoSeVazia: true });
  } else if (k === "fim") {
    var atv = notion_("GET", "/pages/" + p.id, null), dfn = moDataProp_(atv.properties || {}, ["DATA FINAL PREVISTA", "DATA FINAL"]);
    if (!dfn) return { ok: false, erro: "CAMPO_INEXISTENTE" };
    var pr = {}; pr[dfn] = buildValue_("date", valor);
    notion_("PATCH", "/pages/" + p.id, { properties: pr });
    r = { ok: true };
  } else if (k.indexOf("v:") === 0 && origem === "Vendas") {
    if (!p.vendaId) { try { p.vendaId = moVendaPorTitulo_(tituloDe_(notion_("GET", "/pages/" + p.id, null).properties || {})); } catch (e) {} }   /* 25/11/26 */
    if (!p.vendaId) return { ok: false, erro: "VENDA_NAO_ACHADA" };
    r = moVendaAplicar_(sess, { pageId: p.vendaId, campo: k.slice(2), valor: valor, quando: p.quando });
  } else if (k === "baixa" && origem === "Vendas") {
    r = baixa_(sess, { atividadeId: p.id, valor: valor || "SIM" });
  } else if (k === "baixa" && origem === "Documentos") {
    r = docBaixa_(sess, { atividadeId: p.id, valor: valor || "SIM" });
  } else return { ok: false, erro: "CAMPO_NAO_LIBERADO" };
  if (!r || !r.ok) return r || { ok: false, erro: "SEM_RESPOSTA" };
  /* a atividade fechou? (sem refazer a lista inteira — o gatilho refaz depois) */
  try { cacheRemover_(origem === "Vendas" ? AL_CH_VENDAS : AL_CH_DOCS); } catch (e) {}
  var fechou = false;
  try {
    if (origem === "Obras") fechou = (k === "status" && /finaliz|conclu|cancel/i.test(String(valor || ""))) || (k === "conclusao" && !!valor);
    else if (k === "baixa") fechou = !alAberto_(valor || "SIM");
    else if (k.indexOf("v:") === 0) {
      var at = notion_("GET", "/pages/" + p.id, null), tipo = sel_(getTol_(at.properties || {}, "TIPO")) || "";
      var vp = notion_("GET", "/pages/" + p.vendaId, null).properties || {};
      var regra = alVendaFechada_(tipo, vp);
      if (regra !== null) fechou = regra;
      else { var col = alColunaVendas_(tipo), pc = col ? alProp_(vp, col) : null; fechou = !!(pc && !alAberto_(alTexto_(pc))); }
    }
  } catch (e) { console.log("ATIVIDADES fechou? " + e); }
  try {
    var sn = cacheGet_(RF_SNAP_OUT), alvo = String(p.id).replace(/-/g, "");
    if (sn && sn.itens) {
      if (fechou) sn.itens = sn.itens.filter(function (x) { return x.id !== alvo; });
      else if (k === "fim") sn.itens.forEach(function (x) { if (x.id === alvo) x.fim = valor; });
      cachePut_(RF_SNAP_OUT, sn, 21600);
    }
  } catch (e) {}
  if (origem !== "Obras") { try { avisarGitHub_("atividade " + origem); } catch (e) {} }
  r.fechada = fechou;
  console.log("ATIVIDADES: " + (sess.u || "?") + " editou (" + origem + ") " + p.id + " · " + k + " = " + valor + (fechou ? " · concluída" : ""));
  return r;
}

/* ------------------------ medições da semana ------------------------ */
function moTerca_() {
  var hoje = new Date(Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd") + "T12:00:00");
  var volta = (hoje.getDay() - 2 + 7) % 7;             // 2 = terça
  hoje.setDate(hoje.getDate() - volta);
  return Utilities.formatDate(hoje, "America/Sao_Paulo", "yyyy-MM-dd");
}
function moSupa_(method, caminho, corpo, extra) {
  var cfg = supaCfg_();
  var h = { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Accept: "application/json" };
  for (var k in (extra || {})) h[k] = extra[k];
  var opt = { method: method, muteHttpExceptions: true, headers: h };
  if (corpo !== undefined && corpo !== null) { opt.contentType = "application/json"; opt.payload = JSON.stringify(corpo); }
  var r = UrlFetchApp.fetch(cfg.url + "/rest/v1/" + caminho, opt);
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) throw "SUPABASE_" + code + ": " + txt.slice(0, 200);
  return txt ? JSON.parse(txt) : null;
}
function moMedLista_(sess, p) {
  var semana = moTerca_(), setor = String(p.setor || "").trim();
  if (!setor) return { ok: false, erro: "FALTA_SETOR" };
  var l = moSupa_("get", "obra_medicoes?semana=eq." + semana + "&setor=eq." + encodeURIComponent(setor) + "&select=ref,status,por,atualizado_em") || [];
  var itens = {};
  l.forEach(function (x) { itens[String(x.ref).toUpperCase()] = { status: x.status, por: x.por || "", em: x.atualizado_em }; });
  return { ok: true, semana: semana, itens: itens, podeMedir: moPodeMedir_(sess) };
}
function moMedSalvar_(sess, p) {
  if (!moPodeMedir_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var ref = String(p.ref || "").trim().toUpperCase(), setor = String(p.setor || "").trim();
  if (!ref || !setor) return { ok: false, erro: "FALTA_PARAM" };
  if (MO_MEDICAO.indexOf(p.status) < 0) return { ok: false, erro: "STATUS_INVALIDO" };
  var semana = moTerca_();
  moSupa_("post", "obra_medicoes?on_conflict=semana,ref", {
    semana: semana, ref: ref, setor: setor, endereco: String(p.endereco || "").slice(0, 200),
    status: p.status, por: sess.n || sess.u || "", atualizado_em: new Date().toISOString()
  }, { Prefer: "resolution=merge-duplicates,return=minimal" });
  return { ok: true, semana: semana };
}

/* ================ mo13 — CONFERÊNCIA DE COMPRAS (OC) · 16/11/2026 ================
 * O pagamento das OCs da Rocha Mármores e Granitos, da VIDRO ALVES e da
 * Serralheria do Fabio só sai depois que o engenheiro confirma, no Mapa de
 * Obras, que a entrega / o serviço foi finalizado. O robô "ocs" do servidor
 * (robo_mc_ocs.py) põe cada OC nova na tabela oc_conferencia do Supabase; aqui
 * o mapa lê a lista e grava a resposta. Com o SIM, o robô faz no Mais Controle:
 *   APROVAR (Rocha, Vidro Alves): Aprovação → Aprovado, Status da Compra → Aguardando;
 *   PARCELA (Serralheria do Fabio): 2ª parcela do lançamento → próximo dia útil.
 * Quem responde: acesso OBRAS ou DOCUMENTOS (ou ADM) — estagiário não (libera
 * pagamento). Depois que o robô FEZ, a resposta não muda mais por aqui.
 * Tabela: supabase/oc_conferencia.sql (rodar uma vez no SQL Editor). */
var MO_OC_TAREFA = "MoraisEng - Conferencia de OCs";
var MO_OC_COLS = "oc_id,numero,fornecedor,acao,obra,descricao,criada_em,aprovacao_mc,status_compra_mc,resposta," +
                 "respondido_por,respondido_em,robo_situacao,robo_msg,robo_em,robo_tentativas,anexos,anexos_nomes,anexos_em";
function moPodeOc_(sess) {
  return !!sess && !ehTestes_(sess) && (ehAdm_(sess) || temAcesso_(sess, "OBRAS") || temAcesso_(sess, "DOCUMENTOS"));
}
function moOcLista_(sess, p) {
  var desde = new Date(Date.now() - 30 * 864e5).toISOString();
  var filtro = "&cancelada=is.false" +
               "&or=(robo_situacao.is.null,robo_situacao.neq.FEITO,robo_em.gte." + encodeURIComponent(desde) + ")" +
               "&order=criada_em.asc,numero.asc&limit=1000";
  var l;
  try {
    /* mo18 (19/11): data da solicitação de cada OC — sem o SQL novo (colunas ainda não criadas) volta ao de antes */
    try { try { l = moSupa_("get", "oc_conferencia?select=" + MO_OC_COLS + ",solicitacao_numero,solicitacao_em,aprovado_em" + filtro) || []; } catch (e0) { if (String(e0).indexOf("aprovado_em") < 0) throw e0; l = moSupa_("get", "oc_conferencia?select=" + MO_OC_COLS + ",solicitacao_numero,solicitacao_em" + filtro) || []; } }   /* 03/12: + aprovado_em (sem o SQL novo, volta ao de antes) */
    catch (e1) { if (String(e1).indexOf("solicitacao_") < 0) throw e1; l = moSupa_("get", "oc_conferencia?select=" + MO_OC_COLS + filtro) || []; }
  } catch (e) {
    var t = String(e);
    if (t.indexOf("SUPABASE_404") === 0 || t.indexOf("oc_conferencia") >= 0)
      return { ok: true, itens: [], podeResponder: moPodeOc_(sess), aviso: "A tabela oc_conferencia ainda não foi criada no Supabase." };
    throw e;
  }
  return { ok: true, itens: l, podeResponder: moPodeOc_(sess), agora: new Date().toISOString() };
}
/* mo18 (19/11, pedido do dono): solicitações de compra com item de Bancada / Janela / Calhas e rufos / Portão
 * que ainda não viraram OC. Ficam na aba até a OC ser criada (o robô marca pendente = false). */
function moOcSolicitacoes_(sess, p) {
  var l;
  try {
    l = moSupa_("get", "oc_solicitacao?select=sol_id,numero,obra,criada_em,aprovacao_mc,categorias,itens,primeiro_visto,visto_em" +
                "&pendente=is.true&order=criada_em.asc.nullslast,numero.asc&limit=1000") || [];
  } catch (e) {
    var t = String(e);
    if (t.indexOf("SUPABASE_404") === 0 || t.indexOf("oc_solicitacao") >= 0)
      return { ok: true, itens: [], aviso: "A tabela oc_solicitacao ainda não foi criada no Supabase (supabase/oc_solicitacao.sql)." };
    throw e;
  }
  return { ok: true, itens: l, agora: new Date().toISOString() };
}
function moOcResponder_(sess, p) {
  if (!moPodeOc_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = String(p.oc_id || "").toLowerCase(), resp = String(p.resposta || "").toUpperCase();
  if (!/^[0-9a-f-]{36}$/.test(id)) return { ok: false, erro: "OC_INVALIDA" };
  if (resp !== "SIM" && resp !== "NAO") return { ok: false, erro: "RESPOSTA_INVALIDA" };
  var atual = (moSupa_("get", "oc_conferencia?select=oc_id,numero,resposta,robo_situacao&oc_id=eq." + id) || [])[0];
  if (!atual) return { ok: false, erro: "OC_NAO_ACHADA" };
  if (atual.robo_situacao === "FEITO") return { ok: false, erro: "JA_FEITO_NO_MAIS_CONTROLE" };
  var quem = String(sess.n || sess.u || "").slice(0, 80);
  var feito = moSupa_("patch", "oc_conferencia?oc_id=eq." + id + "&or=(robo_situacao.is.null,robo_situacao.neq.FEITO)", {
    resposta: resp, respondido_por: quem, respondido_em: new Date().toISOString(),
    robo_situacao: null, robo_msg: null, robo_tentativas: 0
  }, { Prefer: "return=representation" }) || [];
  if (!feito.length) return { ok: false, erro: "JA_FEITO_NO_MAIS_CONTROLE" };
  console.log("OC " + atual.numero + ": " + quem + " respondeu " + resp);
  var pedido = resp === "SIM" ? moOcPedirRobo_(quem) : "";
  return { ok: true, item: feito[0], robo: pedido };
}
/* SIM → pede ao servidor para rodar o robô já (mesmo pedido do "Rodar de novo" do Escritório de Robôs). Sem
   DB_FILA_ROBO neste projeto, ou se a fila falhar, tudo bem: o robô roda no horário dele. */
function moOcPedirRobo_(quem) {
  var db = String(prop_("DB_FILA_ROBO") || "").trim();
  if (!db) return "horario";
  var cache = CacheService.getScriptCache();
  if (cache.get("mo_oc_robo")) return "pedido";
  try {
    var props = {};
    props["PEDIDO"] = { title: [{ type: "text", text: { content: "robo-rodar " + MO_OC_TAREFA.replace(/^MoraisEng - /, "") } }] };
    props["TIPO"] = { select: { name: "robo-rodar" } };
    props["PAYLOAD"] = { rich_text: [{ type: "text", text: { content: JSON.stringify({ tarefa: MO_OC_TAREFA, quem: quem }) } }] };
    props["SITUAÇÃO"] = { select: { name: "PENDENTE" } };
    props["PEDIDO EM"] = { date: { start: new Date().toISOString() } };
    notion_("POST", "/pages", { parent: { database_id: db }, properties: props });
    cache.put("mo_oc_robo", "1", 180);
    return "pedido";
  } catch (e) {
    console.error("OC: não consegui pedir o robô na fila — " + String(e).slice(0, 200));
    return "horario";
  }
}

/* --------------------------- GitHub --------------------------- */
function moAvisarGitHub_(motivo, forcar) {
  var tk = prop_("GITHUB_TOKEN");
  if (!tk) return { ok: false, motivo: "SEM_GITHUB_TOKEN" };
  var pr = PropertiesService.getScriptProperties();
  var ult = Number(pr.getProperty("MO_GH_ULT") || 0);
  if (!forcar && Date.now() - ult < MO_JANELA_MS) { pr.setProperty("MO_GH_PENDENTE", "1"); return { ok: true, pulou: true }; }
  var repo = prop_("MAPA_OBRAS_REPO") || "DEVMoraisEng/OBRAS-GERAL";
  var r = UrlFetchApp.fetch("https://api.github.com/repos/" + repo + "/dispatches", {
    method: "post", muteHttpExceptions: true, contentType: "application/json",
    headers: { Authorization: "Bearer " + tk, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" },
    payload: JSON.stringify({ event_type: MO_EVENTO, client_payload: { motivo: String(motivo || ""), em: new Date().toISOString() } })
  });
  var ok = r.getResponseCode() < 300;
  if (ok) { pr.setProperty("MO_GH_ULT", String(Date.now())); pr.deleteProperty("MO_GH_PENDENTE"); }
  else console.log("MAPA GitHub " + r.getResponseCode() + ": " + r.getContentText().slice(0, 200));
  return { ok: ok, codigo: r.getResponseCode() };
}

/* ------------- gatilho: mudou no Notion → republica o mapa ------------- */
function moUltimaEdicao_(dbId) {
  try {
    var r = notion_("POST", "/databases/" + dbId + "/query", { page_size: 1, sorts: [{ timestamp: "last_edited_time", direction: "descending" }] });
    return ((r.results || [])[0] || {}).last_edited_time || "";
  } catch (e) { console.log("MAPA última edição " + dbId + ": " + String(e).slice(0, 120)); return ""; }
}
function moVerificarNotion() {
  if (typeof ehPapelLeitura_ === "function" && ehPapelLeitura_()) return;   // só no ESCRITA
  var h = Number(Utilities.formatDate(new Date(), "America/Sao_Paulo", "H"));
  if (h < 6 || h > 22) return;
  var pr = PropertiesService.getScriptProperties();
  var ult = pr.getProperty("MO_ULT_EDIT") || "";
  var docs = moUltimaEdicao_(CONFIG.DB.DOCUMENTOS), vend = moUltimaEdicao_(CONFIG.DB.VENDAS);
  var maior = [docs, vend].sort().pop() || "";
  try { moConferirEnderecos(); } catch (e) { console.log("MAPA endereços: " + String(e).slice(0, 160)); }   // mo3
  try { moPreencherContadores_(40); } catch (e) { console.log("MAPA contadores: " + String(e).slice(0, 160)); }   // mo3
  if ((maior && maior > ult) || pr.getProperty("MO_GH_PENDENTE")) {
    var r = moAvisarGitHub_("notion " + maior, true);
    if (r.ok) pr.setProperty("MO_ULT_EDIT", maior || ult);
    console.log("MAPA: mudou no Notion (" + maior + ") → build " + JSON.stringify(r));
  }
}
function moCriarGatilho() {
  moRemoverGatilho();
  ScriptApp.newTrigger("moVerificarNotion").timeBased().everyMinutes(10).create();
  Logger.log("Gatilho moVerificarNotion criado (a cada 10 min, das 6h às 22h).");
  moVerificarNotion();
}
function moRemoverGatilho() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === "moVerificarNotion") ScriptApp.deleteTrigger(t); });
}
/* teste pelo editor: dispara um build do mapa agora */
function moTesteGitHub() { Logger.log(JSON.stringify(moAvisarGitHub_("teste manual", true))); }

/* ======================================================================
 * mo8 (16/10) — FORMULÁRIOS DAS ATIVIDADES DA ABA OBRAS
 * Os formulários (ex.: FORMULÁRIO PARA INÍCIO DE OBRA) têm perguntas com um
 * título "Resposta:" embaixo. A tela da obra só mostrava o conteúdo e marcava
 * os quadradinhos — não dava para escrever a resposta nem anexar foto/vídeo.
 *   obraAtvTexto    grava a resposta: altera o parágrafo que já existe embaixo
 *                   do "Resposta:" ou cria um parágrafo logo depois dele;
 *   obraAtvAnexo    foto / vídeo / PDF logo depois da resposta (no lugar
 *                   certo da página, não no fim);
 *   obraAtvArquivos endereço (que vence em 1 h no Notion) das fotos e
 *                   arquivos que já estão na página, para a tela mostrar.
 * Quem pode: quem tem OBRAS (ou ADM). O bloco tem que estar DENTRO da
 * atividade informada (sobe pelos pais e confere).
 * ====================================================================== */
function moPodeObrasEditar_(sess) { return ehAdm_(sess) || temAcesso_(sess, "OBRAS"); }
/* mo9: a página é uma ATIVIDADE (Obras, Vendas ou Documentos) e a pessoa pode
   mexer nela — quem tem a aba, o responsável ou ADM (igual à janela da aba
   Atividades). Devolve a origem. */
function moAtvPagina_(sess, pageId) {
  var pg = notion_("GET", "/pages/" + pageId, null);
  var db = moId_((pg.parent || {}).database_id), origem = null;
  if (db === moId_(OBRA_ATIV_DB)) origem = "Obras";
  else if (db === moId_(CONFIG.DB.ATIVIDADES_VENDAS)) origem = "Vendas";
  else if (typeof DB_ATIVIDADES_DOCS !== "undefined" && db === moId_(DB_ATIVIDADES_DOCS)) origem = "Documentos";
  if (!origem) throw "NAO_E_ATIVIDADE";
  if (ehTestes_(sess)) throw "MODO_TESTE";
  if (!(moOutraPode_(sess, null, origem, pg.properties || {}) || (origem === "Obras" && moPodeObrasEditar_(sess)))) throw "SEM_PERMISSAO";
  return origem;
}
function moId_(x) { return String(x || "").replace(/-/g, ""); }
function moBlocoDaAtv_(blockId, pageId) {
  var b = notion_("GET", "/blocks/" + blockId, null), pai = b.parent || {}, voltas = 0;
  while (pai.type === "block_id" && voltas++ < 6) pai = (notion_("GET", "/blocks/" + pai.block_id, null).parent || {});
  if (pai.type !== "page_id" || moId_(pai.page_id) !== moId_(pageId)) throw "BLOCO_FORA_DA_ATIVIDADE";
  return b;
}
function moPaiDoBloco_(b) { var q = b.parent || {}; return q.type === "page_id" ? q.page_id : q.block_id; }
function moOpFeito_(opId) { if (!opId) return null; try { return cacheGet_("mo_op_" + opId); } catch (e) { return null; } }
function moOpGuardar_(opId, r) { if (opId) { try { cachePut_("mo_op_" + opId, r, 3600); } catch (e) {} } return r; }
function moRtLongo_(txt) {
  var t = String(txt || ""), out = [];
  for (var i = 0; i < t.length && out.length < 50; i += 1900) out.push({ type: "text", text: { content: t.slice(i, i + 1900) } });
  return out;
}
function moAtvConteudoVelho_(pageId) {
  try { cacheRemover_("atv_cont_" + moId_(pageId)); } catch (e) {}
  try { _cache_().remove("atv_cont_t_" + moId_(pageId)); } catch (e) {}
}
function moAtvTexto_(sess, p) {
  if (!p.pageId || (!p.blockId && !p.depoisDe)) return { ok: false, erro: "FALTA_PARAM" };
  var feito = moOpFeito_(p.opId); if (feito) return feito;
  try { moAtvPagina_(sess, p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  var rt = moRtLongo_(p.texto), id;
  try {
    if (p.blockId) {
      var b = moBlocoDaAtv_(p.blockId, p.pageId);
      if (b.type !== "paragraph") return { ok: false, erro: "NAO_E_TEXTO" };
      notion_("PATCH", "/blocks/" + b.id, { paragraph: { rich_text: rt } });
      id = b.id;
    } else {
      var d = moBlocoDaAtv_(p.depoisDe, p.pageId);
      var r = notion_("PATCH", "/blocks/" + moPaiDoBloco_(d) + "/children",
        { children: [{ object: "block", type: "paragraph", paragraph: { rich_text: rt } }], after: d.id });
      id = ((r.results || [])[0] || {}).id;
      if (!id) return { ok: false, erro: "NOTION_NAO_CRIOU" };
    }
  } catch (e) { return { ok: false, erro: String(e).slice(0, 160) }; }
  moAtvConteudoVelho_(p.pageId);
  console.log("OBRAS formulário: " + (sess.n || sess.u) + " respondeu em " + moId_(p.pageId));
  return moOpGuardar_(p.opId, { ok: true, id: moId_(id) });
}
function moAtvAnexo_(sess, p) {
  var a = p.arquivo || {};
  if (!p.pageId || !p.depoisDe || !a.dataBase64) return { ok: false, erro: "FALTA_PARAM" };
  var feito = moOpFeito_(p.opId); if (feito) return feito;
  try { moAtvPagina_(sess, p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  try {
    var d = moBlocoDaAtv_(p.depoisDe, p.pageId);
    var mime = String(a.mime || "application/octet-stream"), nome = String(a.nome || "arquivo").replace(/[\\/:*?"<>|]+/g, "_").slice(0, 90);
    var fu = melSubirArquivo_(nome, mime, a.dataBase64);
    var tipo = mime.indexOf("image/") === 0 ? "image" : mime.indexOf("video/") === 0 ? "video" : mime === "application/pdf" ? "pdf" : "file";
    var bl = { object: "block", type: tipo }; bl[tipo] = { type: "file_upload", file_upload: { id: fu } };
    if (tipo === "file") bl[tipo].name = nome;
    var r = notion_("PATCH", "/blocks/" + moPaiDoBloco_(d) + "/children", { children: [bl], after: d.id });
    var id = ((r.results || [])[0] || {}).id;
    if (!id) return { ok: false, erro: "NOTION_NAO_CRIOU" };
    moAtvConteudoVelho_(p.pageId);
    console.log("OBRAS formulário: " + (sess.n || sess.u) + " anexou " + tipo + " (" + nome + ") em " + moId_(p.pageId));
    return moOpGuardar_(p.opId, { ok: true, id: moId_(id), tipo: tipo, nome: nome });
  } catch (e) { return { ok: false, erro: String(e).slice(0, 160) }; }
}
function moAtvArquivos_(sess, p) {
  if (!p.pageId) return { ok: false, erro: "FALTA_PARAM" };
  try { moAtvPagina_(sess, p.pageId); } catch (e) { return { ok: false, erro: String(e) }; }
  var ids = [].concat(p.ids || []).map(moId_).filter(function (x) { return /^[0-9a-f]{32}$/.test(x); }).slice(0, 30);
  if (!ids.length) return { ok: true, arquivos: {} };
  var tok = tokenNotion_(), out = {}, alvo = moId_(p.pageId);
  var rs = UrlFetchApp.fetchAll(ids.map(function (id) {
    return { url: "https://api.notion.com/v1/blocks/" + id, method: "get", muteHttpExceptions: true,
             headers: { Authorization: "Bearer " + tok, "Notion-Version": CONFIG.NOTION_VERSION } };
  }));
  rs.forEach(function (r, i) {
    if (r.getResponseCode() >= 300) return;
    var b = JSON.parse(r.getContentText()), q = b.parent || {};
    /* só blocos desta atividade (direto na página ou um nível abaixo) */
    if (!(q.type === "page_id" && moId_(q.page_id) === alvo) && q.type !== "block_id") return;
    var d = b[b.type] || {}, f = d.file || d.external || null;
    if (!f || !f.url) return;
    var nome = d.name || ((d.caption || [])[0] || {}).plain_text || decodeURIComponent(String(f.url).split("?")[0].split("/").pop() || "");
    out[ids[i]] = { url: f.url, nome: nome, tipo: b.type };
  });
  return { ok: true, arquivos: out };
}
/* tirar uma foto/vídeo/arquivo anexado errado (só anexo — texto e perguntas não) */
function moAtvTirar_(sess, p) {
  if (!p.pageId || !p.blockId) return { ok: false, erro: "FALTA_PARAM" };
  try {
    moAtvPagina_(sess, p.pageId);
    var b = moBlocoDaAtv_(p.blockId, p.pageId);
    if (["image", "video", "file", "pdf", "audio"].indexOf(b.type) < 0) return { ok: false, erro: "SO_ANEXO" };
    notion_("DELETE", "/blocks/" + b.id, null);
  } catch (e) { return { ok: false, erro: String(e).slice(0, 160) }; }
  moAtvConteudoVelho_(p.pageId);
  console.log("OBRAS formulário: " + (sess.n || sess.u) + " tirou o anexo " + moId_(p.blockId) + " de " + moId_(p.pageId));
  return { ok: true };
}

/* mo9 — CONTEÚDO na janela da aba Atividades (atividade de outra aba).
   Mesmo formato do obraAtvConteudo (id, tipo, texto, links, marcado, filhos). */
function moLerBlocos_(pageId) {
  var tok = tokenNotion_();
  function pedido(x) {
    return { url: "https://api.notion.com/v1/blocks/" + x.id + "/children?page_size=100" + (x.cursor ? "&start_cursor=" + x.cursor : ""),
             method: "get", muteHttpExceptions: true,
             headers: { Authorization: "Bearer " + tok, "Notion-Version": CONFIG.NOTION_VERSION } };
  }
  function texto(rt) { return (rt || []).map(function (x) { return x.plain_text || ""; }).join(""); }
  var raiz = { filhos: [] }, fila = [{ id: pageId, destino: raiz, nivel: 1 }], total = 0, voltas = 0;
  while (fila.length && voltas++ < 40) {
    var lote = fila.splice(0, 8), resps = UrlFetchApp.fetchAll(lote.map(pedido)), atrasou = false;
    resps.forEach(function (r, i) {
      var x = lote[i], code = r.getResponseCode();
      if (code === 429 || code >= 500) { fila.push(x); atrasou = true; return; }
      if (code >= 300) return;
      var j = JSON.parse(r.getContentText());
      (j.results || []).forEach(function (b) {
        if (total++ > 500) return;
        var t = b.type, d = b[t] || {};
        var item = { id: b.id, tipo: t, texto: texto(d.rich_text) };
        var lk = (d.rich_text || []).filter(function (z) { return z.href; }).map(function (z) { return { t: z.plain_text || "", h: z.href }; });
        if (lk.length) item.links = lk;
        if (t === "to_do") item.marcado = !!d.checked;
        if (t === "child_page") item.texto = d.title || "";
        x.destino.filhos.push(item);
        if (b.has_children && x.nivel < 4 && t !== "child_page" && t !== "child_database") { item.filhos = []; fila.push({ id: b.id, destino: item, nivel: x.nivel + 1 }); }
      });
      if (j.has_more) fila.push({ id: x.id, destino: x.destino, nivel: x.nivel, cursor: j.next_cursor });
    });
    if (atrasou) Utilities.sleep(1200);
  }
  return raiz.filhos;
}
function moOutraConteudo_(sess, p) {
  var id = p.pageId || p.id;
  if (!id) return { ok: false, erro: "FALTA_PARAM" };
  var origem;
  try { origem = moAtvPagina_(sess, id); } catch (e) { return { ok: false, erro: String(e) }; }
  return { ok: true, origem: origem, blocos: moLerBlocos_(id) };
}
function moOutraCheck_(sess, p) {
  if (!p.pageId || !p.blockId) return { ok: false, erro: "FALTA_PARAM" };
  try {
    moAtvPagina_(sess, p.pageId);
    var b = moBlocoDaAtv_(p.blockId, p.pageId);
    if (b.type !== "to_do") return { ok: false, erro: "NAO_E_CHECKLIST" };
    notion_("PATCH", "/blocks/" + b.id, { to_do: { checked: !!p.marcado } });
  } catch (e) { return { ok: false, erro: String(e).slice(0, 160) }; }
  moAtvConteudoVelho_(p.pageId);
  return { ok: true };
}

/* ================= mo12 — VISTORIA NA NUVEM (29/10/26) =================
 * Antes a vistoria (rascunho, fotos, assinaturas, conferência) ficava só no
 * aparelho onde foi criada. Agora cada vistoria também vai para o Supabase
 * Storage (bucket PRIVADO "vistorias", um JSON por vistoria + um índice por
 * casa). QUEM CRIOU edita de qualquer aparelho — vale o login do portal; os
 * demais abrem só para ler (o ADM também edita).
 *   vistNuvemSalvar  grava a vistoria (dono ou ADM)
 *   vistNuvemLista   vistorias da casa (só o resumo, sem fotos)
 *   vistNuvemAbrir   a vistoria inteira (com fotos e assinaturas)
 *   vistNuvemApagar  apaga um rascunho (dono ou ADM)
 * ===================================================================== */
var MO_VIST_BUCKET = "vistorias";
function moStorage_(method, caminho, corpo, extra) {
  var cfg = supaCfg_();
  var h = { apikey: cfg.key, Authorization: "Bearer " + cfg.key };
  for (var k in (extra || {})) h[k] = extra[k];
  var opt = { method: method, muteHttpExceptions: true, headers: h };
  if (corpo !== undefined && corpo !== null) { opt.contentType = "application/json"; opt.payload = typeof corpo === "string" ? corpo : JSON.stringify(corpo); }
  var r = UrlFetchApp.fetch(cfg.url + "/storage/v1/" + caminho, opt);
  return { code: r.getResponseCode(), txt: r.getContentText() };
}
function moVistBucket_() {
  var c = CacheService.getScriptCache();
  if (c.get("mo_vist_bucket")) return;
  var r = moStorage_("post", "bucket", { id: MO_VIST_BUCKET, name: MO_VIST_BUCKET, "public": false });
  if (r.code >= 300 && !/exist|duplicate|409/i.test(r.txt + " " + r.code)) throw "STORAGE_BUCKET_" + r.code + ": " + r.txt.slice(0, 150);
  c.put("mo_vist_bucket", "1", 21600);
}
function moVistLer_(path) {
  var r = moStorage_("get", "object/" + MO_VIST_BUCKET + "/" + path);
  if (r.code === 404 || r.code === 400) return null;
  if (r.code >= 300) throw "STORAGE_" + r.code + ": " + r.txt.slice(0, 150);
  try { return JSON.parse(r.txt); } catch (e) { return null; }
}
function moVistGravar_(path, obj) {
  var r = moStorage_("post", "object/" + MO_VIST_BUCKET + "/" + path, JSON.stringify(obj), { "x-upsert": "true" });
  if (r.code >= 300) throw "STORAGE_" + r.code + ": " + r.txt.slice(0, 150);
}
var moVistSeg_ = function (s) { return String(s || "").replace(/[^A-Za-z0-9_-]/g, ""); };
var moVistLogin_ = function (sess) { return String((sess && sess.u) || "").trim().toLowerCase(); };
function moVistMeta_(v) {
  var it = v.itens || [], d = v.dados || {};
  return { id: v.id, vendaId: v.vendaId, status: v.status || "rascunho", rodada: v.rodada || 1, anteriorData: v.anteriorData || null,
           dataVistoria: d.dataVistoria || "", respNome: d.respNome || "", clienteNome: d.clienteNome || "",
           nItens: it.length, nFeitos: it.filter(function (x) { return x && x.feito; }).length,
           criador: v.criador || "", criadorNome: v.criadorNome || "", criadoEm: v.criadoEm || "", atualizadoEm: v.atualizadoEm || "" };
}
function moVistNuvemSalvar_(sess, p) {
  if (!sess || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var v = p.vist || {};
  var dir = moVistSeg_(v.vendaId), id = moVistSeg_(v.id);
  if (!dir || !id) return { ok: false, erro: "FALTA_PARAM" };
  var eu = moVistLogin_(sess);
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    moVistBucket_();
    var idx = moVistLer_(dir + "/_indice.json") || {};
    var ant = idx[id];
    if (ant && ant.criador && ant.criador !== eu && !ehAdm_(sess)) return { ok: false, erro: "SEM_PERMISSAO", criador: ant.criadorNome || ant.criador };
    v.criador = (ant && ant.criador) || eu;
    v.criadorNome = (ant && ant.criadorNome) || sess.n || eu;
    v.nuvemEm = new Date().toISOString();
    delete v.nuvemPend; delete v._nuvem;
    moVistGravar_(dir + "/" + id + ".json", v);
    idx[id] = moVistMeta_(v);
    moVistGravar_(dir + "/_indice.json", idx);
    return { ok: true, em: v.nuvemEm, criador: v.criador, criadorNome: v.criadorNome };
  } finally { lock.releaseLock(); }
}
function moVistNuvemLista_(sess, p) {
  var dir = moVistSeg_(p.vendaId); if (!dir) return { ok: false, erro: "FALTA_PARAM" };
  moVistBucket_();
  var idx = moVistLer_(dir + "/_indice.json") || {}, l = [];
  for (var k in idx) l.push(idx[k]);
  l.sort(function (a, b) { return String(b.criadoEm).localeCompare(String(a.criadoEm)); });
  return { ok: true, lista: l, eu: moVistLogin_(sess), adm: ehAdm_(sess) };
}
function moVistNuvemAbrir_(sess, p) {
  var dir = moVistSeg_(p.vendaId), id = moVistSeg_(p.id);
  if (!dir || !id) return { ok: false, erro: "FALTA_PARAM" };
  var v = moVistLer_(dir + "/" + id + ".json");
  if (!v || v.apagada) return { ok: false, erro: "NAO_ENCONTRADA" };
  return { ok: true, vist: v };
}
function moVistNuvemApagar_(sess, p) {
  if (!sess || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var dir = moVistSeg_(p.vendaId), id = moVistSeg_(p.id), eu = moVistLogin_(sess);
  if (!dir || !id) return { ok: false, erro: "FALTA_PARAM" };
  var lock = LockService.getScriptLock(); lock.waitLock(25000);
  try {
    var idx = moVistLer_(dir + "/_indice.json") || {}, ant = idx[id];
    if (!ant) return { ok: true };
    if (ant.criador && ant.criador !== eu && !ehAdm_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    if (ant.status && ant.status !== "rascunho") return { ok: false, erro: "SO_RASCUNHO" };
    delete idx[id];
    moVistGravar_(dir + "/_indice.json", idx);
    moVistGravar_(dir + "/" + id + ".json", { apagada: true, em: new Date().toISOString(), por: eu });
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ======================= mo14 — ORÇAMENTO DA OBRA (16/11/2026) =======================
 * A aba "3D e Orçamento" da janela da obra (obras.html) monta a planilha prévia do orçamento com o modelo
 * (orcamento/modelo-casa-rua.json), os quantitativos do Revit e os dados da obra. Aqui ficam:
 *   - o CATÁLOGO do Mais Controle (tabelas mc_insumos / mc_composicoes do Supabase ORÇADO/REALIZADO, que o robô
 *     do catálogo no servidor atualiza todo dia às 06:47). Vai inteiro (~2 mil linhas, só código, nome, unidade,
 *     custo, base, tipo e se está ativo): a tela busca por código ou nome e precifica sem ida e volta;
 *   - a PRÉVIA salva de cada obra (tabela orc_previas — ver supabase/orc_previas.sql).
 * Os custos NÃO vão para o dist/ público: só saem daqui, com login. */
function moPodeOrc_(sess) { return !!sess && (ehAdm_(sess) || temAcesso_(sess, "OBRAS") || temAcesso_(sess, "DOCUMENTOS")); }
function moOrcCatalogo_(sess, p) {
  if (!moPodeOrc_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var cache = CacheService.getScriptCache(), k = "mo_orc_cat_v2";
  var partes = cache.get(k + "_n");
  if (partes && !p.forcar) {
    var txt = "", ok = true;
    for (var i = 0; i < Number(partes); i++) { var c = cache.get(k + "_" + i); if (c == null) { ok = false; break; } txt += c; }
    if (ok) { try { return JSON.parse(txt); } catch (e) {} }
  }
  /* mo15 (17/11): o Supabase devolve no máximo 1.000 linhas por pedido — os insumos passam disso (1.520), então lê
     em páginas. Era por isso que códigos como 928 (ART Senador Canedo) apareciam "fora do catálogo". */
  var ins = moOrcPaginas_("mc_insumos"), comp = moOrcPaginas_("mc_composicoes");
  var rod = (moSupa_("get", "mc_catalogo_rodadas?select=rodou_em,ok&order=rodou_em.desc&limit=1") || [])[0] || null;
  /* lista compacta: [cat, código, nome, unidade, custo, base, tipo, ativo] */
  var L = [];
  ins.forEach(function (x) { L.push(["I", x.codigo, x.nome, x.unidade || "", Number(x.custo) || 0, x.base || "", x.tipo || "", x.ativo ? 1 : 0]); });
  comp.forEach(function (x) { L.push(["C", x.codigo, x.nome, x.unidade || "", Number(x.custo) || 0, x.base || "", x.tipo || "", x.ativo ? 1 : 0]); });
  var r = { ok: true, itens: L, lido_em: rod ? rod.rodou_em : null };
  try {   /* CacheService guarda até 100 KB por chave: em pedaços, 30 min */
    var s = JSON.stringify(r), n = Math.ceil(s.length / 90000), obj = {};
    for (var j = 0; j < n; j++) obj[k + "_" + j] = s.slice(j * 90000, (j + 1) * 90000);
    obj[k + "_n"] = String(n);
    cache.putAll(obj, 1800);
  } catch (e) {}
  return r;
}
function moOrcPaginas_(tab) {
  var out = [], pg = 1000;
  for (var off = 0; off < 20000; off += pg) {
    var l = moSupa_("get", tab + "?select=codigo,nome,unidade,custo,base,tipo,ativo&fora_do_mc=is.false&order=codigo.asc&limit=" + pg + "&offset=" + off) || [];
    out = out.concat(l); if (l.length < pg) break;
  }
  return out;
}
function moOrcId_(v) { var s = String(v || "").replace(/-/g, "").toLowerCase(); return /^[0-9a-f]{32}$/.test(s) ? s : ""; }
function moOrcPreviaLer_(sess, p) {
  if (!moPodeOrc_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var l;
  try {
    try { l = moSupa_("get", "orc_previas?select=obra_id,obra,dados,salvo_por,salvo_em,versao,envio&obra_id=eq." + id) || []; }
    catch (e0) {   /* mo16: antes de rodar o alter table da coluna envio, lê como antes (a aba não pode quebrar) */
      if (String(e0).indexOf("envio") < 0) throw e0;
      l = moSupa_("get", "orc_previas?select=obra_id,obra,dados,salvo_por,salvo_em,versao&obra_id=eq." + id) || [];
    }
  }
  catch (e) {
    var t = String(e);
    if (t.indexOf("SUPABASE_404") === 0 || t.indexOf("orc_previas") >= 0) return { ok: true, previa: null, aviso: "A tabela orc_previas ainda não foi criada no Supabase." };
    throw e;
  }
  return { ok: true, previa: l[0] || null, podeSalvar: moPodeOrc_(sess) && !ehTestes_(sess), desbloqueio: moOrcNomeDesbloqueio_() };
}
/* ======================= mo16 — ENVIAR AO MAIS CONTROLE (17/11/2026) =======================
 * Pedido do dono: o botão "Enviar ao Mais Controle" na planilha prévia; ao clicar o envio TRAVA e só a senha da
 * PAULA destrava. O estado fica em orc_previas.envio (jsonb, ver supabase/orc_previas.sql):
 *   { travado, situacao, pedido_em, pedido_por, versao, total, linhas, fila, robo:{…}, historico:[…] }
 * situacao: NA FILA → (robô do servidor) TRABALHANDO → PRÉVIA PRONTA / FEITO / ERRO.
 * O robô do servidor (pedido mc-orcamento) acha o orçamento da obra no MC, guarda uma cópia do que está lá antes de
 * mexer e escreve o andamento aqui mesmo (robo, situacao). Destravar NÃO apaga nada no MC: só libera um novo envio. */
var MO_ORC_TRAVA_PAULA = "orc_desbloqueio_paula";
/* mo17 (17/11): UM ENVIO POR ITEM — o orçamento da obra e cada contrato de empreita têm a sua trava, a sua situação e
   o seu resultado:  envio = { itens: { "orcamento": {…}, "ct:411": {…}, … }, tem_fila, historico:[…] }
   item = { travado, situacao, pedido_em, pedido_por, versao, nome, total, linhas, robo }. tem_fila = algum item
   travado e "NA FILA" (é por ele que o robô do servidor procura). O formato antigo (um envio só) vira itens.orcamento. */
function moOrcEnvioNorm_(e) {
  e = e || {};
  if (e.itens) return e;
  var n = { itens: {}, tem_fila: false, historico: e.historico || [] };
  if (e.pedido_em) {
    var it = {}; for (var k in e) if (k !== "historico") it[k] = e[k];
    n.itens.orcamento = it;
  }
  n.tem_fila = moOrcTemFila_(n);
  return n;
}
function moOrcTemFila_(e) {
  for (var k in (e.itens || {})) { var x = e.itens[k]; if (x && x.travado && x.situacao === "NA FILA") return true; }
  return false;
}
/* mo22 (01/12/26, dono): "⚡ Ler o MC agora" — o robô (orcamento-mc) relê o MC de cada obra sincronizada a cada 10 min;
   mc_lido_em vazio faz ele reler na próxima rodada (a tarefa roda a cada 2 min). Só mexe em envio.sync. */
function moOrcSyncLerAgora_(sess, p) {
  if (!moPodeOrc_(sess) || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var atual = (moSupa_("get", "orc_previas?select=envio&obra_id=eq." + id) || [])[0];
    var envio = moOrcEnvioNorm_(atual && atual.envio);
    if (!envio.sync || !envio.sync.ligado) return { ok: false, erro: "NAO_SINCRONIZADO", envio: envio };
    var quem = String(sess.n || sess.u || "").slice(0, 80);
    envio.sync.mc_lido_em = null;
    envio.sync.ler_agora = { em: new Date().toISOString(), por: quem };
    moSupa_("patch", "orc_previas?obra_id=eq." + id, { envio: envio });
    return { ok: true, envio: envio };
  } finally { lock.releaseLock(); }
}
/* mo23 (02/12/26, dono): "esses erros devem ser listados aqui e ter a opção de clicar em resolvido". O robô do
   orçamento grava em envio.itens[item].robo o que ficou fora do MC (fora_do_mc) e a pendência (cliente vazio); aqui
   fica quem marcou cada uma como resolvida: envio.itens[item].resolvidos[texto] = {por, em}. Só mexe nisso. */
function moOrcPendenciaResolver_(sess, p) {
  if (!moPodeOrc_(sess) || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var item = moOrcItem_(p.item || "orcamento"); if (!item) return { ok: false, erro: "ITEM_INVALIDO" };
  var texto = String(p.texto || "").slice(0, 300); if (!texto) return { ok: false, erro: "ITEM_INVALIDO" };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var atual = (moSupa_("get", "orc_previas?select=envio&obra_id=eq." + id) || [])[0];
    var envio = moOrcEnvioNorm_(atual && atual.envio);
    var x = envio.itens && envio.itens[item];
    if (!x) return { ok: false, erro: "ITEM_INVALIDO", envio: envio };
    x.resolvidos = x.resolvidos || {};
    x.resolvidos[texto] = { por: String(sess.n || sess.u || "").slice(0, 80), em: new Date().toISOString() };
    moSupa_("patch", "orc_previas?obra_id=eq." + id, { envio: envio });
    return { ok: true, envio: envio };
  } finally { lock.releaseLock(); }
}
function moOrcItem_(v) { var s = String(v || "orcamento"); return /^(orcamento|ct:[0-9A-Za-z_-]{1,12})$/.test(s) ? s : ""; }
function moOrcEnviarMC_(sess, p) {
  if (!moPodeOrc_(sess) || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var item = moOrcItem_(p.item); if (!item) return { ok: false, erro: "ITEM_INVALIDO" };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var atual;
    try { atual = (moSupa_("get", "orc_previas?select=obra,versao,envio,dados&obra_id=eq." + id) || [])[0]; }
    catch (e) { if (String(e).indexOf("envio") >= 0) return { ok: false, erro: "FALTA_COLUNA_ENVIO" }; throw e; }
    if (!atual) return { ok: false, erro: "NAO_SALVO" };
    /* envia a versão SALVA — quem tem alteração na tela salva antes (a tela manda a versão que está vendo) */
    if (p.versao == null || Number(p.versao) !== Number(atual.versao)) return { ok: false, erro: "SALVE_ANTES", versao: atual.versao };
    var envio = moOrcEnvioNorm_(atual.envio);
    var ant = envio.itens[item] || {};
    if (ant.travado) return { ok: false, erro: "JA_ENVIADO", envio: envio };
    /* mo20: já sincronizado — não manda importar de novo (o robô leva cada salvar ao MC sozinho) */
    if (item === "orcamento" && envio.sync && envio.sync.ligado) return { ok: false, erro: "JA_SINCRONIZADO", envio: envio };
    var dados = atual.dados || {}, total = 0, nLinhas = 0, nome = "Orçamento da obra";
    if (item === "orcamento") {
      var linhas = dados.linhas || [];
      linhas.forEach(function (l) { total += (Number(l.q) || 0) * (Number(l.custo) || 0); });
      if (Number(dados.total) > 0) total = Number(dados.total);   /* a tela grava o total junto */
      nLinhas = linhas.length;
    } else {
      var cid = item.slice(3), ct = null;
      (dados.contratos || []).forEach(function (k) { if (String(k.id) === cid) ct = k; });
      if (!ct) return { ok: false, erro: "CONTRATO_NAO_SALVO" };
      (ct.linhas || []).forEach(function (l) { total += (Number(l.q) || 0) * (Number(l.preco) || 0); });
      nLinhas = (ct.linhas || []).length; nome = "Contrato " + ct.id + " · " + String(ct.nome || "").split(" — ")[0];
    }
    var quem = String(sess.n || sess.u || "").slice(0, 80), agora = new Date().toISOString();
    envio.itens[item] = { travado: true, situacao: "NA FILA", pedido_em: agora, pedido_por: quem, versao: atual.versao,
                          nome: nome, total: Math.round(total * 100) / 100, linhas: nLinhas, robo: null };
    /* 01/12/26 (dono, PDF "Melhorias e ajustes", item 1): o orçamento vai como "editar" (fluxo combinado: acha, guarda
       cópia e acerta) ou "novo" (compartilha as pastas, habilita Editar Orçamento, remove o que está no MC e cria outro
       pelo NOVO, escolhendo a obra pelo endereço). O robô lê envio.itens.orcamento.modo. Contratos: sem modo. */
    /* mo22 (01/12/26, dono): "ligar" = só liga a sincronização — MC com itens é a base (o portal fica igual a ele);
       MC vazio, a planilha é a base (importa). */
    if (item === "orcamento") envio.itens[item].modo = p.modo === "novo" ? "novo" : p.modo === "ligar" ? "ligar" : "editar";
    envio.tem_fila = true;
    envio.historico = (envio.historico || []).slice(-40);
    envio.historico.push({ acao: "envio", item: item, por: quem, em: agora, versao: atual.versao, modo: envio.itens[item].modo || null });
    /* o pedido é o próprio item "NA FILA" (envio.tem_fila): o robô do servidor (C:\AUTOMAÇÕES MAIS CONTROLE\orcamento-mc,
       a cada 2 min) procura aqui no Supabase. Não vai para a FILA DO ROBÔ do Notion: o robo_fila.py marcaria ERRO
       num tipo que ele não conhece. */
    moSupa_("patch", "orc_previas?obra_id=eq." + id, { envio: envio });
    console.log("ORÇAMENTO MC: " + quem + " enviou " + item + " de " + (atual.obra || id) + " v" + atual.versao);
    return { ok: true, envio: envio };
  } finally { lock.releaseLock(); }
}
/* Quem desbloqueia (mo19, 30/11: pedido do dono — a Paula E o Felipe): Propriedade ORC_DESBLOQUEIO_LOGIN (LOGINs ou nomes da
   PESSOA, exatos, separados por vírgula) ou, sem ela, os logins do LOGINS cujo LOGIN ou PESSOA tem "Paula" ou "Felipe".
   A senha digitada é conferida contra cada um; quem bateu fica no histórico como "autorizou". */
var MO_ORC_DESBLOQUEIAM = ["paula", "felipe"];
function moOrcLoginsDesbloqueio_() {
  var fixos = String(prop_("ORC_DESBLOQUEIO_LOGIN") || "").split(",").map(function (x) { return x.trim().toLowerCase(); }).filter(String);
  var rows = queryAll_(CONFIG.DB.LOGINS, {}), achados = [];
  for (var i = 0; i < rows.length; i++) {
    var pr = rows[i].properties, lg = titulo_(pr["LOGIN"]);
    var pa = ((pr["PESSOA"] && pr["PESSOA"].people) || [])[0], nome = pa ? (pa.name || "") : "";
    var ok = fixos.length ? (fixos.indexOf(lg.toLowerCase()) >= 0 || fixos.indexOf(nome.toLowerCase()) >= 0)
                          : MO_ORC_DESBLOQUEIAM.some(function (k) { return new RegExp("\\b" + k + "\\b", "i").test(lg + " " + nome); });
    if (ok) achados.push({ login: lg, nome: nome || lg, senha: String(texto_(pr["SENHA"])) });
  }
  return achados.length ? { lista: achados } : { erro: "SEM_LOGIN_PAULA" };
}
/* compatível com quem ainda chama a função antiga (ex.: moOrcVerQuemDesbloqueia) */
function moOrcLoginPaula_() { var a = moOrcLoginsDesbloqueio_(); return a.erro ? a : a.lista[0]; }
function moOrcNomeDesbloqueio_() {
  try {
    var c = CacheService.getScriptCache(), v = c.get("mo_orc_desbl_nomes");
    if (v != null) return v;
    var a = moOrcLoginsDesbloqueio_(), vistos = {};
    v = a.erro ? "" : a.lista.map(function (x) { return String(x.nome).split(" ")[0]; })
                             .filter(function (n) { var k = n.toLowerCase(); if (vistos[k]) return false; vistos[k] = 1; return true; }).join(" ou ");
    c.put("mo_orc_desbl_nomes", v, 3600); return v;
  } catch (e) { return ""; }
}
function moOrcDesbloquear_(sess, p) {
  if (!moPodeOrc_(sess) || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var item = moOrcItem_(p.item); if (!item) return { ok: false, erro: "ITEM_INVALIDO" };
  var senha = String(p.senha || "");
  if (!senha) return { ok: false, erro: "INFORME_A_SENHA" };
  if (tentativas_(MO_ORC_TRAVA_PAULA) >= CONFIG.MAX_TENTATIVAS) return { ok: false, erro: "BLOQUEADO" };
  var quemPode = moOrcLoginsDesbloqueio_();
  if (quemPode.erro) return { ok: false, erro: quemPode.erro };
  var aut = null;
  for (var i = 0; i < quemPode.lista.length && !aut; i++) if (verificaSenha_(senha, quemPode.lista[i].senha)) aut = quemPode.lista[i];
  if (!aut) {
    var n = registrarFalha_(MO_ORC_TRAVA_PAULA);
    console.log("ORÇAMENTO MC: senha errada no desbloqueio (" + (sess.n || sess.u) + ")");
    return { ok: false, erro: "SENHA_INCORRETA", restantes: Math.max(0, CONFIG.MAX_TENTATIVAS - n) };
  }
  limparFalhas_(MO_ORC_TRAVA_PAULA);
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var atual = (moSupa_("get", "orc_previas?select=obra,envio&obra_id=eq." + id) || [])[0];
    var envio = moOrcEnvioNorm_(atual && atual.envio);
    if (!atual || !envio.itens[item]) return { ok: false, erro: "NAO_ENVIADO" };
    var quem = String(sess.n || sess.u || "").slice(0, 80);
    envio.itens[item].travado = false;
    envio.tem_fila = moOrcTemFila_(envio);
    envio.historico = (envio.historico || []).slice(-40);
    envio.historico.push({ acao: "desbloqueio", item: item, por: quem, autorizou: aut.nome, em: new Date().toISOString() });
    moSupa_("patch", "orc_previas?obra_id=eq." + id, { envio: envio });
    console.log("ORÇAMENTO MC: " + quem + " desbloqueou " + item + " de " + (atual.obra || id) + " com a senha de " + aut.nome);
    return { ok: true, envio: envio };
  } finally { lock.releaseLock(); }
}
/* Rode no editor (Executar) para ver qual login vai desbloquear — não mostra senha. */
function moOrcVerQuemDesbloqueia() { var a = moOrcLoginsDesbloqueio_(); console.log(a.erro ? a.erro : ("desbloqueiam: " + a.lista.map(function (x) { return x.nome + " (login " + x.login + ")"; }).join(", "))); }

/* assinatura das linhas do orçamento (código, índice, quantidade) — para saber se o salvar mexeu no orçamento da obra */
function moOrcAssinatura_(linhas) {
  return (linhas || []).map(function (l) { return [String(l.cod || ""), String(l.idx || ""), String(l.etapa || ""), Number(l.q) || 0].join("|"); }).sort().join(";");
}
function moOrcPreviaSalvar_(sess, p) {
  if (!moPodeOrc_(sess) || ehTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var id = moOrcId_(p.obra_id); if (!id) return { ok: false, erro: "OBRA_INVALIDA" };
  var dados = p.dados; if (!dados || typeof dados !== "object" || !Array.isArray(dados.linhas)) return { ok: false, erro: "SEM_LINHAS" };
  if (dados.linhas.length > 3000) return { ok: false, erro: "LINHAS_DEMAIS" };
  var lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    var atual;
    try { atual = (moSupa_("get", "orc_previas?select=versao,salvo_por,salvo_em,dados,envio&obra_id=eq." + id) || [])[0]; }
    catch (e) { atual = (moSupa_("get", "orc_previas?select=versao,salvo_por,salvo_em&obra_id=eq." + id) || [])[0]; }
    /* quem abriu uma versão velha não apaga o que outro salvou depois (a tela manda a versão que leu) */
    if (atual && p.versao != null && Number(p.versao) !== Number(atual.versao))
      return { ok: false, erro: "OUTRA_VERSAO", salvo_por: atual.salvo_por, salvo_em: atual.salvo_em };
    /* 30/11/2026 (mo20) — orçamento SINCRONIZADO com o MC (envio.sync.ligado, o robô do servidor liga depois de importar):
       o robô leva ao MC o que for salvo aqui. Editar À MÃO as linhas do orçamento precisa da liberação (Paula ou Felipe,
       moOrcDesbloquear_); salvou com mudança nas linhas → trava de novo. Salvar só contratos/outras guias não precisa.
       O que o robô traz do MC grava direto no Supabase (não passa por aqui) e não precisa de liberação (dono, 30/11). */
    var envioAt = atual && atual.envio ? moOrcEnvioNorm_(atual.envio) : null;
    var sincr = !!(envioAt && envioAt.sync && envioAt.sync.ligado), itOrc = envioAt && envioAt.itens.orcamento;
    var mudouLinhas = sincr && moOrcAssinatura_((atual.dados || {}).linhas) !== moOrcAssinatura_(dados.linhas);
    if (mudouLinhas && itOrc && itOrc.travado) return { ok: false, erro: "TRAVADO_SYNC", envio: envioAt };
    var quem = String(sess.n || sess.u || "").slice(0, 80), v = atual ? (Number(atual.versao) || 0) + 1 : 1;
    var r = moSupa_("post", "orc_previas?on_conflict=obra_id", {
      obra_id: id, obra: String(p.obra || "").slice(0, 120), dados: dados, salvo_por: quem,
      salvo_em: new Date().toISOString(), versao: v
    }, { Prefer: "resolution=merge-duplicates,return=representation" }) || [];
    var retravou = false;
    if (mudouLinhas && itOrc) {
      itOrc.travado = true;
      envioAt.historico = (envioAt.historico || []).slice(-40);
      envioAt.historico.push({ acao: "edicao", item: "orcamento", por: quem, em: new Date().toISOString(), versao: v });
      try { moSupa_("patch", "orc_previas?obra_id=eq." + id, { envio: envioAt }); retravou = true; } catch (e) { console.log("orçamento: não retravou: " + e); }
    }
    return { ok: true, versao: v, salvo_por: quem, salvo_em: (r[0] || {}).salvo_em || new Date().toISOString(), retravou: retravou, envio: retravou ? envioAt : undefined };
  } finally { lock.releaseLock(); }
}

/* ------------------------ pós obra · férias dos empreiteiros (25/11/26) ------------------------
 * Aba ⚙ Configuração do pós obra: períodos de férias { resp, ini, fim, obs } guardados nas
 * Propriedades do script (chave POS_OBRA_FERIAS). Só ADM e MASTER leem e gravam. */
var MO_POS_FERIAS = "POS_OBRA_FERIAS";
function moPodeFerias_(sess) { var t = String(sess && (sess.t || sess.tipo) || "").toUpperCase(); return t === "ADM" || t === "MASTER" || ehAdm_(sess); }
function moPosFeriasLer_(sess) {
  if (!moPodeFerias_(sess)) return { ok: false, erro: "APENAS_ADM_MASTER" };
  var d = {}; try { d = JSON.parse(PropertiesService.getScriptProperties().getProperty(MO_POS_FERIAS) || "{}"); } catch (e) {}
  return { ok: true, ferias: d.ferias || [], em: d.em || "", por: d.por || "" };
}
function moPosFeriasSalvar_(sess, p) {
  if (!moPodeFerias_(sess)) return { ok: false, erro: "APENAS_ADM_MASTER" };
  if (ehTestes_(sess)) return { ok: false, erro: "MODO_TESTE" };
  if (!Array.isArray(p.ferias)) return { ok: false, erro: "FALTA_PARAM" };
  var dia = /^\d{4}-\d{2}-\d{2}$/, L = [];
  p.ferias.forEach(function (f) {
    f = f || {};
    var r = String(f.resp || "").trim().slice(0, 80), ini = String(f.ini || ""), fim = String(f.fim || "");
    if (!r || !dia.test(ini) || !dia.test(fim) || fim < ini) return;
    L.push({ resp: r, ini: ini, fim: fim, obs: String(f.obs || "").trim().slice(0, 200) });
  });
  L.sort(function (a, b) { return a.resp.localeCompare(b.resp) || a.ini.localeCompare(b.ini); });
  var txt = JSON.stringify({ ferias: L, em: new Date().toISOString(), por: sess.u || sess.nome || "" });
  if (txt.length > 8500) return { ok: false, erro: "MUITOS_PERIODOS" };
  PropertiesService.getScriptProperties().setProperty(MO_POS_FERIAS, txt);
  console.log("PÓS OBRA férias: " + (sess.u || "?") + " gravou " + L.length + " período(s)");
  return { ok: true, n: L.length };
}
