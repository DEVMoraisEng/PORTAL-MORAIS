# -*- coding: utf-8 -*-
"""Bases FICTÍCIAS no formato cru da API do Notion (nenhum dado real) para os testes de equivalência do
"portal lê do banco" (tests/test_portal_ler_banco_telas.py).

  python tests/fixtures/portal_banco/bases_ficticias.py   -> grava bases_notion.json (entrada do gerar_base.mjs)

Cada base: {id (sem hífen), titulo, schema (properties do GET /databases), paginas (resultados crus do query, em
ordem de criação; "archived": true = arquivada, o query do Notion não devolve)}. A base DOCUMENTOS é a do fixture
que já existia (documentos_notion.json).
"""
import json
import pathlib

AQUI = pathlib.Path(__file__).resolve().parent

VENDAS = "33cc5ab532d38047ae3aee8b87ac1f4d"     # ID_VENDAS_PADRAO (fetch_vendas.py)
DOCS = "32fc5ab532d380a0900dd7f4bfc619bd"       # ID_DOCUMENTOS_PADRAO
LIGACOES = "313c5ab532d3801e974ced0bb656c9d5"   # ID_LIGACOES_PADRAO
DOCS_ATV = "330c5ab532d38009b6c2d5d6b77b6926"   # ID_ATV_PADRAO (fetch_documentos.py)
POS = "3c9c5ab532d380a0b78bdb2f421bc9f5"        # ID_POS_OBRA_PADRAO (fetch_pos_obra.py)
POS_ATV = "3c9c5ab532d3800f8261fdab1e4ff621"    # ID_ATIVIDADES_PADRAO (fetch_pos_obra.py)
METAS = "358c5ab532d3804fbcbfebc3656b1220"     # ID_METAS_PADRAO (fetch_vendas.py)
TIPOS = "7f7f7f7f7f7f4f7f8f7f7f7f7f7f7f01"       # TIPOS DE CASA: o id real vem da busca pelo título
TIPOS_TITULO = "TIPOS DE CASA (MAPA DE VENDAS)"


def hif(s):
    s = s.replace("-", "")
    return f"{s[:8]}-{s[8:12]}-{s[12:16]}-{s[16:20]}-{s[20:]}"


def pid(prefixo, n):
    return hif(f"{prefixo}{n:0{32 - len(prefixo)}x}")


def txt(s):
    return [{"type": "text", "plain_text": s, "text": {"content": s}}] if s else []


def T(s):
    return {"type": "title", "title": txt(s)}


def R(s):
    return {"type": "rich_text", "rich_text": txt(s)}


def S(nome, tipo="select"):
    return {"type": tipo, tipo: ({"name": nome} if nome else None)}


def MS(*nomes):
    return {"type": "multi_select", "multi_select": [{"name": n} for n in nomes]}


def N(v):
    return {"type": "number", "number": v}


def D(start, end=None):
    return {"type": "date", "date": ({"start": start, "end": end, "time_zone": None} if start else None)}


def C(v):
    return {"type": "checkbox", "checkbox": v}


def U(v):
    return {"type": "url", "url": v}


def PH(v):
    return {"type": "phone_number", "phone_number": v}


def REL(*ids):
    return {"type": "relation", "relation": [{"id": x} for x in ids], "has_more": False}


def PEO(*pessoas):
    return {"type": "people", "people": [{"object": "user", "id": i, "name": n} for i, n in pessoas]}


def F(*nomes):
    return {"type": "files", "files": [{"name": n, "type": "external", "external": {"url": "https://ex.invalid/" + n}}
                                       for n in nomes]}


def FS(s):
    return {"type": "formula", "formula": {"type": "string", "string": s}}


def ROLLN(v):
    return {"type": "rollup", "rollup": {"type": "number", "number": v, "function": "sum"}}


def sch(tipo, *opcoes):
    if tipo in ("select", "status", "multi_select"):
        return {"type": tipo, tipo: {"options": [{"name": o} for o in opcoes]}}
    return {"type": tipo, tipo: {}}


def pagina(base, id_, n, props, arquivada=False):
    return {"object": "page", "id": id_, "created_time": f"2026-0{1 + n // 28}-{1 + n % 28:02d}T1{n % 10}:00:00.000Z",
            "last_edited_time": "2026-12-10T10:00:00.000Z", "archived": arquivada, "in_trash": False,
            "parent": {"type": "database_id", "database_id": hif(base)}, "properties": props}


