"""12/2026 — AÇÕES LIGADAS: a gravação de uma ação vai ao programa novo (POST /api/acao/<ação>) só se
ela estiver na lista que o programa novo devolve (GET /api/acoes/ligadas) e só no endereço novo.

O que este teste trava (roda o _chamarDireto DE VERDADE do app.js, com fetch de mentira):
  * ação desligada, lista vazia, lista que falhou ou endereço antigo = UM pedido ao Apps Script, com a
    mesma URL, o mesmo cabeçalho e o MESMO corpo de hoje (com o token);
  * ação ligada = POST /api/acao/<ação> com o crachá no cabeçalho X-Sessao e o corpo SEM o token;
  * o programa novo respondeu usarAntigo (ou 401) = nada foi gravado lá: repete no Apps Script, igual a hoje;
  * qualquer outra resposta do programa novo (inclusive erro depois de gravar) volta para a tela e NÃO
    repete no Apps Script (gravaria duas vezes);
  * leitura nunca consulta a lista; a lista é pedida uma vez só por página.
"""
import json, re, shutil, subprocess, pathlib
import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
NOVO = "portal.moraisengenhariaeconstrucao.com"


def _trechos():
    src = (RAIZ / "app.js").read_text(encoding="utf-8").replace("\r\n", "\n")
    api = re.search(r"^const API\s+=.*$", src, re.M).group(0)
    escrita = re.search(r"^const API_ESCRITA = .*?\nfunction urlDe\(action\)\{\n.*?\n\}\n", src, re.M | re.S).group(0)
    bloco = re.search(r"^/\* ===== AÇÕES LIGADAS.*?^/\* ===== FIM AÇÕES LIGADAS ===== \*/\n", src, re.M | re.S)
    assert bloco, "bloco AÇÕES LIGADAS delimitado no app.js"
    direto = re.search(r"^async function _chamarDireto\(payload, timeoutMs\)\{\n.*?^\}\n", src, re.M | re.S).group(0)
    return api, escrita, bloco.group(0), direto


def _rodar(host, chamadas, respostas):
    """chamadas: lista de payloads (em ordem). respostas: {url_ou_prefixo: [status, corpo] | 'ERRO'}."""
    api, escrita, bloco, direto = _trechos()
    prog = f"""
const location = {{ hostname: {json.dumps(host)} }};
function sessao(){{ return {{ token: 'TOK.assinado', u: 'ana' }}; }}
function atualizarToken(){{}}
const RESP = {json.dumps(respostas)};
const pedidos = [];
async function fetch(url, init) {{
  init = init || {{}};
  pedidos.push({{ url, method: init.method || 'GET', headers: init.headers || null, body: init.body === undefined ? null : init.body,
                  temSinal: !!init.signal }});
  const chave = Object.keys(RESP).find(k => url === k) || Object.keys(RESP).find(k => url.startsWith(k));
  const r = RESP[chave];
  if (!r || r === 'ERRO') throw new TypeError('Failed to fetch');
  return {{ ok: r[0] >= 200 && r[0] < 300, status: r[0], text: async () => JSON.stringify(r[1]), json: async () => r[1] }};
}}
{api}
{escrita}
{bloco}
{direto}
(async () => {{
  const saidas = [];
  for (const p of {json.dumps(chamadas)}) {{
    try {{ saidas.push(await _chamarDireto(p, 5000)); }} catch (e) {{ saidas.push({{ lancou: String(e.message) }}); }}
  }}
  console.log(JSON.stringify({{ pedidos, saidas, API, API_ESCRITA }}));
}})();
"""
    out = subprocess.run([NODE, "-e", prog], capture_output=True, text=True, timeout=30, encoding="utf-8")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


AS_OK = {"ok": True, "prop": "OBS", "tipo": "rich_text", "veio": "apps-script"}
NOVO_OK = {"ok": True, "prop": "OBS", "tipo": "rich_text"}
PEDIDO = {"action": "docUpdate", "pageId": "abc", "prop": "OBS", "valor": "x"}


def _como_hoje(r, pedido, url):
    """o pedido ao Apps Script é byte a byte o de hoje: POST text/plain com o token no corpo"""
    assert url == r["API_ESCRITA"]
    esperado = dict(pedido, token="TOK.assinado")
    return {"url": url, "method": "POST", "headers": {"Content-Type": "text/plain;charset=utf-8"},
            "body": json.dumps(esperado, ensure_ascii=False, separators=(",", ":")), "temSinal": True}


