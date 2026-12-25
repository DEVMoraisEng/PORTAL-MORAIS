"""13/12/2026 — RESERVA NA AWS DAS AÇÕES PESADAS (PORTAL-API motor_pesado.js): o lado da tela.

O /ligadas (de /api/acoes e de /api/venda) só traz "motor": {modo, pesadas} quando o modo não é o padrão.
O que este teste trava (roda o código DE VERDADE do app.js e do venda-dossie.js, com fetch de mentira):
  * sem motor no /ligadas (padrão cloudflare): UM pedido, sem X-Motor, e 503 vira erro como hoje (não repete);
  * modo auto + ação pesada + 503 sem JSON (a Cloudflare recusou, 1102): repete UMA vez com "X-Motor: aws" e,
    na mesma página, as próximas pesadas já vão com o cabeçalho;
  * 503 com JSON (resposta do próprio programa) nunca repete; ação que não é pesada nunca repete;
  * modo aws: a tela não muda nada (o servidor repassa sozinho).
"""
import json, re, shutil, subprocess, pathlib

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NODE = shutil.which("node")
NOVO = "portal.moraisengenhariaeconstrucao.com"
RECUSA_CF = "<html>error code: 1102</html>"


def _fetch_falso(respostas):
    """respostas: {url: [[status, corpo_texto], ...]} consumidas em ordem (a última repete)"""
    return f"""
const RESP = {json.dumps(respostas)};
const pedidos = [];
async function fetch(url, init) {{
  init = init || {{}};
  pedidos.push({{ url, method: init.method || 'GET', headers: init.headers || null }});
  const fila = RESP[url];
  if (!fila) throw new TypeError('Failed to fetch');
  const r = fila.length > 1 ? fila.shift() : fila[0];
  return {{ ok: r[0] >= 200 && r[0] < 300, status: r[0], text: async () => r[1], json: async () => JSON.parse(r[1]) }};
}}
"""


def _rodar_app(ligadas, respostas, acoes):
    src = (RAIZ / "app.js").read_text(encoding="utf-8").replace("\r\n", "\n")
    bloco = re.search(r"^/\* ===== AÇÕES LIGADAS.*?^/\* ===== FIM AÇÕES LIGADAS ===== \*/\n", src, re.M | re.S).group(0)
    resp = dict(respostas); resp["/api/acoes/ligadas"] = [[200, json.dumps(ligadas)]]
    prog = f"""
const location = {{ hostname: {json.dumps(NOVO)} }};
function sessao(){{ return {{ token: 'TOK.assinado', u: 'ana' }}; }}
{_fetch_falso(resp)}
{bloco}
(async () => {{
  const saidas = [];
  for (const a of {json.dumps(acoes)}) {{
    try {{ saidas.push(await _acaoNoProgramaNovoPost(a, {{ action: a, x: 1 }})); }} catch (e) {{ saidas.push({{ lancou: String(e.message) }}); }}
  }}
  console.log(JSON.stringify({{ pedidos, saidas }}));
}})();
"""
    # a lista é lida antes (como faz _acaoNoProgramaNovo)
    prog = prog.replace("const saidas = [];", "const saidas = []; await acoesLigadas();", 1)
    out = subprocess.run([NODE, "-e", prog], capture_output=True, text=True, timeout=30, encoding="utf-8")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def _post(r, nome):
    return [p for p in r["pedidos"] if p["url"] == "/api/acao/" + nome]


AUTO = {"ok": True, "acoes": ["simsVendasCond", "obraUpdate"], "motor": {"modo": "auto", "pesadas": ["simsVendasCond"]}}
PADRAO = {"ok": True, "acoes": ["simsVendasCond", "obraUpdate"]}
OK = json.dumps({"ok": True, "linhas": 3})


def test_app_padrao_nao_repete_e_nao_manda_x_motor():
    r = _rodar_app(PADRAO, {"/api/acao/simsVendasCond": [[503, RECUSA_CF]]}, ["simsVendasCond"])
    ps = _post(r, "simsVendasCond")
    assert len(ps) == 1 and "X-Motor" not in ps[0]["headers"]
    assert r["saidas"] == [{"lancou": "RESPOSTA_INVALIDA (503)"}]


def test_app_auto_repete_uma_vez_na_aws_e_as_proximas_ja_vao_para_la():
    r = _rodar_app(AUTO, {"/api/acao/simsVendasCond": [[503, RECUSA_CF], [200, OK]]}, ["simsVendasCond", "simsVendasCond"])
    ps = _post(r, "simsVendasCond")
    assert [p["headers"].get("X-Motor") for p in ps] == [None, "aws", "aws"]
    assert ps[1]["headers"]["X-Sessao"] == "TOK.assinado"
    assert r["saidas"] == [{"ok": True, "linhas": 3}, {"ok": True, "linhas": 3}]


