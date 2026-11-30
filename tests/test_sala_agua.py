# -*- coding: utf-8 -*-
"""Sala da água e energia (04/11/2026): lê o resumo da rodada do outro robô. Texto inventado, sem dado real."""
import datetime as dt
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))

import sala_agua as A  # noqa: E402

RODADA = """=== RODADA 04/11/2026 07:30 (mês 2026-11) ===
python: C:\\Python\\python.exe

[0/4] Base mestre direto do Notion:
  lidas 10 linhas do Notion em 07:30:04
    problema na base: XX 01 QD 01 LT 01 CS 1 (EQUATORIAL): sem UC/matrícula
    problema na base: XX 01 QD 01 LT 02 CS 1 (EQUATORIAL): sem UC/matrícula
    problema na base: XX 01 QD 01 LT 02 CS 1 (EQUATORIAL): sem UC/matrícula
  planilha: base.xlsx regravada (10 linhas)

[1/4] Filas do mês (base mestre):
  EQUATORIAL: 3 na fila -> estado.json
  UC 000 repetida em mais de uma casa: não lança

[2/4] Equatorial:
  [07:31:23] rodada encerrada: 0 emissões; restam 3 UCs a tentar; parou por BOTAO_NAO_LIBERADO

[3/5] Sanesc:
  [07:47:23] rodada sanesc encerrada; restam 0 instalações a tentar

[4/6] Lançar no Mais Controle (Equatorial + Sanesc):
  Nada a lançar.

[5/6] Ligações novas: atrasados + 12 recorrências (criar_contas.py):
  [X] Não capturei a autenticação. A tela de Pagamentos carregou?
  ERRO (criar_contas.py, código 1):

[5b/6] Recorrências acabando: renovar 12 (renovar_recorrencias.py):
  ERRO (renovar_recorrencias.py, código 1): ar\\Lib\\x.py", line 1, in f
playwright._impl._errors.TimeoutError: Page.goto: Timeout 30000ms exceeded.

[6/6] Lembretes: DUVIDA em criar_contas = obra não resolvida.

duração: 0:41:45

ALERTA:
  - passo(s) com erro: criar_contas, renovar_recorrencias
  - Equatorial: 4 dias úteis sem emitir, 3 UC(s) pendente(s)
resumo salvo em C:\\x\\rodada.txt
e-mail NÃO enviado: SSLEOFError
"""

SAUDE = {"quando": "2026-11-04T08:12:08", "passos": {"notion_base": 0, "gerar_fila": 0, "coletar": 0, "coletar_sanesc": 0,
                                                     "lancar_mc": 0, "criar_contas": 1, "renovar_recorrencias": 1},
         "alertas": [], "codigo_saida": 1}


def test_le_os_passos_os_erros_e_as_repetidas():
    r = A.ler_rodada(RODADA, "rodada_2026-11-04_0730.txt")
    assert r["inicio"] == "2026-11-04T07:30:00" and r["mes"] == "2026-11" and r["duracao"] == "0:41:45"
    assert set(r["passos"]) == {"notion", "filas", "equatorial", "sanesc", "lancar", "contas", "recorrencias"}
    assert r["passos"]["lancar"]["linhas"] == ["Nada a lançar."]           # não confunde com "Equatorial + Sanesc"
    assert r["passos"]["contas"]["erro"].startswith("criar_contas.py, código 1 — [X] Não capturei")
    assert r["passos"]["recorrencias"]["erro"].endswith("TimeoutError: Page.goto: Timeout 30000ms exceeded.")
    assert len(r["alertas"]) == 2 and r["email"].startswith("e-mail NÃO enviado") and not r["ok"]
    assert [p["casa"] for p in r["problemas"]] == ["XX 01 QD 01 LT 01 CS 1", "XX 01 QD 01 LT 02 CS 1"]
    dup = [d["motivo"] for d in r["duplicados"]]
    assert dup[0].startswith("aparece 2 vezes na base do Notion") and any("repetida em mais de uma casa" in d for d in dup)