def _docs():
    d = json.loads((AQUI / "documentos_notion.json").read_text(encoding="utf-8"))
    pags = []
    for p in d["paginas"]:
        p = dict(p)
        p.setdefault("parent", {"type": "database_id", "database_id": hif(DOCS)})
        pags.append(p)
    return {"id": DOCS, "titulo": "BASE DE DADOS DOCUMENTOS", "schema": d["schema"], "paginas": pags}


DOC_IDS = [p["id"] for p in json.loads((AQUI / "documentos_notion.json").read_text(encoding="utf-8"))["paginas"]]

# ---------------------------------------------------------------------------------------------------- VENDAS
V = [pid("be", i) for i in range(1, 5)]
VENDAS_SCHEMA = {
    "REF": sch("title"), "ENDEREÇO": sch("rich_text"), "CASA": sch("number"),
    "SETOR": sch("select", "RAVENA", "IPANEMA"), "TIPO": sch("select", "TIPO 1", "TIPO 2"),
    "MODELO?": sch("select", "SIM", "NÃO"), "RESERVADA": sch("select", "SIM", "NÃO"), "DATA DA RESERVA": sch("date"),
    "ARMAZENOU CONTRATO COMPRA E VENDA?": sch("select", "SIM", "NÃO", "ÁGIO"),
    "CLIENTES": sch("rich_text"), "CPF": sch("rich_text"), "ESTADO CIVIL": sch("select", "SOLTEIRO", "CASADO"),
    "CONTRATO": sch("files"), "OBRA-AUTO": sch("relation"), "AVALIAÇÃO": sch("number"), "VALOR NA MÃO": sch("number"),
    "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)": sch("number"), "FOTOS": sch("url"), "LAYOUT": sch("url"),
    "LOCALIZAÇÃO": sch("url"), "ENTEGOU A CASA E PEGOU TERMO DE ENTREGA?": sch("select", "SIM", "NÃO"),
    "CORRETOR": sch("people"), "TAGS": sch("multi_select", "A", "B"), "CONFERIDO": sch("checkbox"),
    "TELEFONE CORRETOR": sch("phone_number"), "DATA DA VENDA": sch("date"),
}


def _venda(ref, end, casa, setor, **x):
    p = {"REF": T(ref), "ENDEREÇO": R(end), "CASA": N(casa), "SETOR": S(setor), "TIPO": S(x.get("tipo")),
         "MODELO?": S(x.get("modelo")), "RESERVADA": S(x.get("reservada")), "DATA DA RESERVA": D(x.get("data_res")),
         "ARMAZENOU CONTRATO COMPRA E VENDA?": S(x.get("armazenou")), "CLIENTES": R(x.get("cliente")),
         "CPF": R(x.get("cpf")), "ESTADO CIVIL": S(x.get("civil")), "CONTRATO": F(*x.get("contrato", [])),
         "OBRA-AUTO": REL(*x.get("obra", [])), "AVALIAÇÃO": N(x.get("aval")), "VALOR NA MÃO": N(x.get("mao")),
         "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)": N(x.get("venda")), "FOTOS": U(x.get("fotos")),
         "LAYOUT": U(x.get("layout")), "LOCALIZAÇÃO": U(x.get("loc")),
         "ENTEGOU A CASA E PEGOU TERMO DE ENTREGA?": S(x.get("entregou")),
         "CORRETOR": PEO(*x.get("corretor", [])), "TAGS": MS(*x.get("tags", [])), "CONFERIDO": C(x.get("ok", False)),
         "TELEFONE CORRETOR": PH(x.get("tel_corretor")), "DATA DA VENDA": D(x.get("data_venda")),
         # fora do esquema (relation para base não compartilhada: o GET /databases não lista; as páginas trazem)
         "OBRA ANTIGA": REL(*x.get("antiga", []))}
    return p