def test_app_auto_sem_recusa_da_cloudflare_nao_repete():
    # 503 com JSON = resposta do programa (não é o 1102); 200 normal; ação que não é pesada
    r = _rodar_app(AUTO, {"/api/acao/simsVendasCond": [[503, json.dumps({"ok": False, "erro": "X"})]],
                          "/api/acao/obraUpdate": [[503, RECUSA_CF]]}, ["simsVendasCond", "obraUpdate"])
    assert len(_post(r, "simsVendasCond")) == 1 and len(_post(r, "obraUpdate")) == 1
    assert r["saidas"][0] == {"ok": False, "erro": "X"}
    assert r["saidas"][1] == {"lancou": "RESPOSTA_INVALIDA (503)"}


def test_app_auto_a_aws_tambem_recusou_nao_repete_de_novo():
    r = _rodar_app(AUTO, {"/api/acao/simsVendasCond": [[503, RECUSA_CF]]}, ["simsVendasCond"])
    assert len(_post(r, "simsVendasCond")) == 2
    assert r["saidas"] == [{"lancou": "RESPOSTA_INVALIDA (503)"}]


def test_app_modo_aws_a_tela_nao_muda_nada():
    lig = {"ok": True, "acoes": ["simsVendasCond"], "motor": {"modo": "aws", "pesadas": ["simsVendasCond"]}}
    r = _rodar_app(lig, {"/api/acao/simsVendasCond": [[503, RECUSA_CF]]}, ["simsVendasCond"])
    ps = _post(r, "simsVendasCond")
    assert len(ps) == 1 and "X-Motor" not in ps[0]["headers"]


# ---------- venda-dossie.js (Secretaria) ----------
def _rodar_venda(ligadas, respostas, acoes):
    src = (RAIZ / "venda-dossie.js").read_text(encoding="utf-8").replace("\r\n", "\n")
    ini = src.index("  var HOST_VENDA_NOVO =")
    fim = src.index("  async function chamarVenda(")
    bloco = src[ini:fim]
    resp = dict(respostas); resp["/api/venda/ligadas"] = [[200, json.dumps(ligadas)]]
    prog = f"""
const location = {{ hostname: {json.dumps(NOVO)} }};
{_fetch_falso(resp)}
{bloco}
(async () => {{
  const saidas = [];
  for (const a of {json.dumps(acoes)}) saidas.push(await vendaNoProgramaNovo({{ action: a, pageId: 'p', token: 'T' }}, 'TOK', null));
  console.log(JSON.stringify({{ pedidos, saidas }}));
}})();
"""
    out = subprocess.run([NODE, "-e", prog], capture_output=True, text=True, timeout=30, encoding="utf-8")
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def test_venda_auto_repete_na_aws_so_a_pesada_e_o_padrao_fica_como_hoje():
    lig = {"ok": True, "acoes": ["contratoEstado", "mcEstado"], "motor": {"modo": "auto", "pesadas": ["contratoEstado"]}}
    r = _rodar_venda(lig, {"/api/venda/contratoEstado": [[503, RECUSA_CF], [200, OK]], "/api/venda/mcEstado": [[503, RECUSA_CF]]},
                     ["contratoEstado", "mcEstado", "contratoEstado"])
    ps = [p for p in r["pedidos"] if p["url"] == "/api/venda/contratoEstado"]
    assert [p["headers"].get("X-Motor") for p in ps] == [None, "aws", "aws"]
    assert len([p for p in r["pedidos"] if p["url"] == "/api/venda/mcEstado"]) == 1
    assert r["saidas"] == [{"ok": True, "linhas": 3}, {"ok": False, "erro": "RESPOSTA_INVALIDA (503)"}, {"ok": True, "linhas": 3}]
    # sem motor: igual a hoje
    r = _rodar_venda({"ok": True, "acoes": ["contratoEstado"]}, {"/api/venda/contratoEstado": [[503, RECUSA_CF]]}, ["contratoEstado"])
    assert len(r["pedidos"]) == 2 and "X-Motor" not in r["pedidos"][1]["headers"]
    assert r["saidas"] == [{"ok": False, "erro": "RESPOSTA_INVALIDA (503)"}]
    # 25/12: usarAntigo volta como erro para a tela (nada vai ao Apps Script)
    r = _rodar_venda(lig, {"/api/venda/contratoEstado": [[404, json.dumps({"ok": False, "usarAntigo": True})]]}, ["contratoEstado"])
    assert r["saidas"] == [{"ok": False, "erro": "AINDA_NAO_LIBERADO"}]
