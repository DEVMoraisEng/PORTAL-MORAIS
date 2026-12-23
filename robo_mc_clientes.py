#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
robo_mc_clientes.py — PORTAL-MORAIS · proprietários pelo cadastro do Mais Controle

1. Entra no MC → Contatos → Clientes e lê todos os clientes cujo SETOR não é
   "Casa" (esses são os proprietários/investidores; "Casa" são compradores).
2. Abre o cadastro de cada um e lê o nome e o CPF/CNPJ.
3. Compara com o cadastro de proprietários do Notion (PROPRIETARIOS_PAI):
     - acha pelo documento; se não achar, pelo nome;
     - NOME diferente do MC  -> corrige o nome no cadastro E troca o nome
       antigo pelo novo em Proprietário / Proprietário Real das obras e em
       PROPRIETARIO DOCUMENTO / PROPRIETARIO REAL de DOCUMENTOS (a ligação
       obra ↔ cadastro é pelo nome — renomear só o cadastro quebraria);
     - CPF/CNPJ diferente ou vazio -> grava o do MC;
     - cliente do MC que não está no cadastro -> cria a linha;
     - linha do cadastro sem par no MC -> só lista, para você decidir.
Sem APLICAR=1 é simulação: lê tudo e só imprime o que faria.
"""

import sys

from playwright.sync_api import sync_playwright

from robo_mc_comum import (N, so_digitos, foto, esperar, abrir, login, ir_menu, ler_tabela, maior_pagina,
                           proxima_pagina, valor_por_rotulo, radios_marcados, APLICAR, SAIDA)
from fetch_vendas import ler_banco, api

ID_CADASTRO = "3e2c5ab532d38055a241db35f74e7bbc"
ID_OBRAS = "306c5ab532d3812fa14fe9a281510128"
ID_DOCS = "32fc5ab532d380a0900dd7f4bfc619bd"

# Clientes do MC que NÃO são proprietários, mesmo com setor diferente de
# "Casa" (fornecedor, investidor avulso…). Nome como está no MC.
NAO_SAO_PROPRIETARIOS = [
]

# Nome curto (Proprietário Real) -> nome do cadastro, quando o robô não tem
# como adivinhar sozinho. Decidido em set/26.
DE_PARA_CURTOS = {
    "MOURA": "MOURA DANTAS EMPREENDIMENTOS LTDA",
    "RENATO SANTOS": "KARLLA FLEURY SOARES ARAUJO",
    "RENATOS SANTOS E ESPOSA": "KARLLA FLEURY SOARES ARAUJO",
}


def nome_limpo(s):
    """Nome no padrão do cadastro: MAIÚSCULAS e um espaço só. O MC tem nomes
    em minúsculas ("julivaldo Tobias Martins") e com espaço duplo — isso não é
    nome diferente, é digitação."""
    return " ".join(str(s or "").upper().split())


def mascarar(doc):
    """O log do Actions é visível a quem acessa o repositório: CPF/CNPJ nunca
    sai inteiro nele."""
    d = so_digitos(doc)
    return f"***{d[-4:]}" if d else "sem documento"


# ---------------------------------------------------------------- MC
URL_LISTA = [None]     # endereço da lista de clientes, para voltar sempre ao mesmo lugar


def voltar_lista(page):
    """Volta para a lista de clientes pelo ENDEREÇO, não pelo "voltar" do
    navegador: cliente recém-criado no MC abre o cadastro sem deixar histórico,
    e o "voltar" saía da lista — foi o que derrubou a rodada de 23/09 no
    cliente TESTE AUTOMAÇÃO."""
    if URL_LISTA[0]:
        page.goto(URL_LISTA[0])
    else:
        ir_menu(page, "Contatos", "Clientes")
    page.locator("table tbody tr, [role=row][data-id]").first.wait_for(state="visible", timeout=30000)   # 03/12/26: grade nova do MC
    page.wait_for_timeout(500)


def ler_clientes_mc(page):
    ir_menu(page, "Contatos", "Clientes")
    page.locator("table tbody tr, [role=row][data-id]").first.wait_for(state="visible", timeout=30000)   # 03/12/26: grade nova do MC
    URL_LISTA[0] = page.url
    foto(page, "clientes_lista")
    maior_pagina(page)
    vistos, lista, voltas = set(), [], 0
    while voltas < 200:
        voltas += 1
        t = ler_tabela(page)
        if not t:
            raise SystemExit("Não achei a tabela de clientes — rode com DESCOBRIR=1 e me mande mc_evidencias.")
        cab = [N(c) for c in t["cab"]]
        i_nome = next((i for i, c in enumerate(cab) if c.startswith("NOME")), 1)
        i_setor = next((i for i, c in enumerate(cab) if c.startswith("SETOR")), None)
        novos = 0
        for l in t["linhas"]:
            if len(l) <= i_nome:
                continue
            nome = l[i_nome].strip()
            setor = l[i_setor].strip() if i_setor is not None and len(l) > i_setor else ""
            if not nome or N(nome) in vistos:
                continue
            vistos.add(N(nome))
            novos += 1
            lista.append({"nome": nome, "setor": setor})
        if not novos or not proxima_pagina(page):
            break
    print(f"MC: {len(lista)} clientes na lista", flush=True)
    return lista


def eh_pj(doc, tipo=""):
    """CNPJ (14 dígitos) ou pessoa marcada como jurídica no cadastro do MC."""
    return len(so_digitos(doc or "")) == 14 or "JURID" in N(str(tipo or ""))


def ler_cadastro(page, nome):
    """Abre o cadastro de um cliente pela busca da lista e lê nome/documento.
    RÁPIDO: espera o elemento certo aparecer, e não a rede "parar" — o MC fica
    fazendo chamadas o tempo todo, e esperar a rede parar custava ~15 s por
    passo (era isso que fazia a rodada levar mais de 20 min)."""
    busca = page.locator("input[placeholder*=busca i], input[placeholder*=Digite i], input[placeholder='Buscar']").first
    busca.fill(nome)
    alvo = page.locator("table tbody tr, [role=row][data-id]").filter(has_text=nome).first
    alvo.wait_for(state="visible", timeout=15000)
    alvo.locator("td, [role=gridcell], [role=cell]").nth(1).click()
    page.get_by_text("Cadastro de Cliente", exact=False).first.wait_for(state="visible", timeout=15000)
    page.wait_for_timeout(700)      # os campos são preenchidos logo depois do título
    foto(page, "cadastro_" + N(nome)[:30].replace(" ", "_"), sensivel=True)
    tipo = radios_marcados(page)
    nome_mc = valor_por_rotulo(page, ["Nome Completo", "Razão Social", "Nome"]) or nome
    doc = valor_por_rotulo(page, ["CNPJ", "CPF", "CPF/CNPJ"]) or ""
    nasc = valor_por_rotulo(page, ["Aniversário", "Data de Nascimento", "Nascimento", "Data de Abertura"]) or ""
    # item 12 (23/09/26): investidor PJ não tem aniversário — grava "PJ"
    if eh_pj(doc, tipo):
        nasc = "PJ"
    # 22/12/26 (Morais): o cadastro do portal também recebe e-mail e telefone do MC (a Angela estava "100% cadastrada" lá)
    email = (valor_por_rotulo(page, ["E-mail", "Email", "E-Mail"]) or "").strip()
    tel = (valor_por_rotulo(page, ["Telefone", "Celular", "Telefone 1"]) or "").strip()
    voltar_lista(page)
    return {"nome": nome_limpo(nome_mc), "doc": doc.strip(), "tipo": tipo, "nasc": nasc.strip(),
            "email": email if "@" in email else "", "tel": tel if len(so_digitos(tel)) >= 10 else ""}


# ---------------------------------------------------------------- Notion
def titulo_de(props):
    for v in (props or {}).values():
        if (v or {}).get("type") == "title":
            return "".join(x.get("plain_text", "") for x in v.get("title") or [])
    return ""


def texto_de(p):
    t = (p or {}).get("type")
    if t == "rich_text":
        return "".join(x.get("plain_text", "") for x in p.get("rich_text") or [])
    if t == "select":
        return ((p.get("select") or {}).get("name")) or ""
    if t in ("email", "phone_number"):
        return p.get(t) or ""
    return ""


def col_real(props, nome):
    for k in (props or {}):
        if N(k) == N(nome):
            return k
    return None


def valor_de(tipo, v):
    """Valor para gravar no Notion conforme o tipo da coluna (E-MAIL é do tipo e-mail; o resto, texto)."""
    if tipo in ("email", "phone_number", "url"):
        return {tipo: v}
    return {"rich_text": [{"text": {"content": v}}]}


def patch(pid, props):
    api("PATCH", f"/pages/{pid}", {"properties": props})


def limpar_opcoes(finais, renomear, log):
    import notion_portal
    no_banco = notion_portal.no_banco(ID_OBRAS, ID_DOCS)     # 23/12: as listas moram no banco do portal (0304)
    validos = {N(x) for x in finais}
    for db, cols, rot in [(ID_OBRAS, ["Proprietário", "Proprietário Real"], "OBRAS"),
                          (ID_DOCS, ["PROPRIETARIO DOCUMENTO", "PROPRIETARIO REAL"], "DOCUMENTOS")]:
        esquema = api("GET", f"/databases/{db}").get("properties") or {}
        paginas = ler_banco(db, "opções em uso")
        for c in cols:
            k = col_real(esquema, c)
            if not k or esquema[k].get("type") != "select":
                continue
            # o que as páginas vão usar DEPOIS das trocas desta rodada
            em_uso, nomes_em_uso = set(), {}
            for pg in paginas:
                v = texto_de((pg.get("properties") or {}).get(k))
                if v:
                    em_uso.add(N(renomear.get(v, v)))
                    nomes_em_uso.setdefault(N(renomear.get(v, v)), renomear.get(v, v))
            ops = (esquema[k].get("select") or {}).get("options") or []
            manter = [o for o in ops if N(o["name"]) in validos or N(o["name"]) in em_uso]
            nomes_manter = {N(o["name"]) for o in manter}
            novos = [{"name": x.replace(",", " ")} for x in sorted(finais) if N(x) not in nomes_manter]
            if no_banco:             # valor em uso que não está na lista do banco volta para ela
                ja = nomes_manter | {N(o["name"]) for o in novos}
                novos += [{"name": nomes_em_uso[u]} for u in sorted(em_uso - ja)]
            sai = [o["name"] for o in ops if o not in manter]
            if not sai and not novos:
                continue
            log.append(f"Lista de {rot}.{k}: sai {len(sai)} opção(ões) sem uso" + (f" ({', '.join(sai[:8])}{'…' if len(sai) > 8 else ''})" if sai else "")
                       + f", entra {len(novos)} do cadastro")
            lista = [{"id": o["id"], "name": o["name"], "color": o.get("color", "default")} if o.get("id")
                     else {"name": o["name"]} for o in manter] + novos
            if len(lista) > 100 and not no_banco:
                log.append(f"   ! {k}: mais de 100 opções — o Notion não aceita trocar a lista inteira; ficou como está")
                continue
            if APLICAR:
                try:
                    api("PATCH", f"/databases/{db}", {"properties": {k: {"select": {"options": lista}}}})
                except SystemExit as e:
                    log.append(f"   ! {k}: o Notion recusou a limpeza ({str(e)[:120]})")


def sincronizar(clientes):
    cad = ler_banco(ID_CADASTRO, "CADASTRO")
    col_tit = col_cpf = None
    if cad:
        p0 = cad[0].get("properties") or {}
        col_tit = next((k for k, v in p0.items() if v.get("type") == "title"), None)
        col_cpf = col_real(p0, "CPF/CNPJ")
    # DATA DE NASCIMENTO também passa a morar no cadastro (vem do "Aniversário"
    # do MC) — é o que deixa a fórmula DATA DE NASCIMENTO da obra ler de lá.
    col_nasc = col_real(p0, "DATA DE NASCIMENTO") if cad else None
    if cad and not col_nasc:
        print("Cadastro sem a coluna DATA DE NASCIMENTO — " + ("criando." if APLICAR else "seria criada."), flush=True)
        if APLICAR:
            api("PATCH", f"/databases/{ID_CADASTRO}", {"properties": {"DATA DE NASCIMENTO": {"rich_text": {}}}})
        col_nasc = "DATA DE NASCIMENTO"
    # e-mail e telefone: só preenchem o que está vazio no cadastro (o que alguém digitou no portal manda)
    col_email = col_real(p0, "E-MAIL") if cad else None
    col_tel = col_real(p0, "TELEFONE") if cad else None
    tipos = {k: (v or {}).get("type") for k, v in p0.items()} if cad else {}
    por_doc, por_nome = {}, {}
    for r in cad:
        pr = r.get("properties") or {}
        nome, doc = titulo_de(pr), texto_de(pr.get(col_cpf)) if col_cpf else ""
        item = {"id": r["id"], "nome": nome, "doc": doc, "casou": False,
                "nasc": texto_de(pr.get(col_nasc)) if col_nasc and pr.get(col_nasc) else "",
                "email": texto_de(pr.get(col_email)) if col_email and pr.get(col_email) else "",
                "tel": texto_de(pr.get(col_tel)) if col_tel and pr.get(col_tel) else ""}
        if so_digitos(doc):
            por_doc[so_digitos(doc)] = item
        por_nome[N(nome)] = item

    renomear, log = {}, []
    for c in clientes:
        d = so_digitos(c["doc"])
        alvo = por_doc.get(d) if d else None
        alvo = alvo or por_nome.get(N(c["nome"]))
        if not alvo:
            log.append(f"CRIAR no cadastro: {c['nome']} ({mascarar(c['doc'])}) — setor no MC: {c.get('setor') or '(vazio)'}")
            if APLICAR and col_tit:
                props = {col_tit: {"title": [{"text": {"content": c["nome"]}}]}}
                if col_cpf:
                    props[col_cpf] = {"rich_text": [{"text": {"content": c["doc"]}}]}
                if col_nasc and c.get("nasc"):
                    props[col_nasc] = {"rich_text": [{"text": {"content": c["nasc"]}}]}
                if col_email and c.get("email"):
                    props[col_email] = valor_de(tipos.get(col_email), c["email"])
                if col_tel and c.get("tel"):
                    props[col_tel] = valor_de(tipos.get(col_tel), c["tel"])
                api("POST", "/pages", {"parent": {"database_id": ID_CADASTRO}, "properties": props})
            continue
        alvo["casou"] = True
        props = {}
        if c["nome"] and c["nome"] != alvo["nome"]:
            log.append(f"RENOMEAR: {alvo['nome']}  ->  {c['nome']}")
            renomear[alvo["nome"]] = c["nome"]
            props[col_tit] = {"title": [{"text": {"content": c["nome"]}}]}
        if d and so_digitos(alvo["doc"]) != d and col_cpf:
            log.append(f"DOCUMENTO: {c['nome']}  {mascarar(alvo['doc']) if alvo['doc'] else '(vazio)'}  ->  {mascarar(c['doc'])}")
            props[col_cpf] = {"rich_text": [{"text": {"content": c["doc"]}}]}
        if col_nasc and c.get("nasc") and c["nasc"] != alvo.get("nasc"):
            props[col_nasc] = {"rich_text": [{"text": {"content": c["nasc"]}}]}
            log.append(f"NASCIMENTO/ABERTURA: {c['nome']} preenchida")
        for col, k, rot in ((col_email, "email", "E-MAIL"), (col_tel, "tel", "TELEFONE")):
            if col and c.get(k) and not alvo.get(k):
                props[col] = valor_de(tipos.get(col), c[k])
                log.append(f"{rot}: {c['nome']} preenchido")
        if props and APLICAR:
            patch(alvo["id"], props)

    # item 12: quem já está no cadastro com CNPJ e ainda sem "PJ" no
    # nascimento (inclusive quem não veio do MC nesta rodada) ganha "PJ"
    if col_nasc:
        for item in {id(v): v for v in list(por_doc.values()) + list(por_nome.values())}.values():
            if eh_pj(item.get("doc")) and item.get("nasc") != "PJ":
                log.append(f"NASCIMENTO: {item['nome']} é PJ -> 'PJ'")
                if APLICAR:
                    patch(item["id"], {col_nasc: {"rich_text": [{"text": {"content": "PJ"}}]}})
                item["nasc"] = "PJ"

    # o nome antigo nas obras e em DOCUMENTOS passa para o nome do MC
    if renomear:
        for db, cols in [(ID_OBRAS, ["Proprietário", "Proprietário Real"]),
                         (ID_DOCS, ["PROPRIETARIO DOCUMENTO", "PROPRIETARIO REAL"])]:
            trocas = 0
            for pg in ler_banco(db, "renomear"):
                pr = pg.get("properties") or {}
                props = {}
                for c in cols:
                    k = col_real(pr, c)
                    if not k or pr[k].get("type") != "select":
                        continue
                    atual = texto_de(pr[k])
                    for velho, novo in renomear.items():
                        if atual and N(atual) == N(velho):
                            props[k] = {"select": {"name": novo.replace(",", " ")}}
                if props:
                    trocas += 1
                    if APLICAR:
                        patch(pg["id"], props)
            log.append(f"{'Trocado' if APLICAR else 'Trocaria'} o nome em {trocas} páginas de {'OBRAS' if db == ID_OBRAS else 'DOCUMENTOS'}")

    # Nomes CURTOS em Proprietário Real ("MOURA", "MORAIS ENGENHARIA"…): viram
    # o nome completo do cadastro quando só UM nome do cadastro começa com eles.
    # Os que servem para mais de um (ex.: "MOURA" = LTDA ou RAVENA) só são
    # listados — esses você escolhe na mão.
    finais = [renomear.get(i["nome"], i["nome"]) for i in por_nome.values()] + \
             [c["nome"] for c in clientes if not (por_doc.get(so_digitos(c["doc"])) or por_nome.get(N(c["nome"])))]
    finais_n = {N(x): x for x in finais}
    ambiguos = {}
    for db, cols in [(ID_OBRAS, ["Proprietário Real"]), (ID_DOCS, ["PROPRIETARIO REAL"])]:
        trocas = 0
        for pg in ler_banco(db, "nomes curtos"):
            pr = pg.get("properties") or {}
            props = {}
            for c in cols:
                k = col_real(pr, c)
                if not k or pr[k].get("type") != "select":
                    continue
                v = texto_de(pr[k])
                if not v or N(v) in finais_n or N(v) in {N(x) for x in renomear}:
                    continue
                fixo = next((DE_PARA_CURTOS[k] for k in DE_PARA_CURTOS if N(k) == N(v)), None)
                if fixo:
                    props[k] = {"select": {"name": fixo}}
                    continue
                cand = [x for x in finais if N(x).startswith(N(v) + " ")]
                if not cand:
                    # "CAIO YOSHIDA" -> "CAIO MANABU DIAS YOSHIDA": todas as
                    # palavras do nome curto aparecem, na ordem, no completo
                    pal = N(v).split()
                    def contem(full):
                        f = N(full).split(); i = 0
                        for w in f:
                            if i < len(pal) and w == pal[i]:
                                i += 1
                        return i == len(pal) and len(pal) >= 2
                    cand = [x for x in finais if contem(x)]
                if len(cand) == 1:
                    props[k] = {"select": {"name": cand[0].replace(",", " ")}}
                else:
                    ambiguos.setdefault(v, set()).update(cand)
            if props:
                trocas += 1
                if APLICAR:
                    patch(pg["id"], props)
        log.append(f"Nome curto -> completo em Proprietário Real: {trocas} páginas de {'OBRAS' if db == ID_OBRAS else 'DOCUMENTOS'}")
    if ambiguos:
        log.append("Nomes curtos que NÃO deu para completar sozinho (escolha na mão):")
        for v, c in sorted(ambiguos.items()):
            log.append(f"   {v}  ->  {' | '.join(sorted(c)) if c else 'nenhum nome do cadastro começa assim'}")

    # LIMPEZA DAS LISTAS: nas 4 colunas de proprietário, a lista de opções passa
    # a ter só os nomes do cadastro (os reais do MC). Opção antiga só sai se
    # nenhuma página usa mais — valor em uso nunca some.
    try:
        limpar_opcoes(finais, renomear, log)
    except (SystemExit, RuntimeError) as e:            # RuntimeError: ErroPortal (notion_portal)
        import notion_portal
        if not notion_portal.no_banco(ID_CADASTRO):
            raise
        # o cadastro já está gravado no banco; só as listas ficam para a próxima rodada
        log.append(f"   ! listas de proprietário não atualizadas ({str(e)[:100]})")

    sem_par = [i["nome"] for i in por_nome.values() if not i["casou"]]
    print(("APLICADO" if APLICAR else "SIMULAÇÃO — nada gravado") + f": {len(log)} ações", flush=True)
    for l in log:
        print("  " + l, flush=True)
    if sem_par:
        print(f"\nNo cadastro e SEM par no MC ({len(sem_par)}) — confira:", flush=True)
        for n in sorted(sem_par):
            print("  - " + n, flush=True)


def nomes_do_portal():
    """Nomes do cadastro de proprietários e dos Proprietários das obras (normalizados)."""
    nomes = set()
    try:
        for r in ler_banco(ID_CADASTRO, "CADASTRO"):
            n = titulo_de(r.get("properties") or {})
            if n:
                nomes.add(N(n))
        for r in ler_banco(ID_OBRAS, "OBRAS"):
            pr = r.get("properties") or {}
            k = col_real(pr, "Proprietário") or col_real(pr, "PROPRIETÁRIO")
            if k and texto_de(pr.get(k)):
                nomes.add(N(texto_de(pr.get(k))))
    except Exception as e:  # sem a lista, fica a regra antiga (setor diferente de Casa)
        print(f"  ! não li os proprietários do portal ({str(e)[:100]})", flush=True)
    return nomes


def main():
    with sync_playwright() as p:
        b, page = abrir(p)
        try:
            login(page)
            lista = ler_clientes_mc(page)
            fora = {N(x) for x in NAO_SAO_PROPRIETARIOS}
            # 22/12/26: dono de obra criado pelo portal pode estar com setor "Casa" no MC (caso da Angela) — quem já está
            # no cadastro de proprietários ou é Proprietário de uma obra entra também, qualquer que seja o setor
            conhecidos = nomes_do_portal()
            props = [x for x in lista if N(x["nome"]) not in fora and (N(x["setor"]) != "CASA" or N(x["nome"]) in conhecidos)]
            print(f"MC: {len(props)} clientes (setor diferente de Casa ou já proprietários no portal)", flush=True)
            clientes = []
            for x in props:
                try:
                    c = ler_cadastro(page, x["nome"])
                    c["setor"] = x["setor"]
                    clientes.append(c)
                except Exception as e:
                    print(f"  ! não consegui ler o cadastro de {x['nome']}: {str(e)[:120]}", flush=True)
                    foto(page, "erro_cadastro")
                    # um cliente com problema não pode derrubar a rodada inteira
                    try:
                        voltar_lista(page)
                    except Exception as e2:
                        print(f"  ! e não consegui voltar para a lista ({str(e2)[:80]}) — sigo com o que já li", flush=True)
                        break
            print(f"MC: {len(clientes)} cadastros lidos", flush=True)
        finally:
            b.close()
    sincronizar(clientes)


if __name__ == "__main__":
    sys.exit(main())
