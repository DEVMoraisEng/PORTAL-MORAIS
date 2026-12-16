# 13/12: fetch da aba do porteiro — erro do Playwright vira PorteiroErro com rota sem query e sem números longos.
import pytest

from venda.mc.porteiro import AbaPorteiro, PorteiroErro


class Pagina:
    def __init__(self, falhas):
        self.falhas, self.chamadas = falhas, 0

    def on(self, *a):
        pass

    def evaluate(self, js, args):
        self.chamadas += 1
        if self.chamadas <= self.falhas:
            raise RuntimeError("TypeError: Failed to fetch 12345678901\n  at https://x/y?z=1")
        return {"status": 200, "texto": "ok"}


def test_get_tenta_de_novo_uma_vez(monkeypatch):
    monkeypatch.setattr("venda.mc.porteiro.time.sleep", lambda s: None)
    p = Pagina(1)
    assert AbaPorteiro(p).fetch("get", "https://h/participants?keyword=12345678901", {}) == (200, "ok")
    assert p.chamadas == 2


def test_get_que_falha_duas_vezes_diz_a_rota_sem_cpf(monkeypatch):
    monkeypatch.setattr("venda.mc.porteiro.time.sleep", lambda s: None)
    with pytest.raises(PorteiroErro) as e:
        AbaPorteiro(Pagina(5)).fetch("GET", "https://h/participants?keyword=12345678901", {})
    m = str(e.value)
    assert "GET /participants" in m and "Failed to fetch" in m
    assert "12345678901" not in m and "keyword" not in m


def test_gravacao_nunca_repete():
    p = Pagina(5)
    with pytest.raises(PorteiroErro):
        AbaPorteiro(p).fetch("POST", "https://h/readjustment-sales", {}, {"a": 1})
    assert p.chamadas == 1


def test_get_tenta_tres_vezes_16_12(monkeypatch):
    """16/12: duas prévias seguidas caíram na 2ª tentativa do GET da lista de parcelas; agora são 3."""
    pausas = []
    monkeypatch.setattr("venda.mc.porteiro.time.sleep", pausas.append)
    p = Pagina(2)
    assert AbaPorteiro(p).fetch("GET", "https://h/receipt-installments?page=0", {}) == (200, "ok")
    assert p.chamadas == 3 and pausas == [2, 5]
    p = Pagina(3)
    with pytest.raises(PorteiroErro):
        AbaPorteiro(p).fetch("GET", "https://h/receipt-installments?page=0", {})
    assert p.chamadas == 3
