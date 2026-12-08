# -*- coding: utf-8 -*-
"""Arrumação da base CORRETORES – CONTRATO (Gustavo, 08/12/2026): colunas TIPO, SITUAÇÃO e IMOBILIÁRIA ATUAL.

Uso (teste primeiro, depois produção — produção só com o relatório aprovado pelo Gustavo):
    py -3.14 venda/ferramentas/base_corretores_tipo.py <id CORRETORES> <id VENDAS> <arquivo do token> --relatorio saida.html
        -> só MOSTRA (padrão): o que criaria e preencheria, e grava o relatório HTML
    ... --gravar
        -> cria as colunas que faltam, as imobiliárias que só existem na lista da VENDAS e preenche o que está vazio
Nunca sobrescreve campo já preenchido. Coluna com o nome certo e tipo errado: avisa e para.
O token fica fora do repositório e nunca é impresso. Repositório público: nenhum dado real aqui.
"""
import argparse, html, json, os, pathlib, sys, tempfile, time, unicodedata, urllib.error, urllib.request

NOTION, VERSAO = "https://api.notion.com/v1", "2022-06-28"
AMBIGUO = object()   # _achar: 2 ou mais linhas com o mesmo nome (não confundir com "não achou" = None)
PAUSA = 0.35         # segundos entre gravações no Notion
COLUNAS = {"TIPO": ("select", ["CORRETOR", "IMOBILIÁRIA"]), "SITUAÇÃO": ("select", ["IMOBILIÁRIA", "MERCADO"]),
           "IMOBILIÁRIA ATUAL": ("relation", None)}


def chave(s):
    t = unicodedata.normalize("NFD", str(s or ""))
    t = "".join(c for c in t if unicodedata.category(c) != "Mn")
    return " ".join(t.upper().split())


def tipo_por_documento(doc):
    n = len("".join(c for c in str(doc or "") if c.isdigit()))
    return "IMOBILIÁRIA" if n == 14 else "CORRETOR" if n == 11 else ""


def plano_colunas(props_db, db_id):
    por = {chave(n): (n, (p or {}).get("type")) for n, p in (props_db or {}).items()}
    criar, errado = {}, []
    for nome, (tipo, opcoes) in COLUNAS.items():
        achou = por.get(chave(nome))
        if achou and achou[1] != tipo:
            errado.append((achou[0], achou[1]))
        elif not achou:
            criar[nome] = ({"select": {"options": [{"name": o} for o in opcoes]}} if tipo == "select" else
                           {"relation": {"database_id": db_id, "type": "single_property", "single_property": {}}})
    return {"criar": criar, "tipo_errado": errado}


def _achar(linhas, nome):
    """Como o portal (ctrAcharCorretor_): título igual primeiro, depois APELIDO; 2 ou mais = AMBIGUO; nenhum = None."""
    k = chave(nome)
    if not k:
        return None
    for campo in ("titulo", "apelidos"):
        ach = [l for l in linhas if (chave(l["titulo"]) == k if campo == "titulo" else k in [chave(a) for a in l["apelidos"]])]
        if len(ach) == 1:
            return ach[0]
        if len(ach) > 1:
            return AMBIGUO
    return None


def plano_linhas(linhas, vendas):
    tipo, sem_doc = {}, []
    for l in linhas:
        t = l["tipo"] or tipo_por_documento(l["doc"])
        if not t:
            sem_doc.append(l["titulo"])
        elif not l["tipo"]:
            tipo[l["id"]] = t
    tipo_final = {l["id"]: (l["tipo"] or tipo.get(l["id"], "")) for l in linhas}
    ultima = {}
    for v in sorted(vendas, key=lambda v: v.get("data") or ""):
        if v.get("corretor"):
            ultima[chave(v["corretor"])] = v
    corretor, novas, ambiguas = {}, [], []
    for k, v in ultima.items():
        lc = _achar(linhas, k)
        if not lc or lc is AMBIGUO or tipo_final.get(lc["id"]) != "CORRETOR" or lc["situacao"]:
            continue
        imob = (v.get("imobiliaria") or "").strip()
        if not imob:
            continue
        if chave(imob) == "MERCADO":
            corretor[lc["id"]] = {"situacao": "MERCADO", "atual": ""}
            continue
        li = _achar(linhas, imob)
        if li is AMBIGUO:   # 08/12/2026: nome repetido na base — não cria duplicata nem liga; a Juliana decide
            if chave(imob) not in [chave(n) for n in ambiguas]:
                ambiguas.append(imob)
            corretor[lc["id"]] = {"situacao": "IMOBILIÁRIA", "atual": ""}
            continue
        if li is None and chave(imob) not in [chave(n) for n in novas]:
            novas.append(imob)
        atual = li["id"] if li else imob
        if lc["atual_id"]:   # nunca sobrescreve a imobiliária já ligada
            atual = ""
        corretor[lc["id"]] = {"situacao": "IMOBILIÁRIA", "atual": atual}
    return {"tipo": tipo, "sem_documento": sem_doc, "corretor": corretor, "imobiliarias_novas": novas, "ambiguas": ambiguas,
            "titulos": {l["id"]: l["titulo"] for l in linhas}}