def _pasta(tmp_path, saude=SAUDE):
    rel = tmp_path / "relatorios"
    (rel / "rodadas" / "2026-11").mkdir(parents=True)
    (rel / "rodadas" / "2026-11" / "rodada_2026-11-04_0730.txt").write_text(RODADA, encoding="utf-8")
    (rel / "rodadas" / "2026-11" / "rodada_2026-11-04_0730.pdf").write_bytes(b"%PDF-1.4")
    (rel / "rodadas" / "2026-11" / "rodada_2026-11-03_0730.txt").write_text(
        RODADA.replace("04/11/2026", "03/11/2026").split("ALERTA:")[0].replace("ERRO (", "ok ("), encoding="utf-8")
    (rel / "rodadas" / "2026-09").mkdir()
    (rel / "rodadas" / "2026-09" / "rodada_2026-09-01_0730.txt").write_text(RODADA, encoding="utf-8")   # velha demais
    (rel / "ULTIMA_SAUDE.json").write_text(json.dumps(saude), encoding="utf-8")
    (rel / "ALERTA.txt").write_text("passo(s) com erro: criar_contas\n", encoding="utf-8")
    return tmp_path


def test_monta_a_sala_com_estado_de_cada_passo(tmp_path):
    sala = A.montar_sala(_pasta(tmp_path), hoje=dt.date(2026, 11, 4))
    assert [r["arquivo"] for r in sala["rodadas"]] == ["rodada_2026-11-04_0730.txt", "rodada_2026-11-03_0730.txt"]
    e = sala["rodadas"][0]["estados"]
    assert e["contas"]["st"] == "erro" and e["recorrencias"]["st"] == "erro" and e["equatorial"]["st"] == "erro"
    assert e["sanesc"] == {"st": "ok", "texto": "[07:47:23] rodada sanesc encerrada; restam 0 instalações a tentar"}
    assert e["lancar"]["st"] == "ok" and sala["alerta"] == ["passo(s) com erro: criar_contas"]
    ontem = sala["rodadas"][1]
    assert ontem["ok"] and ontem["estados"]["contas"]["st"] == "ok"      # a saúde de hoje não vale para ontem
    assert "texto" in sala["rodadas"][0]
    json.dumps(sala)


def test_pdf_sobe_com_o_nome_que_o_apps_script_aceita(tmp_path):
    import re
    sala = A.montar_sala(_pasta(tmp_path), hoje=dt.date(2026, 11, 4))
    r = sala["rodadas"][0]
    cam = A.caminho_do_pdf(r)
    assert cam == "robos/pdf/2026-11/2026-11-04_0730_agua_FALHOU.pdf"
    assert re.match(r"^robos/pdf/\d{4}-\d\d/\d{4}-\d\d-\d\d_\d{4}_[0-9a-z-]{1,40}_(ok|FALHOU)\.pdf$", cam)
    assert A.arquivo_local_do_pdf(r, tmp_path).exists()
    assert A.caminho_do_pdf(sala["rodadas"][1]) is None                   # sem PDF ao lado


def test_sem_a_pasta_do_robo_nao_tem_sala(tmp_path):
    assert A.montar_sala(tmp_path / "nao-existe") is None


def test_concessionarias_do_resumo():
    t = ("    por concessionária: {'EQUATORIAL': 3, 'SANEAGO': 2, 'SANESC': 4}\n"
         "  EQUATORIAL: 1 na fila -> x.json\n  SANESC: 2 na fila -> y.json\n")
    assert A.concessionarias(t) == {"base": {"EQUATORIAL": 3, "SANEAGO": 2, "SANESC": 4},
                                    "fila": {"EQUATORIAL": 1, "SANESC": 2}}


