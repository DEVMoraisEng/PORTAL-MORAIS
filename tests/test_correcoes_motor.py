# -*- coding: utf-8 -*-
"""Motor do robô de correções (servidor/correcoes_motor.py): conversa com a IA (falsa), ferramentas no Revit
(falso), salvar e trocar o PDF de aprovação. Os testes de conversa livre usam "modo": "livre" (o padrão, desde
01/12, é o modo "rotinas" — ver tests/test_correcoes_rotinas.py)."""
import base64
import io
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import correcoes_motor as M  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFUlEQVR4XmP8//8/AwwwwVkMDHg4AJZuAwUa4ET8AAAAAElFTkSuQmCC")


class RevitFalso:
    def __init__(self, pasta):
        self.pasta, self.chamadas, self.fechou = pasta, [], False

    def garantir(self):
        pass

    def fechar(self):
        self.fechou = True

    def chamar(self, rota, dados=None, tempo=0):
        self.chamadas.append((rota, dados or {}))
        if rota == "vistas":
            return {"ok": True, "vistas": [{"id": 7020569, "nome": "01 - APROVAÇÃO", "tipo": "DrawingSheet"},
                                           {"id": 5724134, "nome": "PLANTA BAIXA", "tipo": "FloorPlan"}]}
        if rota == "exec":
            return {"ok": True, "saida": "renomeado"}
        if rota == "imagem":
            return {"ok": True, "png": base64.b64encode(PNG).decode()}
        if rota == "pdf":
            (pathlib.Path(dados["pasta"]) / (dados["nome"] + ".pdf")).write_bytes(b"%PDF novo")
            return {"ok": True}
        return {"ok": True}


def ia_roteiro(respostas):
    """urlopen falso: devolve as respostas da IA em sequência e guarda o que foi enviado."""
    enviados = []

    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout=0):
        enviados.append(json.loads(req.data.decode()))
        return R(json.dumps(respostas[len(enviados) - 1]).encode())
    return urlopen, enviados


def uso(id_, nome, ent):
    return {"type": "tool_use", "id": id_, "name": nome, "input": ent}