VENDAS_PAGS = [
    pagina(VENDAS, V[0], 1, _venda("TB1", "TB 18 QD 49 LT 31", 1, "RAVENA", tipo="TIPO 1", modelo="SIM",
                                   armazenou="SIM", cliente="Fulano Fictício", cpf="000.000.000-00", civil="CASADO",
                                   contrato=["c.pdf", "d.pdf"], obra=[DOC_IDS[0]], aval=300000, mao=10000, venda=310000,
                                   fotos="https://ex.invalid/f", corretor=[("u1", "Corretor A")], tags=["A"], ok=True,
                                   tel_corretor="62 0000-0000", data_venda="2026-03-15")),
    pagina(VENDAS, V[1], 2, _venda("RR2", "RR 02 QD 01 LT 23", 2, None, tipo="TIPO 2", cliente="Beltrano Fictício",
                                   obra=[DOC_IDS[1], "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"], layout="https://ex.invalid/l",
                                   data_venda="2026-11-02", venda=287500.25)),
    pagina(VENDAS, V[2], 3, _venda("I3", "IP 03", 1, "IPANEMA", reservada="SIM", data_res="2026-12-09T15:00:00.000-03:00",
                                   armazenou="NÃO", loc="https://ex.invalid/m", entregou="NÃO")),
    pagina(VENDAS, V[3], 4, _venda("J4", "JB 04", 1, None, armazenou="ÁGIO", cliente="Ciclano", tags=["A", "B"],
                                   antiga=["cccccccc-0000-4000-8000-000000000001"], data_venda="2025-12-20")),
]

# ---------------------------------------------------------------------------------------------------- LIGAÇÕES
L = [pid("11", i) for i in range(1, 5)]
LIG_SCHEMA = {
    "NOME": sch("title"), "Vínculo Obra": sch("relation"), "UC": sch("rich_text"),
    "CONCESSIONÁRIA": sch("select", "EQUATORIAL", "SANEAGO"), "STATUS": sch("status", "PEDIDO", "LIGADO"),
    "CPF/CNPJ": sch("rich_text"), "NF MEDIDOR": sch("files"), "DATA LIGAÇÃO": sch("date"), "PRONTO": sch("checkbox"),
    "TELEFONE": sch("phone_number"),
}
LIG_PAGS = [
    pagina(LIGACOES, L[0], 1, {"NOME": T("TB 18 QD 49 LT 31 CS 1"), "Vínculo Obra": REL(DOC_IDS[0]), "UC": R("123"),
                               "CONCESSIONÁRIA": S("EQUATORIAL"), "STATUS": S("LIGADO", "status"), "CPF/CNPJ": R("1"),
                               "NF MEDIDOR": F("nf.pdf"), "DATA LIGAÇÃO": D("2026-11-01"), "PRONTO": C(True),
                               "TELEFONE": PH(None)}),
    pagina(LIGACOES, L[1], 2, {"NOME": T(""), "Vínculo Obra": REL(DOC_IDS[1]), "UC": R(""),
                               "CONCESSIONÁRIA": S("SANEAGO"), "STATUS": S(None, "status"), "CPF/CNPJ": R(""),
                               "NF MEDIDOR": F(), "DATA LIGAÇÃO": D(None), "PRONTO": C(False), "TELEFONE": PH("62 9")}),
    pagina(LIGACOES, L[2], 3, {"NOME": T(""), "Vínculo Obra": REL(), "UC": R("x"), "CONCESSIONÁRIA": S(None),
                               "STATUS": S(None, "status"), "CPF/CNPJ": R(""), "NF MEDIDOR": F(), "DATA LIGAÇÃO": D(None),
                               "PRONTO": C(False), "TELEFONE": PH(None)}),          # sem âncora: fica de fora
    pagina(LIGACOES, L[3], 4, {"NOME": T("Arquivada"), "Vínculo Obra": REL(), "UC": R(""), "CONCESSIONÁRIA": S(None),
                               "STATUS": S(None, "status"), "CPF/CNPJ": R(""), "NF MEDIDOR": F(), "DATA LIGAÇÃO": D(None),
                               "PRONTO": C(False), "TELEFONE": PH(None)}, arquivada=True),
]

# ---------------------------------------------------------------------------------------------------- ATIVIDADES DOCS
A = [pid("ad", i) for i in range(1, 7)]
ATV_SCHEMA = {
    "NOME": sch("title"), "TIPO": sch("select", "AGENDOU HABITE-SE", "APROVOU HABITE", "CERTIDAO DO LOTE", "ALVARA"),
    "OBRA": sch("relation"), "RESPONSÁVEL": sch("people"), "DATA INICIAL": sch("date"),
    "DATA FINAL PREVISTA": sch("date"), "VALIDAÇÃO": sch("formula"), "ATIVIDADE FINALIZADA": sch("select", "SIM", "NÃO"),
}


