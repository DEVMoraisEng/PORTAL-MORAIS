# -*- coding: utf-8 -*-
"""Agente de Projetos no servidor (fases 3 e 4, 10/12/2026): servidor/agente_morais e a ligação com a fila e o
robô de correções. A IA é simulada: nada aqui chama a API do Claude."""
import json
import pathlib
import re
import shutil
import subprocess
import sys
import types

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "servidor"))

from agente_morais import analisar as A, base, contas, prancha, trabalhador as T  # noqa: E402

fitz = pytest.importorskip("pymupdf")


# ------------------------------------------------------------------ contas iguais às da página
CASOS = [
    ("GYN", {"area_lote": 250, "parcelas_grama_m2": [20.5, "10,27"], "parcelas_concregrama_m2": [5], "concregrama_no_carimbo": 5,
             "volume_caixa_utilizado": 1.2, "volume_caixa_necessario_memorial": 1.07, "rebaixos_m": [3.2, 3.6],
             "acessos_faixas_m": [[0.6, 0.6, 0.6], [0.5, 1.2, 0.4]], "vagas_comp_m": [4.82, 5], "recuo_frontal_m": 6.49,
             "nivel_calcada_lote": 100.15, "nivel_calcada_sarjeta": 100, "largura_calcada_m": 2.5, "unidades_desenhadas": 2,
             "unidades_no_carimbo": 2, "permeavel_no_quadro": 30.77, "permeavel_no_carimbo": 30.77}),
    ("SC", {"area_lote": 300, "area_lote_no_carimbo": 300, "parcelas_permeavel_m2": [25, 22.1], "permeavel_no_quadro": 47.1,
            "volume_por_caixa": 0.9, "volume_caixa_total": 1.8, "altura_caixa_detalhe": 1.5, "altura_caixa_memorial": 1.8,
            "faixa_servico_m": 0.8, "faixa_livre_m": 1.1, "vaga_larg_m": 2.5, "vaga_comp_m": 5, "menor_dim_dormitorio_m": 2.45,
            "ambientes": [{"nome": "Quarto 01", "tipo": "dormitorio", "area_piso": 9, "area_aberturas": 1.2},
                          {"nome": "Cozinha", "tipo": "cozinha", "area_piso": 8, "area_aberturas": 1.5}]}),
    ("EXE", {"banheiros_total": 4, "banheiros_com_bancada_cotada": 3, "banheiros_com_bacia_cotada": 0,
             "fossas_desenhadas": 2, "fossas_cotadas": 2}),
]


def _contas_js():
    html = (RAIZ / "analista-projetos.html").read_text(encoding="utf-8")
    num = re.search(r"const numBR = [\s\S]*?return m\?parseFloat\(m\[0\]\):null; };", html).group(0)
    fmt = re.search(r"const fmt = .*", html).group(0)
    i = html.index("function contas(p, n){")
    j = html.index("/* ============================ IA (Apps Script)", i)
    return num + "\n" + fmt + "\n" + html[i:j]


