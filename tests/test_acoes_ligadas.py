"""25/12/2026 — NO ENDEREÇO NOVO NADA VAI AO APPS SCRIPT (roda o _chamarDireto DE VERDADE do app.js, com fetch de mentira).

  * toda ação sai em POST /api/acao/<ação>, com o crachá no X-Sessao e sem o token no corpo, esteja ou não na lista;
  * lista fora do ar não muda o caminho e a falha não fica guardada;
  * usarAntigo, 401, 404 e upload recusado voltam como erro para a tela, sem repetir em lugar nenhum;
  * mapas. (página pública) também não fala com o Apps Script; o endereço antigo (github.io) segue como sempre.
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


AS_OK = {"ok": True, "veio": "apps-script"}
NOVO_OK = {"ok": True, "prop": "OBS", "tipo": "rich_text"}
PEDIDO = {"action": "docUpdate", "pageId": "abc", "prop": "OBS", "valor": "x"}
GOOGLE = {"https://script.google.com/": [200, AS_OK]}
UP = {"action": "upload", "pageId": "abc", "prop": "CONTRATO", "filename": "c.pdf", "mimeType": "application/pdf", "dataBase64": "JVBERg=="}
pytestmark = pytest.mark.skipif(not NODE, reason="node ausente")


def _google(r):
    return [p for p in r["pedidos"] if "script.google" in p["url"]]


@pytest.mark.parametrize("ligadas", [[200, {"ok": True, "acoes": []}], [200, {"ok": True, "acoes": ["docUpdate"]}],
                                     [401, {"erro": "NAO_AUTORIZADO"}], [500, {"erro": "x"}], "ERRO"])
def test_vai_sempre_ao_programa_novo(ligadas):
    r = _rodar(NOVO, [dict(PEDIDO)], {"/api/acoes/ligadas": ligadas, "/api/acao/": [200, NOVO_OK], **GOOGLE})
    ult = r["pedidos"][-1]
    assert ult["url"] == "/api/acao/docUpdate" and ult["headers"]["X-Sessao"] == "TOK.assinado"
    assert json.loads(ult["body"]) == PEDIDO
    assert r["saidas"] == [NOVO_OK] and not _google(r)


def test_lista_boa_e_pedida_uma_vez_e_a_falha_nao_fica_guardada():
    for lig, n in (([200, {"ok": True, "acoes": []}], 1), ("ERRO", 4)):
        r = _rodar(NOVO, [dict(PEDIDO)] * 2, {"/api/acoes/ligadas": lig, "/api/acao/": [200, NOVO_OK]})
        assert len([p for p in r["pedidos"] if p["url"] == "/api/acoes/ligadas"]) == n


@pytest.mark.parametrize("resposta,erro", [
    ([200, {"ok": False, "erro": "USAR_ANTIGO", "usarAntigo": True, "motivo": "sem copia"}], "AINDA_NAO_LIBERADO: sem copia"),
    ([404, {"ok": False, "erro": "ACAO_DESLIGADA", "usarAntigo": True}], "AINDA_NAO_LIBERADO"),
    ([404, {"ok": False, "erro": "NAO_ENCONTRADO"}], "NAO_ENCONTRADO"),
    ([401, {"ok": False, "erro": "ACESSO_CORTADO"}], "ACESSO_CORTADO"),
    ([500, {"ok": False, "erro": "ERRO_API"}], "ERRO_API"),
])
def test_recusa_volta_para_a_tela_e_nao_repete(resposta, erro):
    r = _rodar(NOVO, [dict(PEDIDO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}], "/api/acao/": resposta, **GOOGLE})
    assert r["saidas"][0]["ok"] is False and r["saidas"][0]["erro"] == erro
    assert len([p for p in r["pedidos"] if p["url"].startswith("/api/acao/")]) == 1 and not _google(r)


def test_sem_rede_lanca_e_nao_repete():
    r = _rodar(NOVO, [dict(PEDIDO)], {"/api/acoes/ligadas": [200, {"ok": True, "acoes": []}], "/api/acao/": "ERRO", **GOOGLE})
    assert r["saidas"] == [{"lancou": "Failed to fetch"}] and not _google(r)


@pytest.mark.parametrize("iniciar,erro", [([404, {"ok": False, "erro": "UPLOAD_DESLIGADO", "usarAntigo": True}], "AINDA_NAO_LIBERADO"),
                                          ([422, {"ok": False, "erro": "RECUSADO"}], "RECUSADO"), ("ERRO", "UPLOAD_FALHOU")])
def test_upload_recusado_volta_para_a_tela(iniciar, erro):
    r = _rodar(NOVO, [dict(UP)], {"/api/upload/iniciar": iniciar, **GOOGLE})
    assert r["saidas"][0]["erro"] == erro and not _google(r)


def test_endereco_publico_nao_fala_com_o_apps_script():
    r = _rodar("mapas.moraisengenhariaeconstrucao.com", [dict(PEDIDO)], GOOGLE)
    assert r["pedidos"] == [] and r["saidas"][0]["erro"] == "AINDA_NAO_LIBERADO"


def test_endereco_antigo_segue_no_apps_script():
    r = _rodar("devmoraiseng.github.io", [dict(PEDIDO)], GOOGLE)
    assert [p["url"] for p in r["pedidos"]] == [r["API_ESCRITA"]] and r["saidas"] == [AS_OK]
