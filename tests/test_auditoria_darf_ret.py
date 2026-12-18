# -*- coding: utf-8 -*-
"""Auditoria Financeira — DARF RET fora do centro de custo de obra (revisão D1, 18/12/2026).

Dados inventados: nenhum fornecedor, pessoa, CPF/CNPJ ou endereço real."""
import pytest

from auditoria_regras import Motor

CC_OBRA = "QD 99 LT 01 - RUA FICTICIA"


@pytest.mark.parametrize("cc", ["EMPRESA", "ESCRITÓRIO - MORAIS ENGENHARIA",
                                "CONTROLE DE APORTES E DISTRIBUIÇÕES"])
def test_darf_ret_fora_de_obra_aponta_cc(cc):
    st, _, _, motivo, _, _ = Motor().classificar("DARF RET - CASA 12", "", "DARF RET (Incorporação)",
                                                 "Impostos Corporativos", cc)
    assert st == "CC"
    assert "DARF RET" in motivo


def test_darf_ret_pela_descricao_mesmo_com_outra_categoria():
    m = Motor()
    st, _, _, motivo, *_ = m.classificar("PAGAMENTO DARF RET REF 11/2026", "", "Outras Despesas",
                                         "Impostos Corporativos", "EMPRESA")
    assert st in ("CC", "GENERICA", "DIVERGENTE")
    # o aviso do CC sempre aparece, mesmo quando a categoria também está errada
    st2, *_ = m.classificar("PAGAMENTO DARF RET REF 11/2026", "", "DARF RET (Incorporação)",
                            "Impostos Corporativos", "EMPRESA")
    assert st2 == "CC"


def test_darf_ret_na_obra_nao_aponta_cc():
    st, *_ = Motor().classificar("DARF RET - CASA 12", "", "DARF RET (Incorporação)",
                                 "Impostos Corporativos", CC_OBRA)
    assert st != "CC"


def test_palavra_parecida_nao_dispara():
    _, _, _, motivo, *_ = Motor().classificar("DARF IRRF REF RETENCAO 11/2026", "", "IRRF s/ Serviços Tomados",
                                              "Impostos Corporativos", "EMPRESA")
    assert "DARF RET" not in motivo
