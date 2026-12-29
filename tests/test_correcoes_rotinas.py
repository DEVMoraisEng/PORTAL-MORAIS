# -*- coding: utf-8 -*-
"""Rotinas prontas do robô de correções (servidor/correcoes_rotinas.py) e o modo "rotinas" do motor (01/12/2026):
a IA só escolhe a rotina; o código fixo corrige e confere."""
import ast
import base64
import io
import json
import pathlib
import re
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import correcoes_motor as M  # noqa: E402
import correcoes_rotinas as R  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFUlEQVR4XmP8//8/AwwwwVkMDHg4AJZuAwUa4ET8AAAAAElFTkSuQmCC")


def res(**k):
    base = {"status": "FEITO", "feito": [], "motivo": "", "avisos": [], "vistas": [], "mudou": True}
    base.update(k)
    return {"ok": True, "saida": "qualquer coisa\n" + R.MARCA + json.dumps(base)}


class RevitFalso:
    """Responde /exec com o resultado combinado para cada rotina (pela assinatura do código)."""

    def __init__(self, pasta, por_rotina=None, conferencia=None):
        self.pasta, self.chamadas, self.fechou = pasta, [], False
        self.por_rotina = por_rotina or {}
        self.codigos = []
        self.conferencia = conferencia or []      # respostas da conferência de sobreposição, em ordem
        self.conferidas = []

    def garantir(self):
        pass

    def fechar(self):
        self.fechou = True

    def chamar(self, rota, dados=None, tempo=0):
        self.chamadas.append((rota, dados or {}))
        if rota == "vistas":
            return {"ok": True, "vistas": [
                {"id": 7022979, "nome": "PROJETO EXECUTIVO", "tipo": "DrawingSheet", "tipo_folha": ".FOLHAS - EXECUTIVO"},
                {"id": 7020569, "nome": "ARQUITETÔNICO RESIDENCIAL", "tipo": "DrawingSheet",
                 "tipo_folha": ".FOLHAS - APROVAÇÃO GERAL : Folha A1 - MORAIS"}]}
        if rota == "exec":
            cod = dados["codigo"]
            if "def rodar_conferencia" in cod:
                self.conferidas.append(json.loads(ast.literal_eval(cod.split("json.loads(")[1].split(")\n")[0])))
                if self.conferencia:
                    return self.conferencia.pop(0)
                return {"ok": False, "saida": "", "erro": "NameError: x"}
            self.codigos.append(cod)
            for marca, resp in self.por_rotina.items():
                if marca in cod:
                    return resp
            return {"ok": False, "saida": "", "erro": "NameError: x"}
        if rota == "imagem":
            return {"ok": True, "png": base64.b64encode(PNG).decode()}
        if rota == "pdf":
            (pathlib.Path(dados["pasta"]) / (dados["nome"] + ".pdf")).write_bytes(b"%PDF novo")
            return {"ok": True}
        return {"ok": True}


def ia_plano(itens):
    enviados = []

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout=0):
        enviados.append(json.loads(req.data.decode()))
        return Resp(json.dumps({"content": [{"type": "tool_use", "id": "p", "name": "plano", "input": {"itens": itens}}],
                                "usage": {}}).encode())
    return urlopen, enviados


# ------------------------------------------------------------------ cálculos e limpeza
def test_caixa_recarga_decisao_do_morais_080_por_200():
    c = R.caixa_recarga(0.80, 2.00)
    assert c["atende"] and not c["escolhida"]
    assert c["cotas"] == {"diametro": "0,80", "altura": "2,00"}
    assert c["textos"]["formula"] == "1,00 = 3,14 x 0,40² x H"
    assert c["textos"]["altura"] == "H = 2,00m"
    assert c["textos"]["necessario"] == "VOLUME NECESSÁRIO = 1,00m³ POR CAIXA"
    assert c["textos"]["total"] == "VOLUME POR CAIXA = 3,14 x 0,40² x 2,00 = 1,00m³"


def test_caixa_recarga_sem_altura_calcula_o_menor_multiplo_de_5cm():
    assert R.caixa_recarga(0.80)["altura"] == 2.00 and R.caixa_recarga(0.80)["escolhida"]
    assert R.caixa_recarga(1.00)["altura"] == 1.30
    assert R.caixa_recarga(1.20)["altura"] == 0.90
    assert not R.caixa_recarga(0.80, 1.20)["atende"]          # o memorial antigo (0,60 m³)


def test_parametro_da_ia_fora_da_faixa_ou_desconhecido_cai_fora():
    assert R.limpar_params("caixa_recarga_volume", {"altura": "2,00 m", "diametro": 9, "cor": "azul"}) == {"altura": 2.0}
    assert R.limpar_params("seta_inclinacao_calcada", {"inclinacao": "i=3 %"}) == {"inclinacao": "3%"}
    assert R.limpar_params("area_privativa_fracao", {"qualquer": 1}) == {}
    assert R.limpar_params("nao_existe", {"a": 1}) == {}


def test_codigo_de_cada_rotina_compila_e_leva_os_parametros():
    for nome in R.CODIGO:
        p = {"folha": 7020569}
        if nome == "caixa_recarga_volume":
            p["calc"] = R.caixa_recarga()
        cod = R.montar(nome, p)
        compile(cod, nome, "exec")                 # sintaxe (IronPython roda o mesmo texto)
        assert cod.startswith("import json\nPARAMS = json.loads(") and "7020569" in cod
        assert not re.search(r"(?<![A-Za-z0-9_%.])[fF][\"']", cod)   # sem f-string (IronPython 2.7)
    # acento vai escapado (o texto do memorial chega inteiro no Revit)
    assert "\\u00c1RIO" in R.montar("caixa_recarga_volume", {"folha": 1, "calc": R.caixa_recarga()})