@pytest.mark.skipif(not shutil.which("node"), reason="node não instalado")
def test_contas_do_servidor_iguais_as_da_pagina():
    js = _contas_js() + "\nconst C=JSON.parse(require('fs').readFileSync(0,'utf8'));\nprocess.stdout.write(JSON.stringify(C.map(([p,n])=>contas(p,n))));"
    r = subprocess.run(["node", "-e", js], input=json.dumps(CASOS), capture_output=True, text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr
    da_pagina = json.loads(r.stdout)
    do_servidor = [contas.contas(p, n) for p, n in CASOS]
    for pg, sv in zip(da_pagina, do_servidor):
        assert [(x["id"], x["ok"], x["nome"]) for x in pg] == [(x["id"], x["ok"], x["nome"]) for x in sv]
        assert [x["lido"] for x in pg] == [x["lido"] for x in sv]
        assert [x["regra"] for x in pg] == [x["regra"] for x in sv]
    assert any(x["ok"] is False for x in do_servidor[1])          # o caso de SC tem reprovação (faixa livre, dormitório)


def test_texto_das_contas_para_a_ia():
    t = contas.texto(contas.contas("SC", {"faixa_livre_m": 1.1}))
    assert "C-CAL-1" in t and "NÃO ATENDE" in t
    assert "faltam valores" in contas.texto([])


# ------------------------------------------------------------------ prancha
def pdf_de_teste(texto="PREFEITURA DE SENADOR CANEDO - LEI 123/90 - DECRETO 1043/2011") -> bytes:
    d = fitz.open()
    pg = d.new_page(width=1684, height=1190)           # A1 deitada, em pontos
    pg.insert_text((80, 120), texto, fontsize=28)
    pg.insert_text((1300, 1100), "COTA 3,00", fontsize=10)
    pg.draw_rect(fitz.Rect(200, 300, 900, 800), width=2)
    return d.tobytes()


def test_recortes_e_ampliacao():
    doc = prancha.abrir(pdf_de_teste())
    r = prancha.recortes(doc, 1, 150)
    C, L = r["grade"]
    assert r["imgs"][0]["geral"] and "visão geral" in r["imgs"][0]["rot"]
    assert 1 < len(r["imgs"]) <= 1 + C * L <= 49                     # recortes em branco pulados, no máximo 48
    assert all(x["jpeg"][:2] == b"\xff\xd8" for x in r["imgs"])
    assert "SENADOR CANEDO" in r["texto"]
    z = prancha.ver(doc, 1, 0.7, 0.85, 1, 1)
    im = fitz.Pixmap(z)
    assert max(im.width, im.height) >= 1500                           # zoom de verdade, não a folha reduzida
    with pytest.raises(ValueError):
        prancha.ver(doc, 2, 0, 0, 1, 1)
    with pytest.raises(ValueError):
        prancha.ver(doc, 1, 0.5, 0.5, 0.501, 0.9)


def test_prefeitura_pelo_texto():
    assert prancha.detectar("SENADOR CANEDO LEI 123/90")["p"] == "SC"
    assert prancha.detectar("GOIÂNIA ALVARÁ FÁCIL LC 364/2023")["p"] == "GYN"
    assert prancha.detectar("casa térrea")["p"] is None


# ------------------------------------------------------------------ análise com IA simulada
def bloco(tipo, **k):
    return types.SimpleNamespace(type=tipo, **k)


def resposta(blocos, stop="end_turn", modelo="claude-sonnet-5-5"):
    return types.SimpleNamespace(content=blocos, stop_reason=stop, model=modelo,
                                 usage={"input_tokens": 1000, "output_tokens": 200, "cache_read_input_tokens": 500})


LAUDO = {"resumo": "Passa com 1 ajuste.", "tipologia": "geminada", "itens": [{"regra": "C-CAL-1", "status": "corrigir", "onde": "calçada",
         "evidencia": "faixa livre 1,10", "correcao": "aumentar"}], "extras": [], "anteriores": [], "numeros": {"faixa_livre_m": 1.1}}


class Cliente:
    """Imita client.beta.messages.stream: leituras devolvem JSON; o laudo pede 1 zoom, 1 conta e responde."""

    def __init__(self):
        self.pedidos, self.laudo_passo = [], 0
        self.beta = types.SimpleNamespace(messages=types.SimpleNamespace(stream=self.stream))

    def stream(self, **kw):
        self.pedidos.append(kw)
        if kw.get("tools"):
            self.laudo_passo += 1
            if self.laudo_passo == 1:
                r = resposta([bloco("thinking", thinking=""), bloco("tool_use", id="t1", name="ver_prancha",
                              input={"pagina": 1, "x0": 0.5, "y0": 0.5, "x1": 1, "y1": 1, "motivo": "cota"})], "tool_use")
            elif self.laudo_passo == 2:
                r = resposta([bloco("tool_use", id="t2", name="calcular", input={"numeros": {"faixa_livre_m": 1.1}})], "tool_use")
            else:
                r = resposta([bloco("text", text=json.dumps(LAUDO))])
        else:
            r = resposta([bloco("text", text='{"pecas":["implantação"],"achados":[],"valores":[],"textos":[]}')])
        return Ctx(r)


class Ctx:
    def __init__(self, r):
        self.r = r

    def __enter__(self):
        return types.SimpleNamespace(get_final_message=lambda: self.r)

    def __exit__(self, *a):
        return False


def cliente_ctx():
    return Cliente()


class SupaFake:
    def __init__(self, pdf: bytes, regras=None):
        self.pdf, self.escritas = pdf, []
        self.regras = regras if regras is not None else [{"id": "C-CAL-1", "texto": "Faixa livre de 1,20 m.", "grupo": "Calçada", "recorrencia": 3},
                                                         {"id": "G-CAR-1", "texto": "regra de Goiânia", "grupo": "x", "recorrencia": 1}]

    def baixar(self, caminho):
        assert caminho == "abc/projeto.pdf"
        return self.pdf

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        self.escritas.append((metodo, caminho, corpo))
        if caminho.startswith("agente_prefeitura"):
            return [{"codigo": "SC", "nome": "Senador Canedo", "leis": "Lei 123/90"}]
        if caminho.startswith("agente_regra"):
            p = re.search(r"prefeitura=eq\.(\w+)", caminho).group(1)
            return [r for r in self.regras if r["id"][0] == {"SC": "C", "GYN": "G", "EXE": "E"}[p]]
        return None


def tarefa(**entrada):
    e = {"arquivo": "casa.pdf", "caminho": "abc/projeto.pdf", "modo": "pref", "pref": None, "auto": True, "tipo": "geminada", "obs": "", "ant": "", "dpi": 110}
    e.update(entrada)
    return {"id": "0f8fad5b-d9cb-469f-a165-70867728950e", "entrada": e}


def test_analise_completa_no_servidor_com_zoom_e_conta():
    cli, supa, passos = cliente_ctx(), SupaFake(pdf_de_teste()), []
    an = A.Analise(tarefa(), supa, cli, dict(base.PADRAO), progresso=passos.append, hoje="10/12/2026")
    r = an.rodar()
    assert r["p"] == "SC" and r["laudo"]["itens"][0]["regra"] == "C-CAL-1" and r["zooms"] == 1 and r["servidor"]
    leituras = [k for k in cli.pedidos if not k.get("tools")]
    laudos = [k for k in cli.pedidos if k.get("tools")]
    assert leituras and len(laudos) == 3
    sistema = leituras[0]["system"][0]
    assert sistema["cache_control"] == {"type": "ephemeral"} and "C-CAL-1" in sistema["text"]
    assert "G-CAR-1" not in sistema["text"]                                # nunca a regra de outra prefeitura
    for k in cli.pedidos:
        assert k["thinking"] == {"type": "adaptive"} and k["fallbacks"] == "default" and "tool_choice" not in k
    assert leituras[0]["output_config"] == {"effort": "medium"} and laudos[0]["output_config"] == {"effort": "high"}
    # o histórico do laudo só cresce (o que a IA mandou volta igual), e as ferramentas responderam
    m = laudos[2]["messages"]
    assert m[1]["content"][0].type == "thinking"
    assert m[2]["content"][0]["content"][0]["type"] == "image"
    assert "C-CAL-1" in m[4]["content"][0]["content"] and "NÃO ATENDE" in m[4]["content"][0]["content"]
    assert r["uso"]["usd"] > 0 and an.uso.por_modelo["claude-sonnet-5-5"]["chamadas"] == len(cli.pedidos)
    assert any("leitura" in p for p in passos)


def test_retornos_da_equipe_vao_no_laudo_e_travam_a_regra():
    """11/12: 3 "Errou" na C-CAL-1 desde a última mudança → o laudo sai "conferir"; as notas vão no pedido do laudo."""
    class SupaRet(SupaFake):
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if caminho.startswith("agente_feedback"):
                self.escritas.append((metodo, caminho, corpo))
                return [{"regra_id": "C-CAL-1", "tipo": "errou", "em": "2026-12-11T00:00:00+00:00",
                         "explicacao": "a faixa está cotada no corte"}] * 3
            return super().rest(metodo, caminho, corpo, prefer)

    cli, supa = cliente_ctx(), SupaRet(pdf_de_teste())
    r = A.Analise(tarefa(), supa, cli, dict(base.PADRAO), progresso=lambda m: None, hoje="11/12/2026").rodar()
    laudo1 = [k for k in cli.pedidos if k.get("tools")][0]["messages"][0]["content"][0]["text"]
    assert "RETORNOS DA EQUIPE" in laudo1 and "a faixa está cotada no corte" in laudo1
    assert laudo1.index("RETORNOS DA EQUIPE") < laudo1.index("FERRAMENTAS (")
    it = r["laudo"]["itens"][0]
    assert it["regra"] == "C-CAL-1" and it["status"] == "conferir" and "Regra em revisão" in it["evidencia"]
    assert "C-CAL-1" in r["aviso"]


def test_retornos_fora_do_ar_nao_param_a_analise():
    class SupaRet(SupaFake):
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if caminho.startswith("agente_feedback"):
                raise RuntimeError("HTTP 503")
            return super().rest(metodo, caminho, corpo, prefer)

    r = A.Analise(tarefa(), SupaRet(pdf_de_teste()), cliente_ctx(), dict(base.PADRAO), progresso=lambda m: None,
                  hoje="11/12/2026").rodar()
    assert r["laudo"]["itens"] and "retornos da equipe" in r["aviso"]


def test_prefeitura_que_a_prancha_nao_mostra_e_ninguem_escolheu():
    cli = cliente_ctx()
    cli.beta.messages.stream = lambda **kw: Ctx(resposta([bloco("text", text='{"municipio":"INDEFINIDO"}')]))
    an = A.Analise(tarefa(), SupaFake(pdf_de_teste("CASA TÉRREA")), cli, dict(base.PADRAO))
    with pytest.raises(A.Falha) as e:
        an.rodar()
    assert e.value.codigo == "PREFEITURA_INDEFINIDA" and e.value.codigo in A.FATAIS


def test_escolha_diferente_da_prancha_segue_a_escolha_com_aviso():
    an = A.Analise(tarefa(auto=False, pref="GYN"), SupaFake(pdf_de_teste()), cliente_ctx(), dict(base.PADRAO))
    p, aviso = an.prefeitura([], "SENADOR CANEDO LEI 123/90")
    assert p == "GYN" and "Senador Canedo" in aviso


def test_executivo_nao_usa_prefeitura():
    an = A.Analise(tarefa(modo="exe"), SupaFake(pdf_de_teste()), cliente_ctx(), dict(base.PADRAO))
    assert an.prefeitura([], "SENADOR CANEDO") == ("EXE", "")


def test_modelo_sorteado_igual_ao_apps_script():
    assert base.modelo_da_tarefa("0f8fad5b-d9cb-469f-a165-70867728950e") in base.MODELOS_AB
    assert base.modelo_da_tarefa("x", "claude-opus-5-5") == "claude-opus-5-5"
    js = "var t='0f8fad5b-d9cb-469f-a165-70867728950e',h=0;for(var i=0;i<t.length;i++)h=(h*31+t.charCodeAt(i))%1000003;process.stdout.write(String(h%2))"
    if shutil.which("node"):
        r = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=30)
        assert base.MODELOS_AB[int(r.stdout)] == base.modelo_da_tarefa("0f8fad5b-d9cb-469f-a165-70867728950e")