def _atv(nome, tipo, obra, **x):
    return {"NOME": T(nome), "TIPO": S(tipo), "OBRA": REL(*([obra] if obra else [])),
            "RESPONSÁVEL": PEO(*x.get("resp", [])), "DATA INICIAL": D(x.get("ini")),
            "DATA FINAL PREVISTA": D(x.get("fim")), "VALIDAÇÃO": FS(x.get("val", "")),
            "ATIVIDADE FINALIZADA": S(x.get("fin"))}


ATV_PAGS = [
    pagina(DOCS_ATV, A[0], 1, _atv("Agendar habite TB", "AGENDOU HABITE-SE", DOC_IDS[0], resp=[("u2", "Ana")],
                                   ini="2026-11-01", fim="2026-12-20", val="🔴 NÃO")),
    pagina(DOCS_ATV, A[1], 2, _atv("Habite aprovado TB", "APROVOU HABITE", DOC_IDS[0], fim="2026-12-01")),  # obra já SIM
    pagina(DOCS_ATV, A[2], 3, _atv("Certidão RR", "CERTIDAO DO LOTE", DOC_IDS[1], fim="2026-12-05")),
    pagina(DOCS_ATV, A[3], 4, _atv("Certidão RR (dup)", "CERTIDAO DO LOTE", DOC_IDS[1], fim="2026-12-03")),
    pagina(DOCS_ATV, A[4], 5, _atv("Alvará feito", "ALVARA", None, val="🟢 SIM")),
    pagina(DOCS_ATV, A[5], 6, _atv("Alvará solto", "ALVARA", None, fin="NÃO", resp=[("u3", "")])),
]

# ---------------------------------------------------------------------------------------------------- PÓS OBRA
P = [pid("50", i) for i in range(1, 5)]
POS_SCHEMA = {
    "ENDEREÇO": sch("title"), "CASA": sch("number"), "CLIENTES": sch("rich_text"), "TELEFONE": sch("phone_number"),
    "DATA DE ASSINATURA DO CONTRATO": sch("date"), "HORÁRIO FLEXÍVEL": sch("select", "SIM", "NÃO"),
    "ÁGIO": sch("select", "SIM", "NÃO"), "CIDADE": sch("formula"), "SETOR": sch("select", "RAVENA", "IPANEMA"),
    "FOTOS": sch("files"), "OBS": sch("rich_text"),
}
POS_PAGS = [
    pagina(POS, P[0], 1, {"ENDEREÇO": T("TB 18 QD 49 LT 31"), "CASA": N(2), "CLIENTES": R("Fulano"), "TELEFONE": PH("62 1"),
                          "DATA DE ASSINATURA DO CONTRATO": D("2026-05-01"), "HORÁRIO FLEXÍVEL": S("SIM"),
                          "ÁGIO": S(None), "CIDADE": FS("Goiânia "), "SETOR": S("RAVENA"), "FOTOS": F("a.jpg", "b.jpg"),
                          "OBS": R("obs")}),
    pagina(POS, P[1], 2, {"ENDEREÇO": T("RR 02 QD 01 LT 23"), "CASA": N(None), "CLIENTES": R("Beltrano"),
                          "TELEFONE": PH(None), "DATA DE ASSINATURA DO CONTRATO": D(None), "HORÁRIO FLEXÍVEL": S(None),
                          "ÁGIO": S("SIM"), "CIDADE": FS(""), "SETOR": S("IPANEMA"), "FOTOS": F(), "OBS": R("")}),
    pagina(POS, P[2], 3, {"ENDEREÇO": T("SEM CLIENTE"), "CASA": N(1), "CLIENTES": R(""), "TELEFONE": PH(None),
                          "DATA DE ASSINATURA DO CONTRATO": D(None), "HORÁRIO FLEXÍVEL": S(None), "ÁGIO": S(None),
                          "CIDADE": FS(""), "SETOR": S(None), "FOTOS": F(), "OBS": R("")}),
    pagina(POS, P[3], 4, {"ENDEREÇO": T("AB 01"), "CASA": N(1), "CLIENTES": R("Ciclano"), "TELEFONE": PH(None),
                          "DATA DE ASSINATURA DO CONTRATO": D("2026-06-01"), "HORÁRIO FLEXÍVEL": S("NÃO"),
                          "ÁGIO": S(None), "CIDADE": FS("Trindade"), "SETOR": S(None), "FOTOS": F(), "OBS": R("")}),
]
Q = [pid("5a", i) for i in range(1, 7)]
ANDAMENTOS = ("AGENDADO", "SERVIÇO FINALIZADO", "CLIENTE AUSENTE", "PRESTADOR NÃO COMPARECEU")
POS_ATV_SCHEMA = {
    "NOME": sch("title"), "PÓS OBRA": sch("relation"),
    "ANDAMENTO DA SOLICITAÇÃO": sch("select", "ABERTO", "SERVIÇO FINALIZADO"),
    "RESPONSÁVEL": sch("select", "JOÃO", "MARIA"), "SERVIÇO": sch("multi_select", "PINTURA", "HIDRÁULICA"),
    "STATUS MATERIAL": sch("select", "OK", "FALTA"), "DATA DO CHAMADO": sch("date"),
    "DATA AGENDAMENTO SERVIÇO": sch("date"), "INFORMAÇÕES SERVIÇO": sch("rich_text"),
    "ANDAMENTO DO SERVIÇO": sch("select", *ANDAMENTOS), "DATA REMARCAÇÃO 1": sch("date"),
    "INFORMAÇÕES RETORNO 1": sch("rich_text"), "ANDAMENTO RETORNO 1": sch("select", *ANDAMENTOS),
    "CUSTO": sch("rollup"), "ANEXOS": sch("files"),
}