def test_ler_res_pega_a_ultima_marca_ou_explica_a_falha():
    assert R.ler_res({"saida": "x\n##RES## {\"status\": \"FEITO\"}"})["status"] == "FEITO"
    r = R.ler_res({"ok": False, "saida": "", "erro": "AttributeError: Name\n  File ..."})
    assert r["status"] == "FALHOU" and "AttributeError: Name" in r["motivo"]


# ------------------------------------------------------------------ rodar uma rotina
def test_rodar_rotina_monta_o_item_e_guarda_a_imagem_da_vista(tmp_path):
    rv = RevitFalso(tmp_path, {"PLANTA BAIXA": res(feito=["seta 'i = 3%' junto do rebaixo 7029910"], vistas=[5724134])})
    item = R.rodar(rv, "seta_inclinacao_calcada", {}, 7020569, pedido="Sentido da calçada", saida=tmp_path)
    assert item["status"] == "FEITO" and item["mudou"] and "i = 3%" in item["feito"]
    assert (tmp_path / "seta_inclinacao_calcada-5724134.png").exists()
    assert [c[0] for c in rv.chamadas] == ["exec", "exec", "imagem"]   # conferência (sem resposta) + rotina


def test_conferencia_de_sobreposicao_antes_e_depois_de_cada_rotina(tmp_path):
    """15/12 (dono): nada por cima de nada na prancha. Só conta o que APARECEU depois da rotina."""
    antes = res(pares=["vista 'PLANTA BAIXA' x vista 'COBERTURA'"], txt=["t1 x t2"])
    depois = res(status="CONFERIR", feito=["vista 'FACHADA FRONTAL' estava por cima de outra: levei 40 mm"],
                 avisos=["ficou sobreposto na prancha: vista 'FACHADA FRONTAL' x vista 'CORTE B-B'"])
    rv = RevitFalso(tmp_path, {"FACHADA LATERAL": res(feito=["fachada lateral virada"], vistas=[99])},
                    conferencia=[antes, depois])
    item = R.rodar(rv, "fachada_lateral_aprovacao", {}, 7020569, pedido="Corrigir fachada lateral", saida=tmp_path)
    assert item["status"] == "CONFERIR" and "levei 40 mm" in item["feito"] and "CORTE B-B" in item["motivo"]
    assert rv.conferidas[0] == {"folha": 7020569}
    assert rv.conferidas[1]["antes"] == {"pares": ["vista 'PLANTA BAIXA' x vista 'COBERTURA'"], "txt": ["t1 x t2"]}
    assert rv.conferidas[1]["vistas"] == [99]
    assert [c[0] for c in rv.chamadas] == ["exec", "exec", "exec", "imagem"]   # a imagem sai depois de arrumar
    # nada novo sobreposto: segue FEITO
    rv = RevitFalso(tmp_path, {"FACHADA LATERAL": res(feito=["fachada lateral virada"], vistas=[99])},
                    conferencia=[antes, res()])
    assert R.rodar(rv, "fachada_lateral_aprovacao", {}, 7020569, saida=tmp_path)["status"] == "FEITO"
    # a conferência caiu depois da rotina: não passa como FEITO
    rv = RevitFalso(tmp_path, {"FACHADA LATERAL": res(feito=["fachada lateral virada"], vistas=[99])},
                    conferencia=[antes])
    item = R.rodar(rv, "fachada_lateral_aprovacao", {}, 7020569, saida=tmp_path)
    assert item["status"] == "CONFERIR" and "olhar o PDF" in item["motivo"]


def test_caixa_sem_altura_informada_sai_para_conferir(tmp_path):
    rv = RevitFalso(tmp_path, {"CAIXA DE RECARGA": res(status="CONFERIR", motivo="altura 2,00 m escolhida pelo robô")})
    item = R.rodar(rv, "caixa_recarga_volume", {}, 7020569, pedido="Memorial da caixa", saida=tmp_path)
    assert item["status"] == "CONFERIR"
    enviado = json.loads(rv.codigos[0].split("json.loads(")[1].split(")\n")[0].strip("'\""))
    assert enviado["calc"]["altura"] == 2.0 and enviado["calc"]["escolhida"]


def test_caixa_com_altura_que_nao_atinge_o_volume_nem_vai_ao_revit(tmp_path):
    rv = RevitFalso(tmp_path)
    item = R.rodar(rv, "caixa_recarga_volume", {"altura": 1.2}, 7020569, pedido="Memorial")
    assert item["status"] == "FALHOU" and "abaixo do mínimo" in item["motivo"] and not rv.chamadas


def test_rotina_que_quebra_no_revit_vira_falhou_com_o_erro(tmp_path):
    item = R.rodar(RevitFalso(tmp_path), "corte_area_descoberta", {"corte": "A"}, 1, pedido="Corte AA")
    assert item["status"] == "FALHOU" and "NameError" in item["motivo"]


