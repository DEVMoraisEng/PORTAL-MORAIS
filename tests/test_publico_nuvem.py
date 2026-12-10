"""Endereço público da nuvem (Tarefa 6): mapas.<DOMINIO>, montado no pages.yml. Roda sem rede."""
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PAGES = (RAIZ / ".github/workflows/pages.yml").read_text(encoding="utf-8")


def passo(nome):
    blocos = re.split(r"(?m)^      - ", PAGES)
    achados = [b for b in blocos if b.startswith("name: " + nome)]
    assert len(achados) == 1, nome
    return achados[0]


def test_config_do_publico():
    cfg = json.loads((RAIZ / "nuvem/publico/wrangler.jsonc").read_text(encoding="utf-8"))
    assert cfg["name"] == "publico"
    assert cfg["routes"] == [{"pattern": "mapas.moraisengenhariaeconstrucao.com", "custom_domain": True}]
    assert cfg["main"] == "src/index.js" and cfg["assets"]["directory"] == "./site"
    assert "/SITE-DE-VENDAS/" in (RAIZ / "nuvem/publico/src/index.js").read_text(encoding="utf-8")   # raiz leva ao mapa


def test_passos_do_publico_no_pages_yml():
    assert "repository: DEVMoraisEng/SITE-DE-VENDAS" in PAGES and "repository: DEVMoraisEng/SIMULADOR-RESERVA-DO-IP-S" in PAGES
    assert "path: nuvem/entrada/vendas" in PAGES and "path: nuvem/entrada/simulador" in PAGES
    assert "secrets.LEITURA_REPOS_TOKEN" in PAGES
    assert "python nuvem/montar_site.py publico . nuvem/entrada/vendas nuvem/entrada/simulador nuvem/publico/site" in PAGES
    assert "npx --yes wrangler@4.171.0 deploy -c nuvem/publico/wrangler.jsonc" in PAGES


def test_ordem_dos_passos():
    pos = lambda s: PAGES.index(s)
    assert pos("python fetch_obras.py") < pos("python nuvem/montar_site.py interno") < pos("python nuvem/montar_site.py publico")
    assert pos("python nuvem/montar_site.py publico") < pos("rm -rf nuvem") < pos("uses: actions/configure-pages@v5")


def test_pacote_do_github_pages_nao_leva_a_pasta_nuvem():
    # o pacote empacota '.' e ignora .gitignore: nuvem/entrada (cópias dos outros repositórios) não pode ir junto
    assert re.search(r"(?m)^        run: rm -rf nuvem$", PAGES)


def test_passos_do_github_pages_continuam():
    for s in ("actions/configure-pages@v5", "actions/upload-pages-artifact@v3", "actions/deploy-pages@v4"):
        assert s in PAGES


def test_publicar_so_se_a_montagem_passou():
    assert "steps.mi.outcome == 'success'" in passo("Nuvem - publicar o interno")
    assert "steps.mp.outcome == 'success'" in passo("Nuvem - publicar o público")
    m = passo("Nuvem - montar o conjunto público")
    assert "steps.dv.outcome == 'success'" in m and "steps.ds.outcome == 'success'" in m      # download incompleto não monta


def test_sem_segredos_pula_com_aviso():
    assert "ativo=true" in PAGES and "::warning::" in PAGES
    for nome in ("Nuvem - montar o site interno", "Nuvem - publicar o interno", "Nuvem - montar o conjunto público",
                 "Nuvem - publicar o público", "Nuvem - baixar o mapa de vendas", "Nuvem - baixar o simulador"):
        assert "steps.cf.outputs.ativo == 'true'" in passo(nome), nome


def test_falha_da_nuvem_nao_derruba_o_pages_mas_deixa_a_rodada_vermelha():
    for nome in ("Nuvem - montar o site interno", "Nuvem - publicar o interno", "Nuvem - baixar o mapa de vendas",
                 "Nuvem - baixar o simulador", "Nuvem - montar o conjunto público", "Nuvem - publicar o público"):
        assert "continue-on-error: true" in passo(nome), nome
    final = passo("Nuvem - falhar a rodada se a nuvem falhou")
    assert "always()" in final and "exit 1" in final
    for i in ("mi", "pi", "dv", "ds", "mp", "pp"):
        assert f"steps.{i}.outcome == 'failure'" in final, i
    assert PAGES.index("actions/deploy-pages@v4") < PAGES.index("Nuvem - falhar a rodada")        # depois de publicar o Pages


def test_publico_so_com_a_chave_publicar_mapas():
    # 10/12/2026 (revisão B1): o mapas. não tem Access. Nada do público roda só porque os segredos da Cloudflare
    # existem: precisa da variável do repositório PUBLICAR_MAPAS == 'sim', criada só no dia da Tarefa 6.
    for nome in ("Nuvem - baixar o mapa de vendas", "Nuvem - baixar o simulador"):
        assert "vars.PUBLICAR_MAPAS == 'sim'" in passo(nome), nome
    # montar e publicar dependem do sucesso dos downloads: pulados os downloads, pulam também
    assert "steps.dv.outcome == 'success'" in passo("Nuvem - montar o conjunto público")
    assert "steps.mp.outcome == 'success'" in passo("Nuvem - publicar o público")


def test_falha_ou_trava_da_nuvem_nao_segura_o_pages():
    # 10/12/2026 (revisão M1)
    assert "continue-on-error: true" in passo("Nuvem - preparar Node")
    for nome in ("Nuvem - publicar o interno", "Nuvem - publicar o público"):
        assert "timeout-minutes:" in passo(nome), nome