def _chamado(nome, obra, **x):
    return {"NOME": T(nome), "PÓS OBRA": REL(*([obra] if obra else [])),
            "ANDAMENTO DA SOLICITAÇÃO": S(x.get("and")), "RESPONSÁVEL": S(x.get("resp")),
            "SERVIÇO": MS(*x.get("serv", [])), "STATUS MATERIAL": S(x.get("mat")), "DATA DO CHAMADO": D(x.get("dch")),
            "DATA AGENDAMENTO SERVIÇO": D(x.get("dag")), "INFORMAÇÕES SERVIÇO": R(x.get("info")),
            "ANDAMENTO DO SERVIÇO": S(x.get("ands")), "DATA REMARCAÇÃO 1": D(x.get("drm")),
            "INFORMAÇÕES RETORNO 1": R(x.get("irt")), "ANDAMENTO RETORNO 1": S(x.get("art")),
            "CUSTO": ROLLN(x.get("custo")), "ANEXOS": F(*x.get("anexos", []))}


POS_ATV_PAGS = [
    pagina(POS_ATV, Q[0], 1, _chamado("TB 18 CS 2 - pintura", P[0], **{"and": "ABERTO"}, resp="JOÃO", serv=["PINTURA"],
                                      mat="OK", dch="2026-11-01", dag="2026-11-10", info="pintar sala", ands="AGENDADO",
                                      drm="2026-11-20", irt="voltar", art="CLIENTE AUSENTE", custo=100,
                                      anexos=["foto.jpg"])),
    pagina(POS_ATV, Q[1], 2, _chamado("TB 18 CS 2 - hidráulica", P[0], **{"and": "SERVIÇO FINALIZADO"}, resp="MARIA",
                                      serv=["HIDRÁULICA"], dch="2026-10-01", dag="2026-10-05", ands="SERVIÇO FINALIZADO")),
    pagina(POS_ATV, Q[2], 3, _chamado("RR 02 - incompleto", P[1], **{"and": "ABERTO"}, dch="2026-11-15")),
    pagina(POS_ATV, Q[3], 4, _chamado("Solto", None, **{"and": "ABERTO"}, resp="JOÃO", serv=["PINTURA"], mat="FALTA",
                                      dag="2026-12-01", info="x")),
    pagina(POS_ATV, Q[4], 5, _chamado("Arquivado", P[0], **{"and": "ABERTO"}), arquivada=True),
    # SERVIÇO vazio (lista vazia) e nenhuma outra coluna com "SERVICO" no nome preenchida: falta "Serviço"
    pagina(POS_ATV, Q[5], 6, _chamado("TB 18 CS 2 - sem serviço", P[0], **{"and": "ABERTO"}, resp="MARIA", mat="OK")),
]