def test_custo_por_modelo():
    u = base.Uso()
    u.somar("claude-opus-5-5", {"input_tokens": 1_000_000, "output_tokens": 100_000, "cache_read_input_tokens": 0, "cache_creation_input_tokens": 0})
    u.somar("claude-sonnet-5-5", types.SimpleNamespace(input_tokens=1_000_000, output_tokens=0, cache_read_input_tokens=1_000_000,
                                                       cache_creation_input_tokens=0))
    assert u.usd() == pytest.approx(4 + 2 + 2 + 0.10)


# ------------------------------------------------------------------ trabalhador
class SupaFila:
    def __init__(self, fila=()):
        self.fila, self.patches = list(fila), []

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        if caminho == "rpc/agente_pegar":
            return [self.fila.pop(0)] if self.fila else []
        if metodo == "PATCH":
            self.patches.append((caminho, corpo))
        return []


def test_trabalhador_grava_laudo_custo_e_tempo():
    class Boa:
        def __init__(self, t, supa, cli, cfg, progresso):
            self.uso = base.Uso()
            self.uso.somar("claude-opus-5-5", {"input_tokens": 1000, "output_tokens": 100})
            progresso("lendo 3 recortes")

        def rodar(self):
            return {"p": "SC", "laudo": LAUDO, "falhas": 0}
    s = SupaFila()
    assert T.atender(s, None, dict(base.PADRAO), {"id": "abc", "entrada": {}}, analise_cls=Boa) == "feito"
    fim = s.patches[-1][1]
    assert fim["situacao"] == "feito" and fim["resultado"]["laudo"] == LAUDO and fim["custo_usd"] > 0
    assert fim["modelo"] in base.MODELOS_AB and "concluido_em" in fim and fim["segundos"] >= 0
    assert any(c.get("progresso") == "lendo 3 recortes" for _, c in s.patches)