EMAIL_FALSO = '''
SO_AVISO = ("cliente",)
def resumir(texto):
    return {"problemas": [{"obra": "XX 01 QD 01 LT 01 CS 1", "motivo": "sem matrícula válida"}], "falhas": [{"passo": "Ligações novas", "texto": "Não capturei a autenticação"}],
            "baixadas": [], "lancamentos": [], "ja_lancadas": 0, "recorrencias": 0, "renovadas": 0, "avista": 0, "sem_fatura": 1}
def agrupar(r):
    return [{"chave": "taxa", "titulo": "Taxa", "quem": "Financeiro", "fazer": "pedir boleto", "itens": ["XX 01 QD 01 LT 02 CS 1 — taxa R$ 1,00"]},
            {"chave": "sem_uc", "titulo": "Sem UC", "quem": "Cadastro", "fazer": "preencher", "itens": ["XX 01 QD 01 LT 01 CS 1"]}]
def pendencias(g):
    return 2
def explicar_falha(t):
    return ("o Chrome não entrou", "ver o login")
'''
PDF_FALSO = '''
URL_PARCELA = "https://mc/#/payable-installments/{}"
L = [{"obra": "XX 01 QD 01 LT 02 CS 1", "conc": "EQUATORIAL", "url": "https://notion/e2", "chave": "111"},
     {"obra": "XX 01 QD 01 LT 02 CS 1", "conc": "SANESC", "url": "https://notion/s2", "chave": "222"},
     {"obra": "XX 01 QD 01 LT 01 CS 1", "conc": "SANESC", "url": "https://notion/s1", "chave": ""},
     {"obra": "XX 01 QD 01 LT 01 CS 1", "conc": "SANESC", "url": "https://notion/s1b", "chave": ""}]
def _norm(t):
    return t.upper()
def indice_notion(raiz):
    po, pc = {}, {}
    for l in L:
        po.setdefault(l["obra"], []).append(l)
        if l["chave"]:
            pc.setdefault(l["chave"], []).append(l)
    return po, pc
def carregar_parcelas(raiz):
    return {"111": {"id": "uu-e"}, "222": {"id": "uu-s"}}
def _casa(t, idx):
    obra = t.split(" — ")[0]
    return obra, t[len(obra):].strip(" —"), idx[0].get(obra, [])
'''


def test_pendencias_casa_a_casa_pelas_regras_do_robo(tmp_path):
    pasta = _pasta(tmp_path)
    (pasta / "coletor").mkdir()
    (pasta / "coletor" / "email_rodada.py").write_text(EMAIL_FALSO, encoding="utf-8")
    (pasta / "coletor" / "relatorio_pdf.py").write_text(PDF_FALSO, encoding="utf-8")
    sala = A.montar_sala(pasta, hoje=dt.date(2026, 11, 4))
    assert sala["avisos"] == []
    p = sala["rodadas"][0]["pend"]
    taxa = p["grupos"][0]["itens"][0]
    assert taxa["conc"] == "SANESC" and [l["url"] for l in taxa["notion"]] == ["https://notion/s2"]
    assert taxa["mc"] == ["https://mc/#/payable-installments/uu-s"]            # só a parcela da água
    sem_uc = p["grupos"][1]["itens"][0]
    assert sem_uc["conc"] == "SANESC" and sem_uc["mc"] == []
    assert p["falhas"][0]["causa"] == "o Chrome não entrou"
    d = sala["duplicadas"]
    assert len(d) == 1 and d[0]["tipo"] == "casa" and d[0]["obra"] == "XX 01 QD 01 LT 01 CS 1" and len(d[0]["notion"]) == 2
    assert sala["rodadas"][0]["conc"] == {} or isinstance(sala["rodadas"][0]["conc"], dict)


def test_email_reenviado_conta_como_enviado(tmp_path):
    pasta = _pasta(tmp_path)
    (pasta / "relatorios" / "emails_enviados.txt").write_text("rodada_2026-11-04_0730.txt\n", encoding="utf-8")
    sala = A.montar_sala(pasta, hoje=dt.date(2026, 11, 4))
    assert sala["rodadas"][0]["email_enviado"] is True and sala["rodadas"][1]["email_enviado"] is False