def _so_apps_script(r):
    return [p for p in r["pedidos"] if not p["url"].startswith("/api/")]


@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("ligadas", [
    [200, {"ok": True, "acoes": []}],                    # nada ligado (o normal hoje)
    [200, {"ok": True, "acoes": ["ligBaixa"]}],          # outra ação ligada
    [401, {"erro": "NAO_AUTORIZADO"}],                   # crachá recusado
    [500, {"erro": "x"}],
    "ERRO",                                              # sem rede / Worker fora
])
def test_desligada_vai_ao_apps_script_exatamente_como_hoje(ligadas):
    respostas = {"/api/acoes/ligadas": ligadas, "https://script.google.com/": [200, AS_OK], "/api/acao/": [200, NOVO_OK]}
    r = _rodar(NOVO, [dict(PEDIDO)], respostas)
    assert [p["url"] for p in r["pedidos"]] == ["/api/acoes/ligadas", r["API_ESCRITA"]]
    assert r["pedidos"][1] == _como_hoje(r, PEDIDO, r["API_ESCRITA"])
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_endereco_antigo_nunca_chama_o_programa_novo():
    respostas = {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["docUpdate"]}], "https://script.google.com/": [200, AS_OK]}
    r = _rodar("devmoraiseng.github.io", [dict(PEDIDO), dict(PEDIDO)], respostas)
    assert r["pedidos"] == [_como_hoje(r, PEDIDO, r["API_ESCRITA"])] * 2
    assert r["saidas"] == [AS_OK, AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_ligada_vai_ao_programa_novo_sem_token_no_corpo_e_lista_uma_vez_so():
    respostas = {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["docUpdate"]}], "/api/acao/docUpdate": [200, NOVO_OK],
                 "https://script.google.com/": [200, AS_OK]}
    r = _rodar(NOVO, [dict(PEDIDO), dict(PEDIDO, valor="y")], respostas)
    assert [p["url"] for p in r["pedidos"]] == ["/api/acoes/ligadas", "/api/acao/docUpdate", "/api/acao/docUpdate"]
    lista, nova = r["pedidos"][0], r["pedidos"][1]
    assert lista["method"] == "GET" and lista["headers"]["X-Sessao"] == "TOK.assinado"
    assert nova["method"] == "POST" and nova["headers"]["X-Sessao"] == "TOK.assinado" and nova["temSinal"]
    assert json.loads(nova["body"]) == PEDIDO, "mesmo corpo da tela, sem o token"
    assert "TOK" not in nova["body"]
    assert r["saidas"] == [NOVO_OK, NOVO_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("resposta", [
    [200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True, "motivo": "sábado"}],
    [404, {"ok": False, "erro": "ACAO_DESLIGADA", "usarAntigo": True}],    # desligaram depois que a página carregou
    [401, {"ok": False, "erro": "NAO_AUTORIZADO"}],                          # sessão recusada antes de qualquer coisa
])
def test_usar_antigo_repete_no_apps_script_igual_a_hoje(resposta):
    respostas = {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["docUpdate"]}], "/api/acao/docUpdate": resposta,
                 "https://script.google.com/": [200, AS_OK]}
    r = _rodar(NOVO, [dict(PEDIDO)], respostas)
    assert [p["url"] for p in r["pedidos"]] == ["/api/acoes/ligadas", "/api/acao/docUpdate", r["API_ESCRITA"]]
    assert _so_apps_script(r) == [_como_hoje(r, PEDIDO, r["API_ESCRITA"])]
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("resposta, saida", [
    ([500, {"ok": False, "erro": "GRAVACAO_PARCIAL", "detalhe": "x"}], {"ok": False, "erro": "GRAVACAO_PARCIAL", "detalhe": "x"}),
    ([200, {"ok": False, "erro": "APENAS_ADM"}], {"ok": False, "erro": "APENAS_ADM"}),
    ([200, {"ok": False, "erro": "MODO_TESTE"}], {"ok": False, "erro": "MODO_TESTE"}),
    ("ERRO", {"lancou": "Failed to fetch"}),             # não se sabe se gravou: falha como falharia hoje, sem repetir
])
def test_resposta_do_programa_novo_nunca_repete_no_apps_script(resposta, saida):
    respostas = {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["docUpdate"]}], "/api/acao/docUpdate": resposta,
                 "https://script.google.com/": [200, AS_OK]}
    r = _rodar(NOVO, [dict(PEDIDO)], respostas)
    assert _so_apps_script(r) == []
    assert r["saidas"] == [saida]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_leitura_nunca_consulta_a_lista():
    respostas = {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["agenda"]}], "https://script.google.com/": [200, {"ok": True}]}
    r = _rodar(NOVO, [{"action": "agenda"}], respostas)
    assert [p["url"] for p in r["pedidos"]] == [r["API"]]
    assert r["saidas"] == [{"ok": True}]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_obra_end_validar_sai_pela_leitura_e_mesmo_assim_vai_ao_programa_novo_quando_ligada():
    """11/12: o obraEndValidar é da implantação de LEITURA (MapaObras): desligado vai à API de leitura como hoje,
    ligado vai ao programa novo (antes ficava preso no antigo porque o filtro era ehAcaoDeEscrita)."""
    ped = {"action": "obraEndValidar", "pageId": "abc"}
    ok = {"ok": True, "validado": True}
    desl = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                     "https://script.google.com/": [200, ok]})
    assert [p["url"] for p in desl["pedidos"]] == ["/api/acoes/ligadas", desl["API"]]
    lig = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["obraEndValidar"]}],
                                    "/api/acao/obraEndValidar": [200, ok], "https://script.google.com/": [200, {"ok": False}]})
    assert [p["url"] for p in lig["pedidos"]] == ["/api/acoes/ligadas", "/api/acao/obraEndValidar"]
    assert lig["saidas"] == [ok]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_acao_nao_portada_nunca_vai_ao_programa_novo_mesmo_que_a_lista_diga():
    ped = {"action": "vendaUpdate", "pageId": "abc", "prop": "X", "valor": "1"}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["vendaUpdate"]}],
                                  "https://script.google.com/": [200, AS_OK]})
    assert [p["url"] for p in r["pedidos"] if p["url"].startswith("/api/acao/")] == []
    assert r["saidas"] == [AS_OK]