def test_trabalhador_erro_fatal_e_erro_do_codigo():
    class SemCredito:
        def __init__(self, *a, **k):
            self.uso = base.Uso()

        def rodar(self):
            raise A.Falha("IA_SEM_CREDITO", "saldo")

    class Quebrada(SemCredito):
        def rodar(self):
            raise KeyError("x")
    s = SupaFila()
    assert T.atender(s, None, dict(base.PADRAO), {"id": "a1", "entrada": {}}, analise_cls=SemCredito) == "erro"
    assert s.patches[-1][1]["resultado"]["fatal"] is True and s.patches[-1][1]["resultado"]["erro"] == "IA_SEM_CREDITO"
    assert T.atender(s, None, dict(base.PADRAO), {"id": "a2", "entrada": {}}, analise_cls=Quebrada) == "erro"
    assert s.patches[-1][1]["resultado"]["erro"] == "ERRO_SERVIDOR" and not s.patches[-1][1]["resultado"].get("fatal")


def test_laco_sai_sozinho_quando_a_fila_esvazia(monkeypatch):
    feitas = []
    monkeypatch.setattr(T, "atender", lambda supa, cli, cfg, t: feitas.append(t["id"]))
    agora = [0.0]
    n = T.laco(SupaFila([{"id": "1"}, {"id": "2"}]), None, {}, relogio=lambda: agora[0],
               dormir=lambda s: agora.__setitem__(0, agora[0] + s), ocioso_s=30)
    assert n == 2 and sorted(feitas) == ["1", "2"] and agora[0] >= 30


