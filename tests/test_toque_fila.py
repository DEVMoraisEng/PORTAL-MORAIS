# -*- coding: utf-8 -*-
"""Toque da FILA ROBÔ (16/12): WebSocket mínimo, escuta da rodada e a fonte dos robôs de venda."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import robo_fila as R  # noqa: E402
import toque_fila as T  # noqa: E402


def _leitor(b):
    buf = bytearray(b)

    def ler(n):
        assert len(buf) >= n
        out = bytes(buf[:n])
        del buf[:n]
        return out
    return ler


def test_quadro_mascarado_volta_igual_para_os_tres_tamanhos():
    for n in (5, 300, 70000):
        txt = "x" * n
        op, dados = T.ler_quadro(_leitor(T.quadro(txt)))
        assert op == 1 and dados.decode() == txt


def test_quadro_do_servidor_sem_mascara_e_ping():
    assert T.ler_quadro(_leitor(bytes([0x81, 3]) + b"abc")) == (1, b"abc")
    assert T.ler_quadro(_leitor(bytes([0x89, 0]))) == (9, b"")


def test_so_o_broadcast_do_pedido_conta():
    ok = json.dumps({"topic": "realtime:robo-fila", "event": "broadcast", "payload": {"event": "pedido", "payload": {}}})
    assert T.mensagem_de_pedido(ok, "pedido")
    assert not T.mensagem_de_pedido(json.dumps({"event": "phx_reply", "payload": {"status": "ok"}}), "pedido")
    assert not T.mensagem_de_pedido(json.dumps({"event": "broadcast", "payload": {"event": "outro"}}), "pedido")
    assert not T.mensagem_de_pedido("lixo{", "pedido")


def test_toque_so_https():
    try:
        T.Toque("http://x.supabase.co", "a")
    except ValueError:
        return
    raise AssertionError("aceitou http")


class ToqueFalso:
    def __init__(self, avisos):
        self.avisos, self.parado = list(avisos), False

    def esperar(self, s):
        return self.avisos.pop(0) if self.avisos else False

    def parar(self):
        self.parado = True


def test_escutar_atende_a_cada_toque_ate_o_limite_e_para():
    t = [0.0]

    def relogio():
        t[0] += 5
        return t[0]
    chamadas = []
    tq = ToqueFalso([False, True, False, True])
    n = R.escutar(tq, 0.0, atender=lambda: chamadas.append(1), relogio=relogio, ate_s=50)
    assert n == 2 and len(chamadas) == 2 and tq.parado


def test_escutar_sem_toque_nao_faz_nada():
    assert R.escutar(None, 0.0, atender=lambda: 1 / 0) == 0


def test_sem_toque_com_o_arquivo(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "SEM_TOQUE", tmp_path / "SEM_TOQUE.txt")
    (tmp_path / "SEM_TOQUE.txt").write_text("", encoding="utf-8")
    assert R.abrir_toque() is None


def test_filhos_da_fila_usam_a_chave_venda(tmp_path, monkeypatch):
    cfg = tmp_path / "robos-portal.json"
    venda = "bfdc5ab532d3833983fc0130cffb8bac"
    cfg.write_text(json.dumps({"fonte_banco": {"fila": ["408c5ab532d38184b2d8df1a799923bd"], "venda": [venda]}}), encoding="utf-8")
    monkeypatch.setattr(R, "CONFIG", cfg)
    tok = tmp_path / "t.txt"
    tok.write_text("tok", encoding="utf-8")
    e = R.Fila({"nome": "producao", "db_fila": "f" * 32, "notion_token_arquivo": str(tok)}).env()
    assert e["ROBOS_FONTE"] == "banco" and e["ROBOS_BANCO_BASES"] == venda
    cfg.write_text(json.dumps({"fonte_banco": {"fila": ["408c5ab532d38184b2d8df1a799923bd"]}}), encoding="utf-8")
    e = R.Fila({"nome": "producao", "db_fila": "f" * 32, "notion_token_arquivo": str(tok)}).env()
    assert e["ROBOS_BANCO_BASES"] == ",".join(R.VENDA_PADRAO + [R.BASE_DISTRATOS, R.BASE_CORRETORES]), \
        "fila no banco sem a chave venda = as duas bases de venda, o arquivo dos distratos e o cadastro de corretores"
    cfg.write_text(json.dumps({"fonte_banco": {"fila": ["408c5ab532d38184b2d8df1a799923bd"], "venda": []}}), encoding="utf-8")
    e = R.Fila({"nome": "producao", "db_fila": "f" * 32, "notion_token_arquivo": str(tok)}).env()
    assert "ROBOS_FONTE" not in e, "venda: [] desliga"
    cfg.write_text(json.dumps({"fonte_banco": {}}), encoding="utf-8")
    e = R.Fila({"nome": "producao", "db_fila": "f" * 32, "notion_token_arquivo": str(tok)}).env()
    assert "ROBOS_FONTE" not in e, "fila no Notion = venda no Notion"
