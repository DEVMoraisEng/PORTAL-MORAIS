"""08/12/2026 (Gustavo): estatística do Gestor de Vendas só conta venda realizada
= contrato feito ou sinal recebido. O mapa de vendas não muda (test_mapa_casa_de_rua.py)."""
import fetch_vendas as F


def test_sem_contrato_e_sem_sinal_fica_fora():
    assert F.venda_realizada("NÃO", None, "") is False
    assert F.venda_realizada("NÃO", {"start": None}, None) is False
    assert F.venda_realizada(None, "", None) is False


def test_sinal_recebido_conta():
    assert F.venda_realizada("NÃO", "2026-11-25", "") is True
    assert F.venda_realizada("NÃO", {"start": "2026-11-25"}, "") is True


def test_contrato_feito_conta():
    assert F.venda_realizada("SIM", None, "") is True
    assert F.venda_realizada("ÁGIO", None, "") is True
    assert F.venda_realizada("NÃO", None, "ASSINADO") is True


def test_envelope_so_enviado_nao_e_contrato_feito():
    assert F.venda_realizada("NÃO", None, "ENVIADO") is False


def test_armazenou_vazio_em_lista_ou_dict_nao_conta():
    assert F.venda_realizada([], None, "") is False
    assert F.venda_realizada({}, None, "") is False