def test_laco_faz_duas_ao_mesmo_tempo_e_avisa_quem_espera(monkeypatch):
    """11/12/2026: com 1 vaga, quem pedia enquanto outra rodava (5–10 min) esperava sem notícia e a página desistia em
    2 min. Agora são 2 vagas e quem fica na fila recebe a posição no andamento."""
    import threading
    juntas, maximo, solta = [0], [0], threading.Event()
    trava = threading.Lock()

    def lento(supa, cli, cfg, t):
        with trava:
            juntas[0] += 1
            maximo[0] = max(maximo[0], juntas[0])
        solta.wait(5)
        with trava:
            juntas[0] -= 1

    class Fila(SupaFila):
        def __init__(self, fila):
            super().__init__(fila)
            self.gets = 0

        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if metodo == "GET" and "situacao=eq.na%20fila" in caminho:
                self.gets += 1
                return [{"id": x["id"]} for x in self.fila]
            return super().rest(metodo, caminho, corpo, prefer)

    monkeypatch.setattr(T, "atender", lento)
    s = Fila([{"id": "1"}, {"id": "2"}, {"id": "3"}])
    agora = [0.0]

    def dormir(seg):
        agora[0] += seg
        if agora[0] >= 60:
            solta.set()
        else:
            import time as _t
            _t.sleep(0.01)
    n = T.laco(s, None, {}, relogio=lambda: agora[0], dormir=dormir, ocioso_s=30)
    assert n == 3 and maximo[0] == 2
    avisos = [c for c in s.patches if "situacao=eq.na%20fila" in c[0]]
    assert avisos and avisos[0][0].startswith("agente_tarefa?id=eq.3")
    assert avisos[0][1]["progresso"].startswith("na fila: 1ª da vez; o servidor está terminando 2 análises")


def test_laco_nao_morre_se_a_fila_nao_responde(monkeypatch):
    class Caida(SupaFila):
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            raise OSError("sem rede")
    monkeypatch.setattr(T, "atender", lambda *a: None)
    agora = [0.0]
    assert T.laco(Caida(), None, {}, relogio=lambda: agora[0],
                  dormir=lambda s: agora.__setitem__(0, agora[0] + s), ocioso_s=20) == 0


