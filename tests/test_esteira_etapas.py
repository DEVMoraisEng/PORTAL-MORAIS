"""Esteira da venda (15/12/2026): em que coluna do kanban cada venda cai e o que aparece como pendente."""
import json
import subprocess
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent


def etapa(valores, cliente=True, processo=None, gerado=False):
    js = ("const E=require(%s);console.log(JSON.stringify(E.etapaDe(%s)))"
          % (json.dumps(str(RAIZ / "venda/esteira.js")),
             json.dumps({"valores": valores, "cliente": cliente, "processo": processo, "geradoPorFora": gerado})))
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)


ARM = {"ARMAZENOU CONTRATO COMPRA E VENDA?": "SIM"}
ABERTO = {"situacao": "ABERTO", "faltas": [{"quem": "HUDSON", "texto": "Sinal: valor"}]}
FIM = {"situacao": "FINALIZADO"}


def test_casa_sem_venda_fica_fora():
    assert etapa({}, cliente=False) is None


def test_do_formulario_ate_a_assinatura():
    e = etapa({}, cliente=False, processo=ABERTO)
    assert e == {"etapa": "formulario", "pendencias": ["Hudson: Sinal: valor"]}
    assert etapa({}, processo=dict(ABERTO, faltas=[]))["pendencias"] == ["Hudson: conferir e finalizar"]
    assert etapa({}, processo=FIM)["etapa"] == "contrato"
    assert etapa({}, processo=dict(FIM, contratoEm="2026-12-16"))["etapa"] == "assinatura"
    assert etapa({}, gerado=True)["etapa"] == "assinatura"          # venda que já existia
    assert etapa({}, processo=dict(FIM, contratoEm="2026-12-16", assinadoEm="2026-12-17"))["etapa"] == "conformidade"


def test_depois_do_contrato_segue_as_colunas_da_planilha():
    v = dict(ARM, **{"EMITIU RCPM?": "SIM", "MANDOU P/ CONFORMIDADE?": "NÃO", "PROCESSO CONFORME?": "NÃO"})
    assert etapa(v) == {"etapa": "conformidade", "pendencias": ["Mandar para conformidade", "Processo conforme"]}
    v["PROCESSO CONFORME?"] = "SIM"
    assert etapa(v)["etapa"] == "banco"
    v["ASSINOU E ARMAZENOU CONTRATO DO BANCO?"] = "SIM"
    assert etapa(dict(v, **{"ITBI GERADO": "NÃO"})) == {"etapa": "registro", "pendencias": ["Gerar o ITBI"]}
    v["FICOU PRONTO O REGISTRO?"] = "SIM"
    e = etapa(dict(v, **{"RECEBEU TAXA VISTORIA?": "NÃO", "RECEBEU?": "NÃO"}))
    assert e == {"etapa": "entrega", "pendencias": ["Receber do banco"]}      # RECEBEU? não é a taxa de vistoria
    v["ENTREGOU A CASA E PEGOU TERMO DE ENTREGA?"] = "SIM"
    assert etapa(v) is None


def test_abas_e_travas_ligadas_na_tela():
    html = (RAIZ / "vendas.html").read_text(encoding="utf-8")
    assert '"Secretaria de Vendas":  ["atividades","esteira"' in html and '"Gestor de Vendas":      ["vendidas","esteira"' in html
    assert "daEsteira(c.nome,pageId)" in html and "Esteira.distrato(pageId, motivo)" in html


def test_pagina_do_corretor_nao_traz_dado_nem_campo_do_hudson():
    html = (RAIZ / "venda-corretor.html").read_text(encoding="utf-8")
    assert "interno:false" in html and "morais_sessao" not in html and 'name="robots" content="noindex' in html