# ------------------------------------------------------------------ plano da IA
def test_plano_obriga_a_ferramenta_e_limpa_o_que_a_ia_mandar():
    urlopen, enviados = ia_plano([
        {"pedido": "Altura da caixa", "acao": "ROTINA", "rotina": "caixa_recarga_volume", "params": {"altura": 9}},
        {"pedido": "Calçada", "acao": "ROTINA", "rotina": "inventada"},
        {"pedido": "Assinatura", "acao": "NAO_E_PROJETO"},
        {"pedido": "Fachada lateral", "acao": "SEM_ROTINA"}])
    itens = R.planejar(lambda k, c: M.chamar_ia(k, c, urlopen=urlopen), "k", "claude-fable-5-2",
                       [{"type": "text", "text": "despacho"}], "RR 03 QD 03 LT 05", "Senador Canedo")
    assert [i["acao"] for i in itens] == ["ROTINA", "SEM_ROTINA", "NAO_E_PROJETO", "SEM_ROTINA"]
    assert itens[0]["params"] == {}                       # altura 9 m fora da faixa
    corpo = enviados[0]
    assert corpo["tool_choice"] == {"type": "tool", "name": "plano"} and len(corpo["tools"]) == 1
    assert set(corpo["tools"][0]["input_schema"]["properties"]["itens"]["items"]["properties"]["rotina"]["enum"]) == set(R.CATALOGO)
    assert "revit_exec" not in json.dumps(corpo)          # a IA não recebe ferramenta de código