# ---------------------------------------------------------------------------------------------------- TIPOS DE CASA
TC = [pid("7c", i) for i in range(1, 5)]
TIPOS_SCHEMA = {"NOME": sch("title"), "SETOR": sch("select", "RAVENA", "IPANEMA"), "TIPO": sch("rich_text"),
                "LAYOUT": sch("url"), "FOTOS": sch("url"), "CASA MODELO": sch("relation")}
TIPOS_PAGS = [
    pagina(TIPOS, TC[0], 1, {"NOME": T("RAVENA T1"), "SETOR": S("RAVENA"), "TIPO": R(" TIPO 1 "),
                             "LAYOUT": U("https://ex.invalid/l1"), "FOTOS": U(None), "CASA MODELO": REL(V[0])}),
    pagina(TIPOS, TC[1], 2, {"NOME": T("dup"), "SETOR": S("RAVENA"), "TIPO": R("TIPO 1"), "LAYOUT": U("x"),
                             "FOTOS": U("y"), "CASA MODELO": REL()}),
    pagina(TIPOS, TC[2], 3, {"NOME": T("IP T2"), "SETOR": S("IPANEMA"), "TIPO": R("TIPO 2"), "LAYOUT": U(None),
                             "FOTOS": U("https://ex.invalid/f2"), "CASA MODELO": REL()}),
    pagina(TIPOS, TC[3], 4, {"NOME": T("sem setor"), "SETOR": S(None), "TIPO": R("TIPO 3"), "LAYOUT": U(None),
                             "FOTOS": U(None), "CASA MODELO": REL()}),
]


# ---------------------------------------------------------------------------------------------------- METAS
# portal.json (fetch_vendas.py): ANO (int(str()) ou a linha some) e META DE CASAS; ano sem meta fica nos "anos"
M = [pid("3e", i) for i in range(1, 6)]
METAS_SCHEMA = {"ANO": sch("title"), "META DE CASAS": sch("number"), "META LOTES": sch("number")}
METAS_PAGS = [
    pagina(METAS, M[0], 1, {"ANO": T("2025"), "META DE CASAS": N(40), "META LOTES": N(9)}),
    pagina(METAS, M[1], 2, {"ANO": T(" 2026 "), "META DE CASAS": N(66), "META LOTES": N(None)}),
    pagina(METAS, M[2], 3, {"ANO": T("2027"), "META DE CASAS": N(None), "META LOTES": N(1)}),
    pagina(METAS, M[3], 4, {"ANO": T("meta antiga"), "META DE CASAS": N(99), "META LOTES": N(None)}),
    pagina(METAS, M[4], 5, {"ANO": T("2024"), "META DE CASAS": N(0), "META LOTES": N(None)}),
]


def bases():
    return {
        "vendas": {"id": VENDAS, "titulo": "VENDAS", "schema": VENDAS_SCHEMA, "paginas": VENDAS_PAGS},
        "documentos": _docs(),
        "ligacoes": {"id": LIGACOES, "titulo": "LIGAÇÕES DE ÁGUA E ENERGIA", "schema": LIG_SCHEMA, "paginas": LIG_PAGS},
        "documentos_atv": {"id": DOCS_ATV, "titulo": "ATIVIDADES CONTROLE DE DOCUMENTAÇÕES", "schema": ATV_SCHEMA,
                           "paginas": ATV_PAGS},
        "pos_obra": {"id": POS, "titulo": "PÓS OBRA", "schema": POS_SCHEMA, "paginas": POS_PAGS},
        "pos_obra_atv": {"id": POS_ATV, "titulo": "ATIVIDADES PÓS OBRA", "schema": POS_ATV_SCHEMA, "paginas": POS_ATV_PAGS},
        "tipos_casa": {"id": TIPOS, "titulo": TIPOS_TITULO, "schema": TIPOS_SCHEMA, "paginas": TIPOS_PAGS},
        "metas": {"id": METAS, "titulo": "METAS", "schema": METAS_SCHEMA, "paginas": METAS_PAGS},
    }


if __name__ == "__main__":
    (AQUI / "bases_notion.json").write_text(json.dumps({
        "_origem": "Gerado por bases_ficticias.py (dados fictícios). Não editar à mão.", "bases": bases()},
        ensure_ascii=False, indent=1), encoding="utf-8", newline="\n")
    print("ok")
