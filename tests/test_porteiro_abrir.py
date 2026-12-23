"""23/12: abrir a tela do Mais Controle tenta 3 vezes (antes, um tempo esgotado derrubava o robô)."""
import pytest

from venda.mc import porteiro


class Pagina:
    def __init__(self, falhas):
        self.falhas, self.chamadas = falhas, 0

    def on(self, *_):
        pass

    def goto(self, url, wait_until=None, timeout=None):
        self.chamadas += 1
        if self.chamadas <= self.falhas:
            raise TimeoutError("Timeout 60000ms exceeded.")


@pytest.fixture(autouse=True)
def sem_espera(monkeypatch):
    monkeypatch.setattr(porteiro.time, "sleep", lambda s: None)


def test_abre_na_terceira():
    p = Pagina(2)
    porteiro.AbaPorteiro(p)._abrir_tela()
    assert p.chamadas == 3


def test_desiste_com_mensagem_clara():
    p = Pagina(3)
    with pytest.raises(porteiro.PorteiroErro, match="nada foi lido nem gravado"):
        porteiro.AbaPorteiro(p)._abrir_tela()