def test_lista_do_portal_igual_as_acoes_do_programa_novo():
    """a lista ACOES_PROGRAMA_NOVO do app.js = as ações das migrations 0010 (11 do lote 1), 0015 (3 do lote 2) e 0016 (docBaixa, as 4 leituras e as 3 gravações de Atividades), 0020 e 0021 do PORTAL-API"""
    src = (RAIZ / "app.js").read_text(encoding="utf-8")
    bloco = re.search(r"const ACOES_PROGRAMA_NOVO = new Set\(\[(.*?)\]\);", src, re.S).group(1)
    assert sorted(re.findall(r'"(\w+)"', bloco)) == sorted([
        "me", "renovarSessao",  # 18/12: sessão sem o Apps Script (PORTAL-API 0215)
        "ligBaixa", "ligExcluir", "ligUpdate", "docUpdate", "docExcluir", "posObraAtvUpdate",
        "posObraRetornoExcluir", "posObraAtvExcluir", "posObraUpdate", "obraAtvUpdate", "obraEndValidar",
        "ligCriar", "posObraServicoNovo", "opStatus", "docBaixa", "atvMinhas", "atvOutras", "atvEquipe", "atvDelta",
        "atvUpdate", "atvCriar", "atvOp", "docAnexar", "posObraAnexar", "ligAnexar",
        "atvAbrir", "atvComentarios", "atvComentarioNovo", "atvComentarioExcluir", "atvAnexoUrl",
        "blocos", "blocoUpdate", "blocoNovo", "blocoExcluir", "blocoMover", "blocoAnexar", "blocoAnexarUrl", "blocoAnexarDoSupa",
        "atvAlertas", "atvMural", "atvMuralCheck", "atvMuralVisivel", "ckLista", "ckCriar", "ckMarcar", "ckExcluir",
        "atvModelos", "atvModeloUpdate", "atvModeloExcluir", "atvModeloCriar", "aniversariantes", "atvLote", "ligVendaUpdate", "procLista", "procLote", "procCriar", "procUpdate", "simsPropostaStatus", "simsStatusInternoAcao",
        # 0020 (Correções de Projeto e Logins) e 0021 (Analista de Projetos)
        "corrVersao", "corrLista", "corrEnviarPreparar", "corrEnviar", "corrCancelar", "corrRefazer", "corrOk",
        "corrExcluir", "loginsLista", "loginSalvar", "loginSenha",
        "analistaVersao", "analistaRegras", "analistaLer", "analistaLaudo", "analistaRetorno", "analistaPropostas",
        "analistaDecidir", "analistaEnviarPreparar", "analistaEnviar", "analistaTarefa", "analistaCancelar",
        "analistaAprendidas", "analistaDesfazer",
        # restante sem Apps Script (PORTAL-API #10: 0032 e 0033)
        "obraUpdate", "obraConta", "obraVivo", "contasBancarias", "contasTodas", "contaAparece", "investidores",
        "investidoresSensiveis", "investidorUpdate", "obraAtvCheck", "obraAtvConteudo", "obraAtvAcao",
        "updateVenda", "baixa", "obra", "excluirVenda", "posObra", "posObraSensiveis",
        "comentarios", "comentarioNovo", "usuarios", "titulos", "novaOpcao", "posObraSchema", "posObraArquivos", "posObraValidarAdm", "posObraBoot", "agendaLink",
        "mpVersao", "mpCiclos", "mpCiclo", "mpImportarBook", "mpPessoa",
        "bfVersao", "bfBoot", "bfSegurar", "bfAtualizar", "afVersao", "afBoot", "afHistorico", "afValidar", "afExcecao",
        "afManualSalvar", "afManualDesativar", "afReprocessar", "adCfgLer", "adCfgSalvar",
        "simsLista", "simsUnidades", "simsPropostas", "simsContato", "simsPropostaObsNova", "simsPropostaFluxo", "simsPropostasSetup",
        "orcCatalogo", "orcPreviaLer", "orcPreviaSalvar",
        "diarioVersao", "diarioLer", "diarioEquipe", "diarioEnviar", "diarioExcluir", "diarioCheck", "diarioConfig",
        "posFeriasLer", "posFeriasSalvar", "analiseInsumoObras", "analiseDetalheObra", "analiseDados",
        "escritorioVersao", "escritorioBoot", "escritorioRodar", "escritorioPdf", "escritorioResolver", "escritorioReabrir",
        "obraNova",
        "ligResponsaveis", "ligAtividades", "ligArquivo", "aoVivoConfig", "forcarAtualizacao", "orcSyncLerAgora",
        "docObra", "docAtividades", "docAgendaLink",
        "posObraNovo", "posObraEndereco", "posObraPendencias", "posObraValidar",
        "obraProprietario", "obraComentarios", "obraComentarioNovo", "obraAtvConteudoLote",
        "atvOutraAbrir", "atvOutraGravar", "atvOutraConteudo", "atvOutraCheck",
        "obraAtvTexto", "obraAtvAnexo", "obraAtvArquivos", "obraAtvTirar", "atvDetalhe", "atvObsProjeto",
        # 15/12: obraLigacoes (0065), a chave já estava em novo e a tela não mandava
        "obraLigacoes",
        # 15/12: Visualizador 3D (PORTAL-API 0085); modelo3dParte fica no Apps Script
        "modelo3d", "modelo3dInfo", "modelo3dLayout", "modelo3dExcluir", "modelo3dSo", "modelo3dFontes",
        # Ligações: dados protegidos do banco (PORTAL-API 0056)
        "ligSensiveis", "ligVendasSensiveis",
        # Reserva dos Ipês pelo emulador do Apps Script (PORTAL-API 0060)
        "simsVendasCond", "simsVendaSalvar", "simsVendaSalvarVarios", "simsVendaLink", "simsVendaArquivos",
        "simsVendaComparar", "simsVendaAplicar", "simsReservasVencendo", "simsReservaAdiar", "simsReservaReabrir",
        "simsDetalheRapido", "simsLinkRapido", "tiposCasa", "tipoCasaSalvar", "vendasBuscaSens",
        # aba Simulações pelo emulador, PDF pelo Browser Rendering e e-mails pela Gmail API (PORTAL-API 0142)
        "simsPropostaAlterar", "simsSimAlterar", "simsUnidadeUpdate", "simsRefazer", "simsDiag",
        "simsPropostaPdf", "simsPropostaEmail", "simsEnviarCorrespondente",
        "simsPropostaDetalhe", "simsPropostaLink", "simsEmailsNovos",
        # Configurações › Investidores (PORTAL-MORAIS #464, PORTAL-API 0130)
        "invLista", "invSalvar", "corretoresLista", "corretorNovo", "pixSinalPrevia", "pixSinalGerar", "pixContaAlterar",
        "propFluxoLista", "propFluxoRegistrar", "propFluxoEscolher", "propFluxoTirar", "vendaFluxosSimulados",
        "propFluxoSalvos", "propFluxoSalvar", "propFluxoApagar"])


