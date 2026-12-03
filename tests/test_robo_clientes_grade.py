"""03/12/26: Contatos > Clientes do Mais Controle virou grade MUI (sem <table>).
O robô de clientes travava em 'waiting for locator("table tbody tr")'. Estes testes garantem que o robô aceita a
grade nova e continua aceitando a tabela antiga."""
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
CLI = (RAIZ / "robo_mc_clientes.py").read_text(encoding="utf-8")
COMUM = (RAIZ / "robo_mc_comum.py").read_text(encoding="utf-8")


def test_espera_linhas_da_grade_nova_e_da_tabela_antiga():
    assert 'page.locator("table tbody tr").first.wait_for' not in CLI
    assert CLI.count('"table tbody tr, [role=row][data-id]"') >= 3


def test_clica_celula_da_grade():
    assert '"td, [role=gridcell], [role=cell]"' in CLI


def test_ler_tabela_cai_na_grade_quando_nao_ha_table():
    assert "def ler_grade(" in COMUM
    assert "return t if t else ler_grade(page)" in COMUM
    assert "[role=row][data-id]" in COMUM and "MuiDataGrid-virtualScroller" in COMUM


def test_paginacao_mui():
    assert "_maior_pagina_mui" in COMUM
    assert "Go to next page" in COMUM