def test_problemas_publicos_sem_valor_nem_cpf():
    sala = {"rodadas": [{"arquivo": "rodada_2026-11-04_0730.txt", "inicio": "2026-11-04T07:30:00", "pend": {"grupos": [
        {"chave": "duvida", "titulo": "Lançamento em dúvida", "quem": "Financeiro", "fazer": "conferir", "so_aviso": False,
         "itens": [{"obra": "XX 01 QD 01 LT 01 CS 1", "conc": "SANESC", "detalhe": "R$ 123,45 — CPF 123.456.789-00 sem obra",
                    "mc": ["https://mc/#/payable-installments/uu"],
                    "notion": [{"url": "https://www.notion.so/Casa-0123456789abcdef0123456789abcdef", "uc": "777"}]}]},
        {"chave": "cliente", "titulo": "Casa do cliente", "so_aviso": True, "itens": [{"obra": "Y"}]}]}}],
        "duplicadas": [{"tipo": "casa", "obra": "XX", "conc": "EQUATORIAL", "uc": "sem UC",
                        "notion": [{"url": "https://www.notion.so/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}]}]}
    d = A.problemas_publicos(sala)
    it = d["itens"][0]
    assert d["ok"] and len(d["itens"]) == 1 and it["grupo"] == "duvida"
    assert "123,45" not in it["motivo"] and "456.789" not in it["motivo"] and "sem obra" in it["motivo"]
    assert it["notion"] == ["0123456789abcdef0123456789abcdef"] and it["uc"] == "777" and it["mc"]
    assert d["duplicadas"][0]["notion"] == ["a" * 32]
    assert A.problemas_publicos(None)["ok"] is False


# ---------- 09/11/2026: STATUS e OBSERVAÇÕES do robô na aba CONTROLE DE CONTAS VENCIDAS ----------
CAB_L = "quando;concessionaria;obra;chave;ref;valor;vencimento;resultado;conferencia;detalhe\n"
CAB_C = "quando;concessionaria;obra;chave;acao;resultado;detalhe\n"


def _pasta_contas(tmp_path):
    d = tmp_path / "dados"
    d.mkdir()
    (d / "lancamentos_mc_equatorial_2026-11.csv").write_text(CAB_L + "".join([
        # 111: simulação não conta; lançada de verdade depois
        "2026-11-03 08:00:00;EQUATORIAL;XX 01 QD 01 LT 01 CS 1;0111;OUT 2026;58,45;2026-11-10;DRY_RUN;OK;alteraria\n",
        "2026-11-04 08:00:00;EQUATORIAL;XX 01 QD 01 LT 01 CS 1;0111;OUT 2026;58,45;2026-11-10;LANCADO;OK;tp=e851a221… anexos=1\n",
        "2026-11-05 08:00:00;EQUATORIAL;XX 01 QD 01 LT 01 CS 1;0111;OUT 2026;58,45;2026-11-10;JA_LANCADO;OK;fatura já está no ERP R$ 58.45\n",
        "2026-11-06 08:00:00;EQUATORIAL;XX 01 QD 01 LT 01 CS 1;0111;OUT 2026;58,45;2026-11-10;JA_LANCADO;OK;fatura já está no ERP R$ 58.45\n",
        # 222: dúvida repetida em dois dias = um registro só
        "2026-11-04 08:00:00;EQUATORIAL;XX 01 QD 01 LT 02 CS 1;222;OUT 2026;10,00;2026-11-10;DUVIDA;OK;conta de CPF 123.456.789-00 não parece da empresa R$ 10,00\n",
        "2026-11-05 08:00:00;EQUATORIAL;XX 01 QD 01 LT 02 CS 1;222;OUT 2026;10,00;2026-11-10;DUVIDA;OK;conta de CPF 123.456.789-00 não parece da empresa R$ 10,00\n",
        # 333: lançada, mas a referência é velha (ago) = aguardando a fatura do mês
        "2026-11-04 08:00:00;EQUATORIAL;XX 01 QD 01 LT 03 CS 1;333;AGO 2026;10,00;2026-09-10;JA_LANCADO;OK;já está\n",
    ]), encoding="utf-8-sig")
    (d / "criacoes_mc_2026-11.csv").write_text(CAB_C + "".join([
        # 444: sem parcela no mês → lançada à vista depois
        "2026-11-04 08:20:00;SANESC;XX 01 QD 01 LT 04 CS 1;444;atrasado;LANCADO;tp=32a5dd4a R$ 23.40 UC 444 REF OUT 2026 CASA 1 anexos=1\n",
        "2026-11-04 08:21:00;SANESC;XX 01 QD 01 LT 04 CS 1;444;recorrencia;CRIADA;recorrência criada\n",
        # 111: renovação em dúvida segura o alerta
        "2026-11-06 08:30:00;EQUATORIAL;XX 01 QD 01 LT 01 CS 1;0111;renovacao;DUVIDA;a recorrência atual é de outra obra\n",
        "2026-11-04 08:00:00;EQUATORIAL;Z;999;plano;DRY_RUN;simulação\n",
    ]), encoding="utf-8-sig")
    (d / "mc_parcelas.json").write_text(json.dumps({"111": {"id": "p-111", "data": "2026-11-10"}}), encoding="utf-8")
    r = tmp_path / "relatorios"
    r.mkdir()
    (r / "casas_do_cliente.csv").write_text(
        "data;concessionaria;obra;chave;ref;valor;decisao;motivo\n"
        "2026-11-05;EQUATORIAL;XX 01 QD 01 LT 05 CS 1;555;OUT 2026;46,37;CLIENTE;CASA DO CLIENTE: nome do comprador\n",
        encoding="utf-8-sig")
    return tmp_path


def test_contas_publicas_status_e_historico(tmp_path):
    d = A.contas_publicas(_pasta_contas(tmp_path), hoje=dt.date(2026, 11, 9))
    c = d["contas"]
    assert d["ok"] and set(c) == {"111", "222", "333", "444", "555"}
    # 111: lançada, depois "já estava" 2x (vira 1 registro) e renovação em dúvida → alerta, com o link do MC
    assert c["111"]["st"] == "alerta" and c["111"]["ref"] == "OUT 2026"
    assert [h["st"] for h in c["111"]["hist"]] == ["alerta", "ok", "ok"]          # o mais novo primeiro
    assert c["111"]["hist"][1]["t"].startswith("Já estava lançado")
    assert c["111"]["hist"][1]["mc"].endswith("/payable-installments/p-111")      # link só no mais novo
    assert c["111"]["hist"][2]["mc"] is None and c["111"]["mc"].endswith("p-111")
    assert c["111"]["hist"][2]["q"] == "2026-11-04 08:00"
    # 222: dúvida (sem CPF nem valor no texto), um registro só
    assert c["222"]["st"] == "alerta" and len(c["222"]["hist"]) == 1
    assert "456.789" not in c["222"]["hist"][0]["t"] and "10,00" not in c["222"]["hist"][0]["t"]
    assert c["222"]["hist"][0]["t"].startswith("Não lançado")
    # 333: referência velha → aguardando a fatura do mês
    assert c["333"]["st"] == "aguardando"
    # 444: lançada à vista + recorrência criada → em dia
    assert c["444"]["st"] == "ok" and c["444"]["ref"] == "OUT 2026" and len(c["444"]["hist"]) == 2
    # 555: conta do cliente → em dia, sem o motivo (pode ter nome de cliente)
    assert c["555"]["st"] == "ok" and "comprador" not in c["555"]["hist"][0]["t"]
    assert "999" not in c                                                        # simulação não entra


def test_contas_publicas_sem_pasta(tmp_path):
    assert A.contas_publicas(tmp_path / "nada")["ok"] is False


def test_duvida_de_recorrencia_so_sai_com_parcela_futura_na_obra_certa():
    # 13/11/2026 (dono): "como o robô vai saber se realmente foi resolvido?" — pelo retrato do Mais Controle
    hoje = dt.date(2026, 11, 13)
    obra = "CASSIMIRO J MARQUES DE ABREU QD 18 LT 08-11 B2 CS 2"
    def ret(parcelas):
        return {"chaves": {"449240901230": {"parcelas": parcelas}}}
    certa = {"a": {"data": "2026-12-20", "pago": False, "obra": "CASSIMIRO J MARQUES DE ABREU QD 18 LT 08-11 B2"}}
    outra = {"a": {"data": "2026-12-20", "pago": False, "obra": "CASSIMIRO J MARQUES DE ABREU QD 18 LT 08-11 B3"}}
    passada = {"a": {"data": "2026-11-01", "pago": False, "obra": "CASSIMIRO J MARQUES DE ABREU QD 18 LT 08-11 B2"}}
    assert A.recorrencia_resolvida("449240901230", obra, ret(certa), hoje) is True
    assert A.recorrencia_resolvida("449240901230", obra, ret(outra), hoje) is False      # ainda na B3
    assert A.recorrencia_resolvida("449240901230", obra, ret(passada), hoje) is False    # sem parcela futura
    assert A.recorrencia_resolvida("449240901230", obra, None, hoje) is False             # sem retrato
    sem_obra = {"a": {"data": "2026-12-20", "pago": False}}
    assert A.recorrencia_resolvida("449240901230", obra, ret(sem_obra), hoje) is False    # retrato antigo, sem obra


def test_casa_que_o_robo_largou_nao_segura_duvida_de_recorrencia(tmp_path):
    # 27/11/2026 (dono): Cassimiro B2 CS 2 foi entregue em 20/11, a renovação deixou de conferir a UC e o alerta de
    # recorrência ficou preso, com nada em aberto no Mais Controle
    pasta = _pasta_contas(tmp_path)
    ret = {"quando": "2026-11-08 09:00:00", "chaves": {"222": {"parcelas": {}}}}       # tirado depois da dúvida, sem a 111
    (pasta / "dados" / "parcelas_retrato.json").write_text(json.dumps(ret), encoding="utf-8")
    assert A.contas_publicas(pasta, hoje=dt.date(2026, 11, 9))["contas"]["111"]["st"] == "ok"
    ret["quando"] = "2026-11-05 09:00:00"                                                # retrato mais velho que a dúvida
    (pasta / "dados" / "parcelas_retrato.json").write_text(json.dumps(ret), encoding="utf-8")
    assert A.contas_publicas(pasta, hoje=dt.date(2026, 11, 9))["contas"]["111"]["st"] == "alerta"
    ret["quando"], ret["chaves"]["111"] = "2026-11-08 09:00:00", {"parcelas": {}}        # ainda no retrato, sem parcela certa
    (pasta / "dados" / "parcelas_retrato.json").write_text(json.dumps(ret), encoding="utf-8")
    assert A.contas_publicas(pasta, hoje=dt.date(2026, 11, 9))["contas"]["111"]["st"] == "alerta"
    assert A.robo_largou_a_uc("111", None, "2026-11-06 08:30") is False                 # sem retrato

# 30/11/2026 (dono): a Saneago entra no Escritório (passo próprio) e as pendências vêm no formato novo
SANEAGO = RODADA.replace("[4/6] Lançar no Mais Controle (Equatorial + Sanesc):", """[3b/5] Saneago (água, Goiânia — API com plano B por tela):
  fila: 48 matrículas de 6 titulares (modo auto)
  19 coletados, 12 sem débito, 1 problema(s)

[4/6] Lançar no Mais Controle (Equatorial + Sanesc + Saneago):""")


def test_passo_saneago_lido_do_resumo(tmp_path):
    r = A.ler_rodada(SANEAGO, "rodada_2026-11-04_0730.txt")
    assert r["passos"]["saneago"]["titulo"].startswith("Saneago")
    assert r["passos"]["lancar"]["titulo"].startswith("Lançar")
    pasta = _pasta(tmp_path, saude=dict(SAUDE, passos=dict(SAUDE["passos"], coletar_saneago=0)))
    (pasta / "relatorios" / "rodadas" / "2026-11" / "rodada_2026-11-04_0730.txt").write_text(SANEAGO, encoding="utf-8")
    e = A.montar_sala(pasta, hoje=dt.date(2026, 11, 4))["rodadas"][0]["estados"]["saneago"]
    assert e == {"st": "ok", "texto": "19 coletados, 12 sem débito, 1 problema(s)"}


PEND_FALSO = '''
def do_escritorio(texto, raiz):
    return {"itens": [{"id": "taxa|SANESC|1|2026-11", "quem": "fin", "conc": "SANESC", "casa": "XX", "escondida": False}],
            "avisos": [], "marcas_ok": True}
'''


def test_pendencias_no_formato_novo_quando_o_robo_tem_pendencias(tmp_path):
    pasta = _pasta(tmp_path)
    (pasta / "coletor").mkdir()
    (pasta / "coletor" / "email_rodada.py").write_text(EMAIL_FALSO, encoding="utf-8")
    (pasta / "coletor" / "relatorio_pdf.py").write_text(PDF_FALSO, encoding="utf-8")
    (pasta / "coletor" / "pendencias.py").write_text(PEND_FALSO, encoding="utf-8")
    sala = A.montar_sala(pasta, hoje=dt.date(2026, 11, 4))
    assert sala["avisos"] == []
    assert sala["rodadas"][0]["pend"]["novo"]["itens"][0]["id"] == "taxa|SANESC|1|2026-11"
    assert sala["rodadas"][0]["pend"]["grupos"]            # o formato velho continua (página antiga não quebra)