LOCAL = "local-00000000-0000-4000-8000-000000000001"


@pytest.mark.parametrize("ped", [
    {"action": "posObraAnexar", "pageId": LOCAL, "nome": "foto.jpg"},
    {"action": "ligUpdate", "pageId": LOCAL, "prop": "STATUS", "valor": "x"},
    {"action": "posObraServicoNovo", "props": [{"prop": "PÓS OBRA", "valor": [LOCAL]}], "pageId": "abc"},
])
def test_id_provisorio_nunca_vai_ao_apps_script(ped):
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                  "https://script.google.com/": [200, AS_OK]})
    assert [p for p in r["pedidos"] if p["url"].startswith("https://script.google.com/")] == []
    assert r["saidas"] == [{"ok": False, "erro": "PAGINA_AINDA_NAO_COPIADA"}]


def test_id_normal_e_parecido_seguem_ao_apps_script():
    for ped in ({"action": "posObraAnexar", "pageId": "abc"}, {"action": "ligUpdate", "pageId": "x", "valor": "local-casa"}):
        r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                      "https://script.google.com/": [200, AS_OK]})
        assert r["saidas"] == [AS_OK]


# ---- destroca: o "criou?" e as criações reenviadas perguntam primeiro ao programa novo ----
CRIADO = {"ok": True, "id": "local-00000000-0000-4000-8000-000000000001", "obra": "X", "conc": "SANEAGO"}
CRIACAO = {"action": "ligCriar", "obra": "X", "conc": "SANEAGO", "opId": "k1"}


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_criacao_reenviada_depois_da_destroca_devolve_o_que_o_novo_criou_sem_ir_ao_apps_script():
    r = _rodar(NOVO, [dict(CRIACAO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                       "/api/acao/opStatus": [200, {"ok": True, "achado": True, "resultado": CRIADO, "andando": False}],
                                       "https://script.google.com/": [200, AS_OK]})
    assert _so_apps_script(r) == []
    assert r["saidas"] == [CRIADO]
    pedido = [p for p in r["pedidos"] if p["url"] == "/api/acao/opStatus"][0]
    assert json.loads(pedido["body"]) == {"opId": "k1"}


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_criacao_andando_no_novo_responde_ocupado():
    r = _rodar(NOVO, [dict(CRIACAO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                       "/api/acao/opStatus": [200, {"ok": True, "achado": False, "resultado": None, "andando": True}],
                                       "https://script.google.com/": [200, AS_OK]})
    assert _so_apps_script(r) == []
    assert r["saidas"] == [{"ok": False, "erro": "BACKEND_OCUPADO"}]


@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("resposta", [[200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}],
                                      [500, {"erro": "x"}], [404, {"ok": False, "erro": "NAO_ENCONTRADO"}], "ERRO"])
def test_criacao_que_o_novo_nao_conhece_segue_ao_apps_script(resposta):
    r = _rodar(NOVO, [dict(CRIACAO), {"action": "ligCriar", "obra": "Y", "conc": "SANEAGO"}],
               {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}], "/api/acao/opStatus": resposta,
                "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK, AS_OK]
    # sem opId não há o que perguntar
    assert len([p for p in r["pedidos"] if p["url"] == "/api/acao/opStatus"]) == 1


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_op_status_pergunta_ao_novo_mesmo_desligado_e_cai_no_apps_script_se_ele_nao_souber():
    ped = {"action": "opStatus", "opId": "k1"}
    achou = {"ok": True, "achado": True, "resultado": CRIADO, "andando": False}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/opStatus": [200, achou], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [achou] and _so_apps_script(r) == []
    for resp in ([200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}], [500, {"ok": False, "erro": "X"}], "ERRO"):
        r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                       "/api/acao/opStatus": resp, "https://script.google.com/": [200, AS_OK]})
        assert r["saidas"] == [AS_OK]
    # no endereço antigo nada muda
    r = _rodar("devmoraiseng.github.io", [dict(ped), dict(CRIACAO)], {"https://script.google.com/": [200, AS_OK]})
    assert [p for p in r["pedidos"] if p["url"].startswith("/api/")] == []



