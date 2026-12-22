"""22/12/2026: a auditoria lê as casas da VENDAS pelo portal (ROBOS_FONTE=banco), sem NOTION_TOKEN."""
import pathlib
import sys

import pytest

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
pd = pytest.importorskip("pandas")
import fetch_vendas as fv            # noqa: E402
import robo_auditoria_fin as aud     # noqa: E402

PAGINA = {"id": "a" * 32, "properties": {
    "ENDEREÇO": {"type": "title", "title": [{"plain_text": "TB 21 QD 50 LT 32"}]},
    "CASA": {"type": "number", "number": 1},
    "DATA DA ENTREGA": {"type": "date", "date": {"start": "2026-01-10"}}}}


@pytest.fixture(autouse=True)
def limpo(monkeypatch):
    monkeypatch.delenv("NOTION_TOKEN", raising=False)
    monkeypatch.delenv("ROBOS_FONTE", raising=False)
    monkeypatch.setattr(aud, "ARQUIVO_LOCAL", "")
    monkeypatch.setattr(aud, "VENDAS_LIDAS", [])


def pagamentos():
    return pd.DataFrame([{"cc": "TB 21 QD 50 LT 32", "c": "x", "d": "", "dp": None, "dc": None}])


def test_le_pelo_banco_sem_notion_token(monkeypatch):
    monkeypatch.setenv("ROBOS_FONTE", "banco")
    monkeypatch.setattr(fv, "ler_banco", lambda *a: [PAGINA])
    assert aud.cruzar_notion(pagamentos()) == ([], "ok")
    v, = aud.VENDAS_LIDAS
    assert (v["endereco"], v["casa"], v["data_entrega"]) == ("TB 21 QD 50 LT 32", 1, "2026-01-10")


def test_base_vazia_nao_conta_como_lida(monkeypatch):
    monkeypatch.setenv("ROBOS_FONTE", "banco")
    monkeypatch.setattr(fv, "ler_banco", lambda *a: [])
    aud.cruzar_notion(pagamentos())
    assert aud.VENDAS_LIDAS == []


def test_sem_fonte_nenhuma_fica_de_fora():
    assert aud.cruzar_notion(pagamentos()) == ([], "sem NOTION_TOKEN")