def relatorio_html(p):
    e, tit = html.escape, p.get("titulos", {})
    n = len(p["tipo"])
    corpo = [f"<h1>Base de corretores — o que a arrumação faz</h1>",
             f"<p>TIPO preenchido em {n} linha{'s' if n != 1 else ''}; {len(p['corretor'])} corretor(es) com situação; "
             f"{len(p['imobiliarias_novas'])} imobiliária(s) nova(s).</p>",
             "<h2>Sem documento (a Juliana diz o tipo)</h2><ul>" + "".join(f"<li>{e(t)}</li>" for t in p["sem_documento"]) + "</ul>",
             "<h2>Imobiliárias novas (sem CNPJ)</h2><ul>" + "".join(f"<li>{e(t)}</li>" for t in p["imobiliarias_novas"]) + "</ul>",
             "<h2>Imobiliárias com nome repetido na base (não criadas, não ligadas)</h2><ul>" + "".join(f"<li>{e(t)}</li>" for t in p.get("ambiguas", [])) + "</ul>",
             "<h2>Corretores</h2><table border=1><tr><th>Corretor</th><th>Situação</th><th>Imobiliária atual</th></tr>" +
             "".join(f"<tr><td>{e(tit.get(i, i))}</td><td>{e(c['situacao'])}</td><td>{e(tit.get(c['atual'], c['atual']))}</td></tr>"
                     for i, c in p["corretor"].items()) + "</table>"]
    return "<!DOCTYPE html><meta charset=utf-8><title>Arrumação da base de corretores</title>" + "".join(corpo)


# ---- parte de rede (sem teste automático; conferida no TESTE) ----