@pytest.mark.skipif(not NODE, reason="node ausente")
def test_leitura_de_atividades_ligada_vai_ao_programa_novo_e_desligada_ao_apps_script():
    ped = {"action": "atvMinhas", "comOutras": True, "comCks": True}
    novo = {"ok": True, "me": "x", "atividades": [], "pessoas": [], "opcoes": {}, "outras": {"ok": True, "itens": []}}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["atvMinhas"]}],
                                   "/api/acao/atvMinhas": [200, novo], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [novo] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


# ---- tela Atividades gravando: criar pergunta ao atvOp (todo logado pode), editar segue a chave ----
ATV_CRIADA = {"ok": True, "id": LOCAL, "pageId": LOCAL, "atividade": {"id": LOCAL, "titulo": "Nova"}}
ATV_CRIACAO = {"action": "atvCriar", "titulo": "Nova", "resp": ["e0"], "opId": "c1"}


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_atv_criar_desligada_pergunta_ao_atv_op_antes_do_apps_script():
    achou = {"ok": True, "achado": True, "resultado": ATV_CRIADA, "andando": False}
    r = _rodar(NOVO, [dict(ATV_CRIACAO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                           "/api/acao/atvOp": [200, achou], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [ATV_CRIADA] and _so_apps_script(r) == []
    assert [p["url"] for p in r["pedidos"] if p["url"].startswith("/api/acao/")] == ["/api/acao/atvOp"], "não usa o opStatus (acesso PÓS OBRA)"
    andando = {"ok": True, "achado": False, "resultado": None, "andando": True}
    r = _rodar(NOVO, [dict(ATV_CRIACAO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                           "/api/acao/atvOp": [200, andando], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [{"ok": False, "erro": "EM_ANDAMENTO"}] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ATV_CRIACAO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                           "/api/acao/atvOp": [200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}],
                                           "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_atv_op_pergunta_sempre_ao_novo_e_cai_no_apps_script_se_ele_nao_souber():
    ped = {"action": "atvOp", "opId": "c1"}
    achou = {"ok": True, "achado": True, "resultado": ATV_CRIADA, "andando": False}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, achou], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [achou] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_atv_update_da_recem_criada_vai_ao_novo_quando_ligada_e_nunca_ao_apps_script():
    ped = {"action": "atvUpdate", "pageId": LOCAL, "campo": "fim", "valor": "2026-12-31"}
    ok = {"ok": True, "pageId": LOCAL, "atividade": {"id": LOCAL}}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["atvUpdate"]}],
                                   "/api/acao/atvUpdate": [200, ok], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [ok] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [{"ok": False, "erro": "PAGINA_AINDA_NAO_COPIADA"}] and _so_apps_script(r) == []


def test_criacao_de_atividade_com_comentario_ou_anexo_avisa_o_programa_novo():
    """o programa novo devolve id provisório; o comentário/anexo seguinte vai ao Apps Script, que não o conhece"""
    src = (RAIZ / "atividades.html").read_text(encoding="utf-8")
    corpo = re.search(r"async function criarEmSegundoPlano\(payload,extra\)\{(.*?)\n\}", src, re.S).group(1)
    pre = corpo.split("criarRF(")[0]
    assert "payload.comExtras=true" in pre
    for campo in ("extra.texto", "extra.arquivos"):
        assert campo in pre
    # 18/12: fotos da descrição não vão mais pelo Apps Script — fila de anexos do editor depois de criar
    assert "extra.anexosDescricao" not in pre and "EditorBlocos.anexarEmFila(r.atividade.id,extra.arquivosDesc)" in corpo


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_anexo_ligado_vai_ao_programa_novo_com_o_arquivo_e_desligado_ao_apps_script():
    ped = {"action": "docAnexar", "pageId": "abc", "prop": "CERTIDÃO", "filename": "a.pdf", "mimeType": "application/pdf",
           "dataBase64": "JVBERi0x"}
    ok = {"ok": True, "enfileirado": True, "nome": "a.pdf"}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["docAnexar"]}],
                                   "/api/acao/docAnexar": [200, ok], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [ok] and _so_apps_script(r) == []
    enviado = json.loads([p for p in r["pedidos"] if p["url"] == "/api/acao/docAnexar"][0]["body"])
    assert enviado["dataBase64"] == "JVBERi0x" and "token" not in enviado
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_anexo_reenviado_depois_da_destroca_pergunta_ao_novo_antes_de_anexar_de_novo():
    ped = {"action": "posObraAnexar", "pageId": "abc", "prop": "FOTOS", "dataBase64": "eA==", "opId": "a1"}
    feito = {"ok": True, "enfileirado": True, "nome": "f.jpg"}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": True, "achado": True, "resultado": feito, "andando": False}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [feito] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


