"""Lista fechada do simulador da Reserva dos Ipês no endereço público (mapas.<DOMINIO>), 11/12/2026.

O montador levava o repositório do simulador INTEIRO para o público (cópias quebradas do portal, mapa e offline da
equipe, plantas de trabalho). Agora só entra o que está em PUBLICO_SIMULADOR, e a montagem PARA se faltar algum.
Roda sem rede. Se houver uma cópia do simulador ao lado deste repositório (../SIMULADOR-RESERVA-DO-IP-S ou
../simulador-reserva-do-ip-s), confere também que todo arquivo da lista existe nela."""
import shutil
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "nuvem"))
import montar_site as ms  # noqa: E402

FORA_DE_PROPOSITO = ("mapa.html", "offline.html", "simulacoes.html", "obras.html", "fetch_notion.py",
                     "fetch_obras.py", "assets/plantas/sem-cotas/tipo-1.jpg", "assets/plantas/fontes.json",
                     "assets/papel-timbrado-morais.docx", "nova-tela.html", "rascunho.js")


def _arvore(raiz, nomes, conteudo=b"x"):
    for n in nomes:
        f = raiz / n
        f.parent.mkdir(parents=True, exist_ok=True)
        if n.endswith(".json"):
            f.write_text("[]", encoding="utf-8")
        elif n.endswith(".csv"):
            f.write_text("idade,renda\n30,\n", encoding="utf-8")
        else:
            f.write_bytes(conteudo)


@pytest.fixture
def entradas(tmp_path):
    portal, vendas, sim = tmp_path / "portal", tmp_path / "vendas", tmp_path / "sim"
    _arvore(portal, ms.PUBLICO_PORTAL)
    _arvore(vendas, ["index.html"] + [f"p{i}.html" for i in range(12)])
    _arvore(sim, ms.PUBLICO_SIMULADOR + FORA_DE_PROPOSITO)
    return portal, vendas, sim, tmp_path / "saida"


def test_lista_sem_repeticao_e_so_com_extensao_publicavel():
    assert len(ms.PUBLICO_SIMULADOR) == len(set(ms.PUBLICO_SIMULADOR)) == 41
    for n in ms.PUBLICO_SIMULADOR:
        assert Path(n).suffix.lower() in ms.EXT, n
        assert not n.startswith(("nuvem/", "tests/", "testes/", ".github/")), n


def test_telas_publicas_sao_as_oito_do_levantamento():
    telas = {n for n in ms.PUBLICO_SIMULADOR if n.endswith(".html")}
    assert telas == {"index.html", "tabela.html", "simulador.html", "enviado.html", "proposta.html",
                     "completar.html", "completar-venda.html", "visualizar.html"}


def test_publico_leva_so_a_lista(entradas):
    portal, vendas, sim, saida = entradas
    ms.montar_publico(portal, vendas, sim, saida)
    dentro = sorted(f.relative_to(saida / "SIMULADOR-RESERVA-DO-IP-S").as_posix()
                    for f in (saida / "SIMULADOR-RESERVA-DO-IP-S").rglob("*") if f.is_file())
    assert dentro == sorted(ms.PUBLICO_SIMULADOR)
    for n in FORA_DE_PROPOSITO:
        assert not (saida / "SIMULADOR-RESERVA-DO-IP-S" / n).exists(), n


def test_faltou_arquivo_da_lista_para_e_nao_deixa_pasta(entradas):
    portal, vendas, sim, saida = entradas
    (sim / "proposta.html").unlink()
    with pytest.raises(SystemExit, match="SIMULADOR-RESERVA-DO-IP-S: esperava 41"):
        ms.montar_publico(portal, vendas, sim, saida)
    assert not saida.exists()


def test_interno_continua_levando_o_simulador_inteiro(tmp_path, entradas):
    _, _, sim, _ = entradas
    n = ms.montar_interno(sim, "SIMULADOR-RESERVA-DO-IP-S", tmp_path / "interno")
    assert (tmp_path / "interno/SIMULADOR-RESERVA-DO-IP-S/offline.html").exists()   # atrás do Access
    assert n > len(ms.PUBLICO_SIMULADOR)


def _copia_local():
    for nome in ("SIMULADOR-RESERVA-DO-IP-S", "simulador-reserva-do-ip-s"):
        p = RAIZ.parent / nome
        if (p / "fluxo-calc.js").is_file():
            return p
    return None


@pytest.mark.skipif(_copia_local() is None, reason="sem cópia do simulador ao lado deste repositório")
def test_todo_arquivo_da_lista_existe_no_simulador():
    sim = _copia_local()
    faltam = [n for n in ms.PUBLICO_SIMULADOR if not (sim / n).is_file()]
    assert not faltam, faltam


# ---------- /api/publico/reserva/* no mapas.: ligação de serviço atrás da chave RESERVA_API ----------
import json  # noqa: E402
import shutil as _sh  # noqa: E402
import subprocess  # noqa: E402

PUBLICO = RAIZ / "nuvem/publico"


def test_chave_da_api_da_reserva_nasce_desligada():
    import re
    cfg = json.loads(re.sub(r"(?m)^\s*//.*$", "", (PUBLICO / "wrangler.jsonc").read_text(encoding="utf-8")))
    assert cfg["vars"]["RESERVA_API"] == "nao"
    assert cfg["services"] == [{"binding": "API", "service": "portal-api"}]


ROTEIRO = r"""
const m = await import(process.argv[2]);
const chamadas = [];
const API = { fetch: async (r) => { chamadas.push(new URL(r.url).pathname); return new Response('{"ok":true}'); } };
const ASSETS = { fetch: async () => new Response('', { status: 404 }) };
const ir = async (env, p) => (await m.default.fetch(new Request('https://mapas.x' + p, { method: 'POST' }), env)).status;
const r = {
  desligada: await ir({ ASSETS, API, RESERVA_API: 'nao' }, '/api/publico/reserva/criar'),
  semVar: await ir({ ASSETS, API }, '/api/publico/reserva/criar'),
  semLigacao: await ir({ ASSETS, RESERVA_API: 'sim' }, '/api/publico/reserva/criar'),
  ligada: await ir({ ASSETS, API, RESERVA_API: 'sim' }, '/api/publico/reserva/criar'),
  outraApi: await ir({ ASSETS, API, RESERVA_API: 'sim' }, '/api/vendas/dados'),
  chamadas,
};
console.log(JSON.stringify(r));
"""


@pytest.mark.skipif(not _sh.which("node"), reason="sem node")
def test_rota_da_reserva_so_passa_com_a_chave_ligada(tmp_path):
    rot = tmp_path / "r.mjs"
    rot.write_text(ROTEIRO, encoding="utf-8")
    alvo = (PUBLICO / "src/index.js").resolve().as_uri()
    out = subprocess.run(["node", str(rot), alvo], capture_output=True, text=True, timeout=60)
    assert out.returncode == 0, out.stderr
    r = json.loads(out.stdout.strip().splitlines()[-1])
    assert r["desligada"] == r["semVar"] == r["semLigacao"] == 404
    assert r["ligada"] == 200 and r["chamadas"] == ["/api/publico/reserva/criar"]
    assert r["outraApi"] != 200          # só o prefixo da reserva atravessa; o resto da API fica atrás da porta