def test_conversa_inteira_salva_e_troca_o_pdf(tmp_path):
    arq = tmp_path / "ARQ"
    arq.mkdir()
    rvt = arq / "ARQ - TB 19 QD 50 LT 09.rvt"
    rvt.write_bytes(b"rvt")
    (arq / "ARQ APROVAÇÃO - TB 19 QD 50 LT 09.pdf").write_bytes(b"%PDF velho")
    entrada, saida = tmp_path / "entrada", tmp_path / "saida"
    entrada.mkdir(), saida.mkdir()
    (entrada / "1-despacho.png").write_bytes(PNG)
    chave = tmp_path / "chave.txt"
    chave.write_text("sk-ant-teste")
    respostas = [
        {"content": [uso("t1", "revit_vistas", {})], "usage": {"input_tokens": 100, "output_tokens": 10}},
        {"content": [uso("t2", "revit_exec", {"para_que": "renomear quartos", "codigo": "print(1)"}),
                     uso("t3", "revit_imagem", {"id": 7020569})], "usage": {"input_tokens": 100, "output_tokens": 10}},
        {"content": [uso("t4", "registrar_item", {"pedido": "Rever dimensão do Quarto 01", "status": "FEITO", "feito": "renomeado"}),
                     uso("t5", "registrar_item", {"pedido": "Recolher taxa", "status": "NAO_E_PROJETO", "motivo": "documento"})],
         "usage": {"input_tokens": 100, "output_tokens": 10}},
        {"content": [uso("t6", "concluir", {"pranchas_pdf": [7020569], "resumo": "1 item feito"})], "usage": {"input_tokens": 1, "output_tokens": 1}},
    ]
    urlopen, enviados = ia_roteiro(respostas)
    rv = RevitFalso(arq)
    ped = {"obra": "TB 19 QD 50 LT 09", "prefeitura": "SC", "obs": "",
           "anexos": [{"caminho": "x/entrada/1-despacho.png", "papel": "despacho"}]}
    r = M.rodar(ped, {"ia_chave_arquivo": str(chave), "modo": "livre"}, rvt, entrada, saida, log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert [i["status"] for i in r["itens"]] == ["FEITO", "NAO_E_PROJETO"]
    rotas = [c[0] for c in rv.chamadas]
    assert rotas[0] == "abrir" and "salvar" in rotas and rotas[-1] == "pdf" and rv.fechou
    assert (arq / "ARQ APROVAÇÃO - TB 19 QD 50 LT 09.pdf").read_bytes() == b"%PDF novo"
    assert list((arq / "_backup").rglob("*.pdf"))[0].read_bytes() == b"%PDF velho"
    assert pathlib.Path(r["pdf"]).exists() and not (arq / "_robo_pdf.pdf").exists()
    # a 1ª mensagem leva o despacho como imagem e as regras vão no system
    primeira = enviados[0]["messages"][0]["content"]
    assert any(b["type"] == "image" for b in primeira) and "QUARTO DE EMPREGADA" in enviados[0]["system"]
    assert enviados[0]["model"] == "claude-opus-5-5"


def test_sem_item_feito_nao_salva_nem_mexe_no_pdf(tmp_path):
    arq = tmp_path / "ARQ"
    arq.mkdir()
    rvt = arq / "ARQ - X.rvt"
    rvt.write_bytes(b"rvt")
    entrada, saida = tmp_path / "e", tmp_path / "s"
    entrada.mkdir(), saida.mkdir()
    (entrada / "1-d.png").write_bytes(PNG)
    chave = tmp_path / "k"
    chave.write_text("k")
    urlopen, _ = ia_roteiro([
        {"content": [uso("a", "registrar_item", {"pedido": "CPF", "status": "FALHOU", "motivo": "falta a escritura"}),
                     uso("b", "concluir", {"pranchas_pdf": [1]})], "usage": {}}])
    rv = RevitFalso(arq)
    r = M.rodar({"obra": "X", "prefeitura": "GYN", "anexos": []}, {"ia_chave_arquivo": str(chave), "modo": "livre"}, rvt, entrada, saida,
                log=lambda *_: None, revit=rv, urlopen=urlopen)
    assert r["pdf"] is None and "salvar" not in [c[0] for c in rv.chamadas] and rv.fechou


def test_limite_de_passos_para_a_conversa(tmp_path):
    rv = RevitFalso(tmp_path)
    s = M.Sessao(rv, log=lambda *_: None)
    urlopen, enviados = ia_roteiro([{"content": [uso(str(i), "revit_vistas", {})], "usage": {}} for i in range(10)])
    g = M.conversar(s, "k", "m", "sis", [{"type": "text", "text": "oi"}], max_passos=3, max_tokens=10**9, urlopen=urlopen)
    assert g["passos"] == 3 and not s.concluiu and len(enviados) == 3


def test_poda_mantem_so_as_ultimas_imagens_de_vista():
    img = {"type": "image", "source": {}}
    msgs = [{"role": "user", "content": [img]}] + [
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": str(i), "content": [dict(img)]}]} for i in range(6)]
    M.podar_imagens(msgs, manter=2)
    tipos = [m["content"][0]["content"][0]["type"] for m in msgs[1:]]
    assert tipos == ["text"] * 4 + ["image"] * 2 and msgs[0]["content"][0]["type"] == "image"


def test_registrar_item_recusa_status_estranho():
    s = M.Sessao(RevitFalso(pathlib.Path(".")), log=lambda *_: None)
    assert s.ferramenta("registrar_item", {"pedido": "x", "status": "TALVEZ"}) == "status inválido" and not s.itens


def test_queda_de_rede_da_ia_e_repetida():
    import urllib.error
    falhas = [urllib.error.URLError("EOF occurred in violation of protocol (_ssl.c:2427)"), ConnectionResetError()]

    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout=0):
        if falhas:
            raise falhas.pop(0)
        return R(b'{"content": [], "usage": {}}')
    esperas = []
    assert M.chamar_ia("k", {}, urlopen=urlopen, espera=esperas.append) == {"content": [], "usage": {}}
    assert esperas == [15, 30]


def test_ia_caindo_no_meio_mantem_o_que_ja_foi_feito(tmp_path):
    import urllib.error
    rv = RevitFalso(tmp_path)
    s = M.Sessao(rv, log=lambda *_: None)
    primeira = [{"content": [uso("a", "registrar_item", {"pedido": "Quarto 01", "status": "FEITO", "feito": "renomeado"})], "usage": {}}]

    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False
    chamadas = []

    def urlopen(req, timeout=0):
        chamadas.append(1)
        if len(chamadas) == 1:
            return R(json.dumps(primeira[0]).encode())
        raise urllib.error.URLError("EOF occurred in violation of protocol")
    M.time.sleep, antigo = (lambda *_: None), M.time.sleep
    try:
        g = M.conversar(s, "k", "m", "sis", [{"type": "text", "text": "oi"}], 10, 10**9, urlopen=urlopen)
    finally:
        M.time.sleep = antigo
    assert "EOF" in g["erro"] and [i["status"] for i in s.itens] == ["FEITO"]


def test_resultados_antigos_ficam_curtos():
    msgs = [{"role": "user", "content": "x"}] + [
        {"role": "user", "content": [{"type": "tool_result", "tool_use_id": str(i), "content": "a" * 5000}]} for i in range(20)]
    M.encurtar_antigos(msgs, recentes=5, limite=100)
    assert len(msgs[1]["content"][0]["content"]) < 200 and len(msgs[-1]["content"][0]["content"]) == 5000


def test_erro_400_da_ia_traz_o_motivo():
    import urllib.error

    def urlopen(req, timeout=0):
        raise urllib.error.HTTPError("u", 400, "Bad Request", {}, io.BytesIO(
            b'{"type":"error","error":{"type":"invalid_request_error","message":"messages.3.content.0: image too large"}}'))
    try:
        M.chamar_ia("k", {}, urlopen=urlopen, espera=lambda *_: None)
    except RuntimeError as e:
        assert "HTTP 400" in str(e) and "image too large" in str(e)
    else:
        raise AssertionError("devia dar erro")


def test_acento_quebrado_do_ironpython_volta_e_nao_vai_para_a_ia():
    assert M.reparar("AUTOMA\udcc7\udcd5ES") == "AUTOMAÇÕES"
    assert M.reparar("x\ud800y") == "x?y"
    enviado = []

    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def urlopen(req, timeout=0):
        enviado.append(req.data)
        return R(b'{"content": []}')
    M.chamar_ia("k", {"messages": [{"role": "user", "content": "QUARTO DE EMPREGADA \udcc1REA"}]}, urlopen=urlopen)
    assert "ÁREA".encode("utf-8") in enviado[0] or b"\\u00c1REA" in enviado[0]
    assert b"\\udcc1" not in enviado[0]


def test_enxugar_o_historico_tira_o_raciocinio_das_respostas_seguintes(tmp_path):
    """30/11: HTTP 400 "Invalid signature in thinking block" — o motor mexia no histórico e mantinha o raciocínio."""
    pensa = {"type": "thinking", "thinking": "…", "signature": "s"}
    respostas = [{"content": [dict(pensa), uso(str(i), "revit_imagem", {"id": 1})], "usage": {}} for i in range(7)]
    respostas.append({"content": [uso("fim", "concluir", {"pranchas_pdf": [1]})], "usage": {}})
    urlopen, enviados = ia_roteiro(respostas)
    s = M.Sessao(RevitFalso(tmp_path), log=lambda *_: None)
    M.conversar(s, "k", "m", "sis", [{"type": "text", "text": "oi"}], 50, 10**9, urlopen=urlopen)
    ultimo = enviados[-1]["messages"]
    mexida = min(i for i, m in enumerate(ultimo) if "imagem antiga removida" in json.dumps(m, ensure_ascii=False))
    for i, m in enumerate(ultimo):
        tem = m["role"] == "assistant" and any(b.get("type") == "thinking" for b in m["content"])
        assert tem == (m["role"] == "assistant" and i < mexida), i
    assert all(m["content"] for m in ultimo)


def test_resposta_cortada_ou_sem_ferramenta_nao_encerra_calada(tmp_path):
    """30/11 20:09: a conversa terminou sem aviso (resposta sem ferramenta e sem end_turn)."""
    respostas = [
        {"content": [{"type": "thinking", "thinking": "x", "signature": "s"}], "stop_reason": "max_tokens", "usage": {}},
        {"content": [{"type": "text", "text": "vou continuar"}], "stop_reason": "end_turn", "usage": {}},
        {"content": [uso("a", "registrar_item", {"pedido": "x", "status": "FEITO", "feito": "ok"}),
                     uso("b", "concluir", {"pranchas_pdf": [7020569]})], "stop_reason": "tool_use", "usage": {}},
    ]
    urlopen, enviados = ia_roteiro(respostas)
    s = M.Sessao(RevitFalso(tmp_path), log=lambda *_: None)
    s.diario_arquivo = tmp_path / "diagnostico.txt"
    g = M.conversar(s, "k", "m", "sis", [{"type": "text", "text": "oi"}], 50, 10**9, urlopen=urlopen)
    assert s.concluiu and [i["status"] for i in s.itens] == ["FEITO"] and g["cortes"] == 1
    assert enviados[0]["max_tokens"] == 16000 and enviados[1]["max_tokens"] == 32000
    d = s.diario_arquivo.read_text(encoding="utf-8")
    assert "stop_reason=max_tokens" in d and "ferramenta registrar_item" in d


def test_ia_que_nunca_usa_ferramenta_para_com_motivo(tmp_path):
    urlopen, _ = ia_roteiro([{"content": [{"type": "text", "text": "…"}], "stop_reason": "end_turn", "usage": {}}] * 8)
    s = M.Sessao(RevitFalso(tmp_path), log=lambda *_: None)
    g = M.conversar(s, "k", "m", "sis", [{"type": "text", "text": "oi"}], 50, 10**9, urlopen=urlopen)
    assert "sem usar ferramenta" in g["parou"]


def test_prancha_de_aprovacao_e_a_arquitetonico_residencial(tmp_path):
    class RV(RevitFalso):
        def chamar(self, rota, dados=None, tempo=0):
            return {"ok": True, "vistas": [
                {"id": 1, "nome": "PROJETO EXECUTIVO", "tipo": "DrawingSheet", "tipo_folha": "Folha A1 : EXECUTIVO"},
                {"id": 2, "nome": "ARQUITETÔNICO RESIDENCIAL", "tipo": "DrawingSheet", "tipo_folha": ".FOLHAS - APROVAÇÃO GERAL : Folha A1 - MORAIS"},
                {"id": 3, "nome": "PLANTA BAIXA", "tipo": "FloorPlan"}]}
    assert M.prancha_aprovacao(RV(tmp_path)) == [2]


def test_ia_limitada_ao_opus():
    """15/12: o dono limitou a IA do robô ao Opus — Fable/Sonnet na config ou no corpo viram Opus 5.5, esforço high."""
    assert M.modelo_ia({}) == "claude-opus-5-5"
    assert M.modelo_ia({"ia_modelo": "claude-fable-5-2"}) == "claude-opus-5-5"
    assert M.modelo_ia({"ia_modelo": "claude-sonnet-5-5"}) == "claude-opus-5-5"
    assert M.modelo_ia({"ia_modelo": "claude-opus-5"}) == "claude-opus-5"
    enviados = []

    class R:
        def __enter__(self): return self
        def __exit__(self, *a): return False
        def read(self): return b'{"content": []}'

    def urlopen(req, timeout=None):
        import json
        enviados.append(json.loads(req.data.decode("utf-8")))
        return R()

    M.chamar_ia("k", {"model": "claude-fable-5-2", "max_tokens": 10, "messages": []}, urlopen=urlopen)
    assert enviados[0]["model"] == "claude-opus-5-5"
    assert enviados[0]["output_config"]["effort"] == "high"