def test_presas_de_rodada_morta_viram_erro():
    class S(SupaFila):
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if metodo == "GET":
                return [{"id": "x1"}]
            return super().rest(metodo, caminho, corpo, prefer)
    s = S()
    assert T.soltar_presos(s) == 1 and s.patches[0][1]["resultado"]["erro"] == "SERVIDOR_REINICIOU"


# ------------------------------------------------------------------ fila do servidor abre o trabalhador
def test_fila_abre_o_trabalhador_so_quando_precisa(monkeypatch):
    import robo_fila as F
    monkeypatch.setattr(F, "log", lambda *a, **k: None)
    abertos = []
    abrir = lambda argv, **kw: abertos.append((argv, kw))
    assert F.cuidar_agente(abrir, vivo=lambda: True, na_fila=lambda: 3) == "vivo"
    assert F.cuidar_agente(abrir, vivo=lambda: False, na_fila=lambda: 0) is None
    assert F.cuidar_agente(abrir, vivo=lambda: False, na_fila=lambda: 2) == "aberto"
    assert len(abertos) == 1 and abertos[0][0][1:] == ["-m", "agente_morais.trabalhador"]
    assert abertos[0][1]["cwd"].endswith("servidor")
    assert F.cuidar_agente(lambda *a, **k: 1 / 0, vivo=lambda: False, na_fila=lambda: 1) == "falhou"


# ------------------------------------------------------------------ fase 4: robô de correções
def test_correcoes_recebem_so_as_regras_da_prefeitura_do_pedido():
    import correcoes_motor as M
    pedidos = []

    class R:
        def __init__(self, dados):
            self.dados = dados

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read(self):
            return self.dados

    def urlopen(req, timeout=0):
        pedidos.append(req.full_url)
        return R(json.dumps([{"id": "C-COR-6", "texto": "Área descoberta sem cobertura."}]).encode())
    t = M.regras_aprovadas({"_supa_url": "https://x", "_supa_key": "k"}, "SC", urlopen=urlopen)
    assert "C-COR-6" in t and "NÃO crie item" in t and "prefeitura=eq.SC" in pedidos[0]
    assert M.regras_aprovadas({"_supa_url": "https://x", "_supa_key": "k"}, "EXE", urlopen=urlopen) == ""
    assert M.regras_aprovadas({}, "SC", urlopen=urlopen) == ""
    assert M.regras_aprovadas({"_supa_url": "https://x", "_supa_key": "k"}, "GYN", urlopen=lambda *a, **k: 1 / 0) == ""


def test_correcao_vira_linha_em_agente_tarefa():
    import robo_correcoes as C
    gravados = []

    class S:
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            gravados.append((metodo, caminho, corpo))
    ped = {"id": "49efaf05-0990-4225-8bb1-f730cdb8114e", "prefeitura": "SC", "obra": "TB 17 QD 49 LT 10", "pedido_por": "ana",
           "pedido_em": "2026-12-10T12:00:00Z"}
    res = {"itens": [{"pedido": "Caixa de recarga por fração", "status": "FEITO", "rotina": "caixa_recarga_volume"}], "avisos": ["ok"]}
    C.registrar_agente(S(), {"ia_modelo": "claude-fable-5-2"}, ped, res, "PARCIAL", "2026-12-11T01:00:00Z", 420, {"usd": 0.31})
    metodo, caminho, linha = gravados[0]
    assert metodo == "POST" and caminho == "agente_tarefa" and linha["modo"] == "corrigir" and linha["situacao"] == "feito"
    assert linha["custo_usd"] == 0.31 and linha["segundos"] == 420 and linha["entrada"]["pedido"] == ped["id"]
    assert linha["resultado"]["itens"][0]["rotina"] == "caixa_recarga_volume"
    assert linha["modelo"] == "claude-opus-5-5" and linha["esforco"] == "high"   # 15/12: só Opus

    class Quebra:
        def rest(self, *a, **k):
            raise OSError("rede")
    C.registrar_agente(Quebra(), {}, ped, res, "ERRO", "x", 1, None)          # nunca derruba o robô