# ---- abrir atividade e comentários (0024): ligado vai ao novo; o comentário retomado depois da destroca pergunta antes ----
@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("ped", [
    {"action": "atvComentarioNovo", "pageId": "abc", "texto": "oi", "opId": "m1", "retomada": True},
    {"action": "blocoAnexarDoSupa", "pageId": "abc", "arquivos": [{"nome": "a", "caminho": "notion/up/abc/a"}], "opId": "m1"},
])
def test_comentario_retomado_depois_da_destroca_pergunta_ao_novo_antes_de_comentar_de_novo(ped):
    feito = {"ok": True, "pageId": "abc", "id": "s9"}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": True, "achado": True, "resultado": feito, "andando": False}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [feito] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": True, "achado": False, "resultado": None, "andando": True}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [{"ok": False, "erro": "EM_ANDAMENTO"}] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}],
                                   "/api/acao/atvOp": [200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True}],
                                   "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_abrir_atividade_ligada_vai_ao_novo_e_desligada_ao_apps_script():
    ped = {"action": "atvAbrir", "pageId": "abc"}
    aberta = {"ok": True, "pageId": "abc", "atividade": {"id": "abc"}, "podeEditar": True, "comentarios": [], "conteudo": {"blocos": []}}
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": ["atvAbrir"]}],
                                   "/api/acao/atvAbrir": [200, aberta], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [aberta] and _so_apps_script(r) == []
    r = _rodar(NOVO, [dict(ped)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}], "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]