# ------------------------------------------------------------------ motor no modo rotinas (caminho inteiro)
def _pasta(tmp_path):
    arq = tmp_path / "ARQ"
    arq.mkdir()
    rvt = arq / "ARQ APROVAÇÃO - RR 03 QD 03 LT 05.rvt"
    rvt.write_bytes(b"rvt")
    (arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05.pdf").write_bytes(b"%PDF velho")
    (arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05 - ERRADO.pdf").write_bytes(b"%PDF errado")
    entrada, saida = tmp_path / "entrada", tmp_path / "saida"
    entrada.mkdir(), saida.mkdir()
    (entrada / "1-despacho.png").write_bytes(PNG)
    chave = tmp_path / "chave.txt"
    chave.write_text("sk-ant-teste")
    return arq, rvt, entrada, saida, chave


def test_motor_rotinas_parecer_de_senador_canedo_de_ponta_a_ponta(tmp_path):
    arq, rvt, entrada, saida, chave = _pasta(tmp_path)
    urlopen, enviados = ia_plano([
        {"pedido": "Compatibilizar altura da caixa de recarga", "acao": "ROTINA", "rotina": "caixa_recarga_volume"},
        {"pedido": "Memorial da caixa: mínimo 1,00 m³", "acao": "ROTINA", "rotina": "caixa_recarga_volume"},
        {"pedido": "Sentido de inclinação da calçada", "acao": "ROTINA", "rotina": "seta_inclinacao_calcada"},
        {"pedido": "Cobertura da garagem no corte AA", "acao": "ROTINA", "rotina": "corte_area_descoberta",
         "params": {"corte": "A", "ambiente": "GARAGEM"}},
        {"pedido": "Área privativa de cada fração", "acao": "ROTINA", "rotina": "area_privativa_fracao"},
        {"pedido": "Assinatura dos envolvidos", "acao": "NAO_E_PROJETO"}])
    rv = RevitFalso(arq, {
        "CAIXA DE RECARGA": res(status="CONFERIR", vistas=[6175017]),
        "REBAIXO": res(vistas=[5724134]),
        "CORTE\\s*%s": res(vistas=[7027865]),
        "TABELA DE AREAS": res(vistas=[5724134, 5445273]),
    })
    (arq / "ARQ APROVAÇÃO - RR 03 QD 03 LT 05.0001.rvt").write_bytes(b"backup do revit")
    ped = {"id": "x", "obra": "RR 03 QD 03 LT 05", "prefeitura": "SC", "obs": "",
           "anexos": [{"caminho": "x/entrada/1-despacho.png", "papel": "despacho"}]}
    r = M.rodar(ped, {"ia_chave_arquivo": str(chave)}, rvt, entrada, saida, log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert [i["status"] for i in r["itens"]] == ["CONFERIR", "CONFERIR", "FEITO", "FEITO", "FEITO", "NAO_E_PROJETO"]
    assert len(enviados) == 1                              # UMA chamada à IA
    rotas = [c[0] for c in rv.chamadas]
    assert rotas[0] == "abrir" and "salvar" in rotas and rotas[-1] == "pdf" and rv.fechou
    pdf = [c[1] for c in rv.chamadas if c[0] == "pdf"][0]
    assert pdf["ids"] == [7020569]                         # só a ARQUITETÔNICO RESIDENCIAL
    assert (arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05.pdf").read_bytes() == b"%PDF novo"
    assert (arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05 - ERRADO.pdf").read_bytes() == b"%PDF errado"
    assert not (arq / "ARQ APROVAÇÃO - RR 03 QD 03 LT 05.0001.rvt").exists()
    assert list((arq / "_backup").rglob("*.0001.rvt"))
    assert (saida / "corte_area_descoberta-7027865.png").exists()
    diag = (saida / "diagnostico.txt").read_text(encoding="utf-8")
    assert "modo ROTINAS" in diag and "plano:" in diag


def test_motor_rotinas_sem_mudanca_nao_salva_nem_troca_pdf(tmp_path):
    arq, rvt, entrada, saida, chave = _pasta(tmp_path)
    urlopen, _ = ia_plano([{"pedido": "Fachada lateral", "acao": "SEM_ROTINA"},
                           {"pedido": "Taxa", "acao": "NAO_E_PROJETO"}])
    rv = RevitFalso(arq)
    r = M.rodar({"obra": "X", "prefeitura": "SC", "anexos": []}, {"ia_chave_arquivo": str(chave)}, rvt, entrada, saida,
                log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert [i["status"] for i in r["itens"]] == ["CONFERIR", "NAO_E_PROJETO"] and "fazer à mão" in r["itens"][0]["motivo"]
    assert r["pdf"] is None and "salvar" not in [c[0] for c in rv.chamadas] and "exec" not in [c[0] for c in rv.chamadas]
    assert (arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05.pdf").read_bytes() == b"%PDF velho"


def test_alvo_do_pdf_nunca_e_o_errado(tmp_path):
    import os
    arq, rvt, *_ = _pasta(tmp_path)
    errado = arq / "ARQ APROVAÇÃO RR 03 QD 03 LT 05 - ERRADO.pdf"
    os.utime(errado, (2e9, 2e9))                           # o ERRADO é o mais novo
    assert M.alvo_pdf_aprovacao(rvt).name == "ARQ APROVAÇÃO RR 03 QD 03 LT 05.pdf"


def test_json_do_ironpython_sai_ascii_com_acento_e_inteiro_grande():
    """01/12, teste no Revit do servidor: json.dumps do IronPython 2.7 quebrou com "²" (UnicodeDecodeError) e com o
    Int64 do ElementId.Value. As rotinas escrevem o resultado com o js() próprio."""
    src = R.COMUM.split("FOLHA = doc")[0].replace("from System.Collections.Generic import List", "")
    ns = {}
    exec(src, ns)
    o = {"feito": ["VOLUME NECESSÁRIO = 1,00m³", 'aspas "x" \\ e quebra\r'], "vistas": [6175017], "mudou": True, "x": None}
    t = ns["js"](o)
    assert all(ord(c) < 128 for c in t) and json.loads(t) == o


def test_plano_repete_sem_ferramenta_obrigatoria_quando_a_api_recusa():
    """03/12: modelo com raciocínio ligado recusa tool_choice forçado (HTTP 400). O plano repete com "auto"."""
    enviados = []

    class Resp(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    import urllib.error

    def urlopen(req, timeout=0):
        corpo = json.loads(req.data.decode())
        enviados.append(corpo)
        if corpo["tool_choice"]["type"] == "tool":
            raise urllib.error.HTTPError("u", 400, "bad", {}, io.BytesIO(
                b'{"error": {"message": "Thinking may not be enabled when tool_choice forces tool use."}}'))
        return Resp(json.dumps({"content": [{"type": "thinking", "thinking": "..."}, {"type": "tool_use", "id": "p", "name": "plano",
                                "input": {"itens": [{"pedido": "Quarto 01", "acao": "ROTINA", "rotina": "quarto_empregada"}]}}]}).encode())
    itens = R.planejar(lambda k, c: M.chamar_ia(k, c, urlopen=urlopen, espera=lambda s: None), "k", "m",
                       [{"type": "text", "text": "d"}], "X", "Senador Canedo")
    assert [i["rotina"] for i in itens] == ["quarto_empregada"]
    assert [c["tool_choice"]["type"] for c in enviados] == ["tool", "auto"]


def test_sem_nenhuma_rotina_o_revit_nem_abre(tmp_path):
    arq, rvt, entrada, saida, chave = _pasta(tmp_path)
    urlopen, _ = ia_plano([{"pedido": "Fachada lateral", "acao": "SEM_ROTINA"}])
    rv = RevitFalso(arq)
    r = M.rodar({"obra": "X", "prefeitura": "SC", "anexos": []}, {"ia_chave_arquivo": str(chave)}, rvt, entrada, saida,
                log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert rv.chamadas == [] and [i["status"] for i in r["itens"]] == ["CONFERIR"]
    assert "plano:" in (saida / "diagnostico.txt").read_text(encoding="utf-8")


def test_modelo_que_nao_salva_nao_fica_feito(tmp_path):
    arq, rvt, entrada, saida, chave = _pasta(tmp_path)
    urlopen, _ = ia_plano([{"pedido": "Quarto 01", "acao": "ROTINA", "rotina": "quarto_empregada"}])

    class NaoSalva(RevitFalso):
        def chamar(self, rota, dados=None, tempo=0):
            if rota == "salvar":
                self.chamadas.append((rota, dados or {}))
                return {"ok": False, "erro": "arquivo somente leitura"}
            return super().chamar(rota, dados, tempo)
    rv = NaoSalva(arq, {"QUARTO DE EMPREGADA": res(vistas=[])})
    r = M.rodar({"obra": "X", "prefeitura": "SC", "anexos": []}, {"ia_chave_arquivo": str(chave)}, rvt, entrada, saida,
                log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert [i["status"] for i in r["itens"]] == ["FALHOU"] and "não salvou" in r["itens"][0]["motivo"]
    assert r["pdf"] is None and any("NÃO foi salvo" in a for a in r["avisos"])


def test_pdf_que_nao_sai_vira_item_falhou(tmp_path):
    arq, rvt, entrada, saida, chave = _pasta(tmp_path)
    urlopen, _ = ia_plano([{"pedido": "Quarto 01", "acao": "ROTINA", "rotina": "quarto_empregada"}])

    class SemPdf(RevitFalso):
        def chamar(self, rota, dados=None, tempo=0):
            if rota == "pdf":
                return {"ok": False, "erro": "impressora"}
            return super().chamar(rota, dados, tempo)
    rv = SemPdf(arq, {"QUARTO DE EMPREGADA": res(vistas=[])})
    r = M.rodar({"obra": "X", "prefeitura": "SC", "anexos": []}, {"ia_chave_arquivo": str(chave)}, rvt, entrada, saida,
                log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert [i["status"] for i in r["itens"]] == ["FEITO", "FALHOU"] and "PDF" in r["itens"][1]["pedido"]


def test_rotina_quarto_empregada_no_catalogo_e_no_plano():
    assert "quarto_empregada" in R.CATALOGO and "quarto_empregada" in R.CODIGO
    assert "QUARTO DE EMPREGADA" in R.montar("quarto_empregada", {"folha": 1})
    assert "quarto_empregada" in R.instrucoes_plano("X", "Senador Canedo")


def _trecho(codigo, ate):
    return codigo.split(ate)[0]


def test_data_da_prancha_mantem_o_formato():
    """03/12: rotina data_prancha — troca só a data, no formato que já estava."""
    import unicodedata
    esc = {"re": re, "PARAMS": {"hoje": {"dmy": "03/12/2026", "dmy2": "03/12/26", "my": "12/2026", "mes": "DEZEMBRO/2026"}},
           "N": lambda s: unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().upper()}
    exec(_trecho(R.DATA, "def fazer"), esc)
    nova = esc["nova"]
    assert nova("15/08/2026") == "03/12/2026" and nova("DATA: 1/2/25") == "DATA: 03/12/26"
    assert nova("08/2026") == "12/2026" and nova("AGOSTO/2026") == "DEZEMBRO/2026"
    assert nova("março de 2026") == "DEZEMBRO/2026" and nova("sem data") is None


def test_trocar_texto_acha_com_espaco_e_pontuacao_diferentes():
    esc = {"re": re}
    exec(_trecho(R.TEXTO, "def notas"), esc)
    rx = esc["padrao"]("ART 128 LC 171/2008")
    assert rx.search("MEMORIAL - ART. 128 - LC 171/2008") and rx.search("art.128 lc 171/2008")
    assert not esc["padrao"]("LC 171/2008").search("LC 349/2022")


def test_trocar_texto_sem_trocas_nem_vai_ao_revit(tmp_path):
    rv = RevitFalso(tmp_path)
    item = R.rodar(rv, "trocar_texto", {"trocas": [{"de": "ab", "para": "x"}]}, 1, pedido="Grafia")
    assert item["status"] == "CONFERIR" and not rv.chamadas
    p = R.limpar_params("trocar_texto", {"trocas": [{"de": "HABITAÇAO", "para": "HABITAÇÃO"}, "lixo", {"de": "x"}]})
    assert p == {"trocas": [{"de": "HABITAÇAO", "para": "HABITAÇÃO"}]}


# ------------------------------------------------------------------ 11/12: representante legal no carimbo
def test_representante_legal_vem_do_cadastro_e_o_cpf_nao_vai_para_o_relatorio(tmp_path):
    rv = RevitFalso(tmp_path, {"representante legal no carimbo": res(
        feito=["carimbo: REPRESENTANTE LEGAL: FULANO e CPF (***.***.**9-00) abaixo do proprietário"], vistas=[7020569])})
    item = R.rodar(rv, "representante_legal_carimbo", {"cpf": "inventado"}, 7020569, pedido="Responsável legal no carimbo",
                   saida=tmp_path, ped={"obra_id": "abc"},
                   representante=lambda obra, cfg: {"nome": "Fulano", "cpf": "123.456.789-00"} if obra == "abc" else {})
    enviado = json.loads(rv.codigos[0].split("json.loads(")[1].split(")\n")[0].strip("'\""))
    assert enviado["nome"] == "Fulano" and enviado["cpf"] == "123.456.789-00"   # do cadastro, não da IA
    assert item["status"] == "FEITO" and "123.456" not in item["feito"]


def test_representante_sem_cadastro_nem_vai_ao_revit(tmp_path):
    rv = RevitFalso(tmp_path)
    item = R.rodar(rv, "representante_legal_carimbo", {}, 7020569, pedido="Carimbo", ped={"obra_id": "x"},
                   representante=lambda obra, cfg: {"erro": "a obra não está ligada a um proprietário do cadastro"})
    assert item["status"] == "CONFERIR" and "cadastro" in item["motivo"] and not rv.chamadas


def test_representante_da_obra_le_o_notion(tmp_path):
    tok = tmp_path / "notion.txt"
    tok.write_text("t", encoding="utf-8")
    paginas = {"obra1": {"PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": [{"id": "cad1"}]}},
               "cad1": {"REPRESENTANTE NOME": {"type": "rich_text", "rich_text": [{"plain_text": "JOSÉ DA SILVA"}]},
                        "REPRESENTANTE CPF": {"type": "rich_text", "rich_text": [{"plain_text": "000.000.000-00"}]}}}

    class Resp:
        def __init__(self, d):
            self.d = d
        def read(self):
            return json.dumps({"properties": self.d}).encode()
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False
    r = R.representante_da_obra("obra1", {"_notion_arq": str(tok)},
                                urlopen=lambda req, timeout=0: Resp(paginas[req.full_url.rsplit("/", 1)[1]]))
    assert r == {"nome": "JOSÉ DA SILVA", "cpf": "000.000.000-00"}
    assert "erro" in R.representante_da_obra("", {"_notion_arq": str(tok)})


def test_representante_sem_ligacao_procura_pelo_nome_como_a_aba_obras(tmp_path):
    """15/12: obra sem PROPRIETÁRIO (CADASTRO) ligado → procura no cadastro pelo nome do proprietário (sem LTDA, sem acento)."""
    tok = tmp_path / "notion.txt"
    tok.write_text("t", encoding="utf-8")
    rt = lambda t: {"type": "rich_text", "rich_text": [{"plain_text": t}]}
    tit = lambda t: {"type": "title", "title": [{"plain_text": t}]}
    gets = {"pages/obra1": {"parent": {"database_id": "baseobras"},
                            "properties": {"PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": []},
                                           "Proprietário": rt("Moura Dantas Empreendimentos LTDA")}},
            "databases/baseobras": {"properties": {"PROPRIETÁRIO (CADASTRO)": {"type": "relation",
                                                                                "relation": {"database_id": "cadastro"}}}}}
    cadastro = [{"properties": {"Nome": tit("MOURA DANTAS EMPREENDIMENTOS"), "REPRESENTANTE NOME": rt("JOSÉ DA SILVA"),
                                "REPRESENTANTE CPF": rt("000.000.000-00")}},
                {"properties": {"Nome": tit("MOURA DANTAS OUTRA"), "REPRESENTANTE NOME": rt("OUTRO")}}]
    pedidos = []

    class Resp:
        def __init__(self, d):
            self.d = d
        def read(self):
            return json.dumps(self.d).encode()
        def __enter__(self):
            return self
        def __exit__(self, *a):
            return False

    def abrir(req, timeout=0):
        cam = req.full_url.split("/v1/", 1)[1]
        pedidos.append((req.get_method(), cam, req.data))
        return Resp({"results": cadastro} if cam == "databases/cadastro/query" else gets[cam])
    r = R.representante_da_obra("obra1", {"_notion_arq": str(tok)}, urlopen=abrir)
    assert r == {"nome": "JOSÉ DA SILVA", "cpf": "000.000.000-00"}
    assert ("POST", "databases/cadastro/query") == pedidos[-1][:2] and b"MOURA" in pedidos[-1][2]
    cadastro.append(dict(cadastro[0]))                   # dois com o mesmo nome: não chuta
    assert "mais de uma vez" in R.representante_da_obra("obra1", {"_notion_arq": str(tok)}, urlopen=abrir)["erro"]


def test_representante_pelo_banco_sem_notion():
    """23/12: com o cadastro no banco, a obra e o proprietário vêm do portal; nada de chave do Notion."""
    rt = lambda t: {"type": "rich_text", "rich_text": [{"plain_text": t}]}
    cad = {"PROPRIETÁRIO": {"type": "title", "title": [{"plain_text": "MOURA DANTAS EMPREENDIMENTOS"}]},
           "REPRESENTANTE NOME": rt("JOSÉ DA SILVA"), "REPRESENTANTE CPF": rt("000.000.000-00")}

    class Portal:
        obra = {"PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": [{"id": "cad1"}]}}
        pags = [{"properties": cad}]

        def atender(self, metodo, caminho, sem_arquivos=False):
            assert metodo == "GET" and sem_arquivos
            return {"pages/obra1": {"properties": self.obra}, "pages/cad1": {"properties": cad}}.get(caminho)

        def ler(self, base):
            assert base == R.BASE_PROPRIETARIOS
            return self.pags
    certo = {"nome": "JOSÉ DA SILVA", "cpf": "000.000.000-00"}
    p = Portal()
    assert R.representante_da_obra("obra1", {}, portal=p) == certo
    p.obra = {"PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": []}, "Proprietário": rt("Moura Dantas Empreendimentos LTDA")}
    assert R.representante_da_obra("obra1", {}, portal=p) == certo
    p.pags = p.pags * 2
    assert "mais de uma vez" in R.representante_da_obra("obra1", {}, portal=p)["erro"]
    assert "erro" in R.representante_da_obra("outra", {}, portal=p) and "erro" in R.representante_da_obra("", {}, portal=p)


def test_piso_tatil_no_catalogo_com_faixas_limpas(tmp_path):
    assert "piso_tatil_centro" in R.CATALOGO and "piso_tatil_centro" in R.CODIGO
    assert R.limpar_params("piso_tatil_centro", {"acesso": "0,80", "servico": 9, "x": 1}) == {"acesso": 0.8}
    rv = RevitFalso(tmp_path, {"piso tátil no centro": res(feito=["piso tátil 1 movido 10 cm"], vistas=[5724134])})
    item = R.rodar(rv, "piso_tatil_centro", {}, 7020569, pedido="Centralizar o piso tátil", saida=tmp_path)
    assert item["status"] == "FEITO" and item["mudou"]


def test_fachada_lateral_no_catalogo_e_sem_parametro(tmp_path):
    assert "fachada_lateral_aprovacao" in R.CATALOGO and "fachada_lateral_aprovacao" in R.CODIGO
    assert R.limpar_params("fachada_lateral_aprovacao", {"x": 1}) == {}
    rv = RevitFalso(tmp_path, {"fachada lateral de aprovação": res(status="CONFERIR", feito=["virada"], vistas=[7034392])})
    item = R.rodar(rv, "fachada_lateral_aprovacao", {}, 7020569, pedido="Corrigir a fachada lateral", saida=tmp_path)
    assert item["status"] == "CONFERIR" and (tmp_path / "fachada_lateral_aprovacao-7034392.png").exists()


def test_texto_corte_cobertura_no_catalogo(tmp_path):
    assert "texto_corte_cobertura" in R.CATALOGO and "texto_corte_cobertura" in R.CODIGO
    rv = RevitFalso(tmp_path, {"texto de cobertura nos cortes": res(
        feito=["CORTE A-A: 'TIPO DE ACABAMENTO LAJE' → 'TELHA FIBROCIMENTO'", "CORTE A-A: texto 'LAJE' na laje"],
        vistas=[3886049])})
    item = R.rodar(rv, "texto_corte_cobertura", {}, 7020569, pedido="Texto nos cortes", saida=tmp_path)
    assert item["status"] == "FEITO" and "'TELHA FIBROCIMENTO'" in item["feito"] and "'LAJE'" in item["feito"]


def test_cortes_telha_no_telhado_e_laje_na_laje_nunca_junto():
    """15/12 (dono): onde é telhado, o tipo de telha; onde é laje, LAJE. Nunca 'TELHA + LAJE' no mesmo texto."""
    cod = R.montar("texto_corte_cobertura", {"folha": 1})
    assert "+ LAJE" not in cod.split("COBERTURA")[0] and 'novo = em[0]\n' in cod
    assert 'u"LAJE", tipo.Id' in cod                       # texto LAJE novo na laje
    assert "TELHA FIBROCIMENTO + LAJE" not in R.CATALOGO["texto_corte_cobertura"]["quando"].replace("nunca", "")


def test_vaga_no_catalogo_com_limites(tmp_path):
    assert "vaga_projecao" in R.CATALOGO and "vaga_projecao" in R.CODIGO
    assert R.limpar_params("vaga_projecao", {"largura": "2,5", "comprimento": 5, "x": 1}) == {"largura": 2.5, "comprimento": 5.0}
    assert R.limpar_params("vaga_projecao", {"comprimento": 50}) == {}          # fora da faixa: descarta
    rv = RevitFalso(tmp_path, {"projeção da vaga": res(feito=["PLANTA BAIXA: projeção da vaga 2,50 x 4,80 → 2,50 x 5,00"],
                                                        vistas=[5724134])})
    item = R.rodar(rv, "vaga_projecao", {}, 7020569, pedido="Projeção da garagem 2,50x5,00", saida=tmp_path)
    assert item["status"] == "FEITO" and "4,80 → 2,50 x 5,00" in item["feito"]


def test_carimbo_edita_a_linha_do_socio_e_cortes_leem_o_material_da_calha():
    """15/12 (LT 11): o sócio errado fica num texto com CPF e TÍTULO — edita a linha, não escreve por cima;
    o dizer da telha vinha no parâmetro MATERIAL da anotação CALHAS."""
    cod = R.montar("representante_legal_carimbo", {"nome": "FULANO", "cpf": "000.000.000-00"})
    assert "def editar_socio" in cod and "if editar_socio(nome, cpf, velhos):" in cod
    assert '"PROPRIETARIO LEGAL", "SOCIO"' in cod
    cod = R.montar("texto_corte_cobertura", {})
    assert "class Rotulo" in cod and "OfClass(FamilyInstance)" in cod
    assert "TELHA + LAJE" in R.CATALOGO["texto_corte_cobertura"]["quando"] or "LAJE" in R.CATALOGO["texto_corte_cobertura"]["quando"]
    assert "sócio/representante errado" in R.CATALOGO["representante_legal_carimbo"]["quando"]


def test_rotinas_novas_de_cotas_e_cobertura_montam_e_entram_no_plano():
    """20/12 (LT 15): elementos de cobertura nos cortes, altura total nos cortes e recuo frontal na planta."""
    for rot in ("elementos_cobertura_cortes", "cota_altura_total_cortes", "cota_recuo_frontal"):
        assert rot in R.CATALOGO and rot in R.CODIGO
        cod = R.montar(rot, {"folha": 7020569})
        compile(cod, rot, "exec")
        assert "##RES##" in cod and "transacao(" in cod
        assert R.limpar_params(rot, {"qualquer": 1}) == {}
        assert rot in R.instrucoes_plano("TB 19 QD 50 LT 15", "Senador Canedo")
    assert "def elementos()" in R.CODIGO["elementos_cobertura_cortes"] and "def fazer()" in R.CODIGO["elementos_cobertura_cortes"]
    assert 'nd.Below = u"ALTURA TOTAL"' in R.CODIGO["cota_altura_total_cortes"]
    assert 'nd.Below = u"RECUO"' not in R.CODIGO["cota_recuo_frontal"]   # 20/12: o dono não quer o rótulo
    assert "vista ao fundo" in R.CODIGO["texto_corte_cobertura"]      # LAJE só na laje cortada


def test_calha_e_rufo_so_na_peca_cortada_com_seta():
    """20/12 (LT 15): CALHA/RUFO tinham ficado soltos no corte (calha vista ao fundo, rufo não modelado)."""
    cod = R.CODIGO["elementos_cobertura_cortes"]
    assert "AddLeader(TextNoteLeaderTypes.TNLT_STRAIGHT_L)" in cod and "def cortada(b)" in cod
    assert "o telhado não encosta em parede mais alta" not in cod      # o RUFO "pela geometria" saiu
    assert "nenhuma peça de %s do modelo" in cod


def test_medidas_do_terreno_so_com_certidao():
    """20/12 (LT 15): área/medidas do lote só mudam conferidas com a certidão; sem ela o robô pede."""
    class Rv:
        chamadas = []
        def chamar(self, rota, p, **k):
            self.chamadas.append((rota, p))
            return {"ok": True, "saida": ""}
    rv = Rv()
    params = {"area": "265,17 m²", "frente": "10,296", "fundos": "10,017", "direito": "25,00", "esquerdo": "25"}
    r = R.rodar(rv, "medidas_terreno_certidao", params, 1, ped={"obra": "TB 19 QD 50 LT 15", "anexos": [{"papel": "despacho"}]})
    assert r["status"] == "CONFERIR" and "certidão" in r["motivo"] and not rv.chamadas
    r = R.rodar(rv, "medidas_terreno_certidao", params, 1,
                ped={"obra": "TB 19 QD 50 LT 15", "anexos": [{"papel": "escritura"}]})
    cod = [p["codigo"] for rota, p in rv.chamadas if rota == "exec" and "SITUACAO" not in p["codigo"] and "VAL = " in p["codigo"]]
    assert cod and '"area": "265,17"' in cod[0] and '"fundos": "10,017"' in cod[0] and '"esquerdo": "25,00"' in cod[0]
    assert '"lote": "15"' in cod[0]


def test_recuo_sem_rotulo_recuo():
    assert 'Below = u"RECUO"' not in R.CODIGO["cota_recuo_frontal"]


def test_volume_da_fachada_frontal():
    """21/12 (LT 15): o 'volume na lateral do recuo' some só da fachada frontal e o canto do volume alto é fechado."""
    cod = R.CODIGO["volume_fachada_frontal"]
    assert "v.HideElements(ids)" in cod and "NewDetailCurve" in cod and "FRONTAL" in cod
    assert "volume_fachada_frontal" in R.instrucoes_plano("TB 19 QD 50 LT 15", "Senador Canedo")
    compile(R.montar("volume_fachada_frontal", {"folha": 1}), "x", "exec")


def test_rodar_de_novo_nao_estraga():
    """21/12 (LT 15): na 2ª rodada a inclinação da telha foi cortada e a cota do recuo saiu em dobro."""
    assert "N(novo) in N(velho)" in R.CODIGO["elementos_cobertura_cortes"]
    assert "min(faixas, key=dist)" in R.CODIGO["cota_recuo_frontal"]


def test_rotinas_padrao_c32():
    """29/12 (LT 14): itens comuns de Senador Canedo que caíam sem rotina."""
    for r in ("indicar_fachadas_cortes", "largura_calcada_situacao", "numero_prancha"):
        assert r in R.CATALOGO and r in R.CODIGO
        compile(R.montar(r, {"folha": 1}), "x", "exec")
    assert "UnhideElements" in R.CODIGO["indicar_fachadas_cortes"]
    assert "NewDimension" in R.CODIGO["largura_calcada_situacao"]
    assert R.limpar_params("largura_calcada_situacao", {"caixa_rua": "false"}) == {"caixa_rua": False}
    assert "incompatível" in R.CATALOGO["volume_fachada_frontal"]["quando"]
    inst = R.instrucoes_plano("TB 19 QD 50 LT 14", "Senador Canedo")
    assert "SENTIDO" in inst and "Na dúvida entre ROTINA e SEM_ROTINA" in inst and "exatamente" not in inst


def test_recuo_pedido_na_fachada_sai_conferir():
    class Rv:
        def chamar(self, rota, dados=None, tempo=900):
            if "_conferir" in str(dados) or "CONFERE" in str(dados)[:0]:
                return {"saida": ""}
            return {"saida": '##RES##{"status": "FEITO", "feito": ["cota do recuo"], "avisos": [], "vistas": [], "mudou": false}'}
    it = R.rodar(Rv(), "cota_recuo_frontal", {}, 1, pedido="Fachada frontal - indicar o recuo frontal por cota")
    assert it["status"] == "CONFERIR" and "fachada frontal" in it["motivo"]


def test_prancha_unica_c33():
    """29/12 (LT 16): projeto de uma folha só — a numeração vira FOLHA ÚNICA (regra do Morais)."""
    cod = R.CODIGO["numero_prancha"]
    assert u'novo = u"ÚNICA"' in cod and "IsPlaceholder" in cod
    assert "FOLHA ÚNICA" in R.CATALOGO["numero_prancha"]["quando"]
    compile(R.montar("numero_prancha", {"folha": 1}), "x", "exec")


def test_volume_ja_oculto_c34():
    """29/12 (LT 16, 2ª rodada): o volume já oculto saía 'não achei volume — conferir'."""
    cod = R.CODIGO["volume_fachada_frontal"]
    assert "já estava oculto" in cod and "ja_ocultas.append(w)" in cod
    compile(R.montar("volume_fachada_frontal", {"folha": 1}), "x", "exec")