def _pedir(metodo, caminho, token, corpo=None):
    dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
    for tentativa in range(5):
        req = urllib.request.Request(NOTION + caminho, method=metodo, data=dados,
                                     headers={"Authorization": "Bearer " + token, "Notion-Version": VERSAO,
                                              "Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as ex:
            if (ex.code != 429 and ex.code < 500) or tentativa == 4:
                raise
            try:
                espera = float(ex.headers.get("Retry-After") or 1)
            except (TypeError, ValueError):
                espera = 1.0
            time.sleep(espera)


def _texto(prop):
    """Texto de uma propriedade title / rich_text / select (outras: vazio)."""
    prop = prop or {}
    t = prop.get("type")
    if t in ("title", "rich_text"):
        return "".join(x.get("plain_text", "") for x in (prop.get(t) or []))
    if t == "select":
        return ((prop.get("select") or {}).get("name")) or ""
    return ""


def _por_chave(props, *nomes):
    alvo = {chave(n) for n in nomes}
    for n, p in (props or {}).items():
        if chave(n) in alvo:
            return p
    return None


def _paginas(db, token, pedir=_pedir):
    corpo, saida = {"page_size": 100}, []
    while True:
        r = pedir("POST", "/databases/" + db + "/query", token, corpo)
        saida += r.get("results", [])
        if not r.get("has_more"):
            return saida
        corpo = {"page_size": 100, "start_cursor": r["next_cursor"]}


def _ler_base(db, token, pedir=_pedir):
    linhas = []
    for pg in _paginas(db, token, pedir):
        pr = pg.get("properties", {})
        titulo = next((_texto(p) for p in pr.values() if p.get("type") == "title"), "")
        apel = _texto(_por_chave(pr, "APELIDO"))
        rel = ((_por_chave(pr, "IMOBILIÁRIA ATUAL") or {}).get("relation")) or []
        linhas.append({"id": pg["id"], "titulo": titulo,
                       "apelidos": [a.strip() for a in apel.replace(";", ",").split(",") if a.strip()],
                       "doc": _texto(_por_chave(pr, "CPF/CNPJ", "CPF CNPJ", "CPF", "CNPJ")),
                       "tipo": _texto(_por_chave(pr, "TIPO")), "situacao": _texto(_por_chave(pr, "SITUAÇÃO")),
                       "atual_id": rel[0]["id"] if rel else ""})
    return linhas


def _ler_vendas(db, token, pedir=_pedir):
    vendas = []
    for pg in _paginas(db, token, pedir):
        pr = pg.get("properties", {})
        d = (((_por_chave(pr, "DATA DA VENDA") or {}).get("date")) or {}).get("start") or pg.get("created_time", "")
        vendas.append({"corretor": _texto(_por_chave(pr, "CORRETOR")).strip(),
                       "imobiliaria": _texto(_por_chave(pr, "IMOBILIÁRIA", "IMOBILIARIA")).strip(), "data": d[:10]})
    return vendas


def main(argv=None, pedir=_pedir):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("corretores", help="id da base CORRETORES – CONTRATO")
    ap.add_argument("vendas", help="id da base VENDAS")
    ap.add_argument("token", help="arquivo com o token do Notion (fora do repositório)")
    ap.add_argument("--relatorio", default=os.path.join(tempfile.gettempdir(), "base-corretores-relatorio.html"),
                    help="onde gravar o relatório HTML (padrão: pasta temporária — tem nomes reais, nunca no repositório)")
    ap.add_argument("--gravar", action="store_true", help="grava no Notion (padrão: só mostra)")
    a = ap.parse_args(argv)
    cor, ven = a.corretores.replace("-", "").strip(), a.vendas.replace("-", "").strip()
    token = pathlib.Path(a.token).read_text(encoding="utf-8").strip()
    db = pedir("GET", "/databases/" + cor, token)
    pc = plano_colunas(db.get("properties"), cor)
    for n, t in pc["tipo_errado"]:
        print("ATENÇÃO: a coluna %s existe com o tipo %s — troque à mão no Notion" % (n, t))
    if pc["tipo_errado"]:
        return 2
    pl = plano_linhas(_ler_base(cor, token, pedir), _ler_vendas(ven, token, pedir))
    pathlib.Path(a.relatorio).write_text(relatorio_html(pl), encoding="utf-8")
    print("colunas a criar: %d | TIPO: %d | corretores com situação: %d | imobiliárias novas: %d | nomes repetidos: %d | sem documento: %d"
          % (len(pc["criar"]), len(pl["tipo"]), len(pl["corretor"]), len(pl["imobiliarias_novas"]), len(pl["ambiguas"]),
             len(pl["sem_documento"])))
    if not a.gravar:
        print("nada gravado (relatório em %s). Para gravar: repita com --gravar" % a.relatorio)
        return 0
    def escrever(metodo, caminho, corpo):
        time.sleep(PAUSA)
        return pedir(metodo, caminho, token, corpo)

    if pc["criar"]:
        escrever("PATCH", "/databases/" + cor, {"properties": pc["criar"]})
        db = pedir("GET", "/databases/" + cor, token)
    props = db.get("properties") or {}
    nome = {c: next((n for n in props if chave(n) == chave(c)), c) for c in list(COLUNAS) + ["APELIDO"]}
    titulo_prop = next(n for n, p in props.items() if (p or {}).get("type") == "title")
    ids_novas = {}
    for imob in pl["imobiliarias_novas"]:
        pr = {titulo_prop: {"title": [{"text": {"content": imob}}]}, nome["TIPO"]: {"select": {"name": "IMOBILIÁRIA"}}}
        if chave("APELIDO") in {chave(n) for n in props}:
            pr[nome["APELIDO"]] = {"rich_text": [{"text": {"content": imob}}]}
        ids_novas[chave(imob)] = escrever("POST", "/pages", {"parent": {"database_id": cor}, "properties": pr})["id"]
    ids = set(pl["tipo"]) | set(pl["corretor"])
    for i in sorted(ids):
        pr = {}
        if i in pl["tipo"]:
            pr[nome["TIPO"]] = {"select": {"name": pl["tipo"][i]}}
        c = pl["corretor"].get(i)
        if c:
            pr[nome["SITUAÇÃO"]] = {"select": {"name": c["situacao"]}}
            if c["atual"]:
                pr[nome["IMOBILIÁRIA ATUAL"]] = {"relation": [{"id": ids_novas.get(chave(c["atual"]), c["atual"])}]}
        if pr:
            escrever("PATCH", "/pages/" + i, {"properties": pr})
    print("gravado: %d imobiliária(s) criada(s), %d linha(s) atualizada(s)" % (len(ids_novas), len(ids)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