# ---- arquivo da VENDAS (upload_) pelo /api/upload: direto ao Storage; desligado = Apps Script como hoje ----
UP = {"action": "upload", "pageId": "abc", "prop": "CONTRATO", "filename": "c.pdf", "mimeType": "application/pdf", "dataBase64": "JVBERg=="}
UP_INI = {"ok": True, "upload_id": "00000000-0000-4000-8000-000000000001", "url": "https://sb/storage/v1/object/upload/sign/anexos/x?token=u", "metodo": "PUT"}


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_upload_da_vendas_vai_direto_ao_storage_no_endereco_novo():
    r = _rodar(NOVO, [dict(UP)], {"/api/upload/iniciar": [200, UP_INI], "https://sb/": [200, {}],
                                  "/api/upload/concluir": [200, {"ok": True, "enfileirado": True, "nome": "c.pdf", "arquivo_id": 1}],
                                  "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [{"ok": True, "nome": "c.pdf"}] and _so_apps_script(r) == [p for p in r["pedidos"] if p["url"].startswith("https://sb/")]
    ini = [p for p in r["pedidos"] if p["url"] == "/api/upload/iniciar"][0]
    assert json.loads(ini["body"]) == {"apelido": "vendas", "pagina": "abc", "coluna": "CONTRATO", "nome": "c.pdf", "tamanho": 4, "tipo": "application/pdf"}
    assert ini["headers"]["X-Sessao"] == "TOK.assinado"
    put = [p for p in r["pedidos"] if p["url"].startswith("https://sb/")][0]
    assert put["method"] == "PUT" and put["headers"] == {"Content-Type": "application/pdf"}
    assert json.loads([p for p in r["pedidos"] if p["url"] == "/api/upload/concluir"][0]["body"]) == {"upload_id": UP_INI["upload_id"]}


@pytest.mark.skipif(not NODE, reason="node ausente")
@pytest.mark.parametrize("iniciar", [[404, {"ok": False, "erro": "UPLOAD_DESLIGADO", "usarAntigo": True}],
                                     [422, {"ok": False, "erro": "RECUSADO"}], "ERRO"])
def test_upload_desligado_ou_recusado_antes_do_envio_vai_ao_apps_script(iniciar):
    r = _rodar(NOVO, [dict(UP)], {"/api/upload/iniciar": iniciar, "https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK]
    assert not any(p["url"].startswith("https://sb/") for p in r["pedidos"])


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_upload_que_falhou_depois_do_envio_nao_repete_no_apps_script():
    for put, concluir, erro in [([500, {}], None, "UPLOAD_FALHOU (500)"), ([200, {}], [409, {"ok": False, "erro": "ARQUIVO_NAO_CHEGOU"}], "ARQUIVO_NAO_CHEGOU")]:
        resp = {"/api/upload/iniciar": [200, UP_INI], "https://sb/": put, "https://script.google.com/": [200, AS_OK]}
        if concluir: resp["/api/upload/concluir"] = concluir
        r = _rodar(NOVO, [dict(UP)], resp)
        assert r["saidas"] == [{"ok": False, "erro": erro}]
        assert not any(p["url"].startswith("https://script.google.com/") for p in r["pedidos"])


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_upload_no_endereco_antigo_segue_como_hoje():
    r = _rodar("devmoraiseng.github.io", [dict(UP)], {"https://script.google.com/": [200, AS_OK]})
    assert r["saidas"] == [AS_OK] and not any(p["url"].startswith("/api/") for p in r["pedidos"])


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_upload_com_substituir_so_com_o_servidor_que_entende():
    fim = {"/api/upload/concluir": [200, {"ok": True, "enfileirado": True, "nome": "c.pdf", "arquivo_id": 1}],
           "https://sb/": [200, {}], "https://script.google.com/": [200, AS_OK]}
    # servidor com a 0027: ecoa substituir:true, a lista vai junto e o envio segue
    r = _rodar(NOVO, [dict(UP, substituir=["velho.pdf", ""])], {"/api/upload/iniciar": [200, dict(UP_INI, substituir=True)], **fim})
    assert r["saidas"] == [{"ok": True, "nome": "c.pdf"}]
    ini = [p for p in r["pedidos"] if p["url"] == "/api/upload/iniciar"][0]
    assert json.loads(ini["body"])["substituir"] == ["velho.pdf"]
    # sem o eco: Apps Script, sem ter enviado nada ao Storage
    r = _rodar(NOVO, [dict(UP, substituir=["velho.pdf"])], {"/api/upload/iniciar": [200, UP_INI], **fim})
    assert r["saidas"] == [AS_OK] and not any(p["url"].startswith("https://sb/") for p in r["pedidos"])


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_criacao_com_comentario_vai_ao_novo_so_com_atvComentarioNovo_ligado_e_sem_anexo_na_descricao():
    src = (RAIZ / "atividades.html").read_text(encoding="utf-8")
    corpo = re.search(r"async function criarEmSegundoPlano\(payload,extra\)\{(.*?)\n\}", src, re.S).group(1)
    trecho = corpo[corpo.index("const temCom"):corpo.index("payload.comExtras=true;") + len("payload.comExtras=true;")]
    casos = [({"texto": "oi"}, ["atvComentarioNovo"], False), ({"texto": "oi"}, [], True),
             ({"arquivos": [{}]}, ["atvComentarioNovo"], False), ({"texto": "oi", "arquivosDesc": [{}]}, ["atvComentarioNovo"], False),
             ({"arquivosDesc": [{}]}, ["atvComentarioNovo"], False), ({}, [], False), (None, [], False)]
    js = ("(async()=>{const out=[];for(const [extra,lig] of " + json.dumps([[c[0], c[1]] for c in casos]) + "){"
          "const acoesLigadas=async()=>lig;const payload={};" + trecho + "out.push(!!payload.comExtras);}"
          "console.log(JSON.stringify(out));})()")
    saida = subprocess.run([NODE, "-e", js], capture_output=True, text=True, check=True).stdout
    assert json.loads(saida) == [c[2] for c in casos]
