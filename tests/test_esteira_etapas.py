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
    assert e == {"etapa": "formulario", "pendencias": ["Gestor de Vendas: Sinal: valor"]}
    assert etapa({}, processo=dict(ABERTO, faltas=[]))["pendencias"] == ["Gestor de Vendas: conferir e finalizar"]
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


def tempo(passagens, etapa_, agora="2026-12-18T15:00:00Z", proc=None):
    js = ("const E=require(%s),a=%s;console.log(JSON.stringify([E.naEtapa(a[0],a[1],a[2],Date.parse(a[3])),E.passou(a[0],'formulario',Date.parse(a[3]))]))"
          % (json.dumps(str(RAIZ / "venda/esteira.js")), json.dumps([passagens, etapa_, proc, agora])))
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)


def test_dia_que_entrou_e_tempo_na_etapa():
    """Pedido do Morais (15/12/2026): o card mostra o dia em que a casa entrou na etapa e há quanto tempo está nela."""
    f = ["formulario", "2026-12-15T13:00:00Z", True, "2026-12-15T13:02:00Z", "2026-12-16T14:00:00Z"]
    c = ["contrato", "2026-12-16T14:00:00Z", True, "2026-12-16T14:02:00Z", None]
    na, antes = tempo([f, c], "contrato")
    assert (na["data"], na["tempo"]) == ("em 16/12", "há 2 dias") and antes == "15/12 a 16/12, 1 dia"
    assert tempo([c], "contrato", "2026-12-16T19:30:00Z")[0]["tempo"] == "há 5 h"
    # venda anterior ao registro: aproximada, ou só se sabe que já estava lá
    assert tempo([["conformidade", "2026-12-11T15:00:00Z", False, "2026-12-15T23:00:00Z", None]], "conformidade")[0]["data"] == "em 11/12 (aprox.)"
    na = tempo([["banco", None, False, "2026-12-15T23:00:00Z", None]], "banco")[0]
    assert (na["data"], na["tempo"]) == ("antes de 15/12", "há mais de 3 dias")
    # mudou agora e o servidor ainda não registrou; virada do dia em Brasília; outro ano
    assert tempo([c], "assinatura")[0]["tempo"] == "há menos de 1 h"
    assert tempo([["banco", "2026-12-16T01:00:00Z", True, "", None]], "banco")[0]["data"] == "em 15/12"
    assert tempo([["banco", "2026-12-16T01:00:00Z", True, "", None]], "banco", "2027-01-02T15:00:00Z")[0]["data"] == "em 15/12/2026"


def test_abas_e_travas_ligadas_na_tela():
    html = (RAIZ / "vendas.html").read_text(encoding="utf-8")
    assert '"Secretaria de Vendas":  ["atividades","esteira"' in html and '"Gestor de Vendas":      ["vendidas","esteira"' in html
    assert "daEsteira(c.nome,pageId)" in html and "Esteira.distrato(pageId, motivo)" in html


def test_pagina_do_corretor_nao_traz_dado_nem_campo_do_hudson():
    html = (RAIZ / "venda-corretor.html").read_text(encoding="utf-8")
    assert "interno:false" in html and "morais_sessao" not in html and 'name="robots" content="noindex' in html


def test_sirene_na_entrada_so_para_o_hudson():
    """Pedido do Morais (15/12/2026): o alerta aparece quando o Hudson entra no portal, não só na aba dele."""
    js = ("const A=require(%s);console.log(JSON.stringify([%s.map(A.ehResponsavel),A.faixa(5,['RR 17 <b>','TB 12'],'x')]))"
          % (json.dumps(str(RAIZ / "venda/esteira-alerta.js")),
             json.dumps([{"usuario": "Hudson.morais"}, {"usuario": "x1", "nome": "Hudson Ferreira"}, {"usuario": "Juliana", "nome": "Juliana"}, {"usuario": "ana.hudson"}, None])))
    quem, faixa = json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)
    assert quem == [True, True, False, False, False]
    assert "5 processos" in faixa and "e mais 3" in faixa and "<b>" not in faixa
    for tela in ("index.html", "vendas.html"):
        html = (RAIZ / tela).read_text(encoding="utf-8")
        assert 'id="es-entrada"' in html and "venda/esteira-alerta.js" in html and "venda/esteira.css" in html


def test_atividades_da_esteira_16_12():
    """16/12/2026: gerar o contrato aparece na Secretaria e fecha sozinha; na página Atividades o clique abre a venda."""
    from pathlib import Path
    raiz = Path(__file__).resolve().parent.parent
    v, a, e = ((raiz / n).read_text(encoding="utf-8") for n in ("vendas.html", "atividades.html", "venda/esteira.js"))
    assert "Esteira.atividades(nome)" in v and "if(a.esteira){" in v
    assert "i.direto" in a
    assert "if (p) id = p.pageId" in e            # o link da atividade vem sem hífens
