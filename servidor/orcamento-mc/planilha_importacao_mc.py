# -*- coding: utf-8 -*-
"""
planilha_importacao_mc.py — monta a PLANILHA DE IMPORTAÇÃO DE ORÇAMENTO do Mais Controle a partir da planilha prévia
do portal (orc_previas.dados). 30/11/2026, pedido do dono: o robô usa o "Importar Excel ou PDF" do MC.

Modelo: o próprio arquivo do MC (Orçamento › Importar Orçamento › Planilha modelo), aba "Planilha de Importação",
dados a partir da linha 6:  B Índice · C Tipo · D Descrição · E Unid. · F QTDE. · G Mão de Obra · H Material ·
I Equipamento · J Outros (custo UNITÁRIO; o total o MC calcula).
Regras do MC (aba Instruções): Etapa/Subetapa só agrupa; unidade, quantidade e custo só no Item; no máximo 1.500
itens; a planilha não pode repetir índice que já existe no orçamento do sistema.

Etapas e subetapas vêm do modelo do portal (orcamento/modelo-casa-rua.json: 1, 3.1, 3.3.4…), com o nome trocado
por dados.nomes_etapa quando a obra renomeou. Item com quantidade 0 fica de fora. Linha sem etapa conhecida
("_revit") vai para uma etapa no fim: "Do Revit, sem lugar no modelo".
"""
from __future__ import annotations

import json
import re
import unicodedata

LINHA_INICIAL = 6          # primeira linha de dados da aba "Planilha de Importação"
COLUNA_INICIAL = 2         # coluna B
MAX_ITENS = 1500


def _n(s) -> str:
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().upper()


def _pai(idx: str) -> str:
    return idx.rsplit(".", 1)[0] if "." in idx else ""


def _chave_idx(idx: str) -> tuple:
    return tuple(int(p) if p.isdigit() else 9999 for p in str(idx).split("."))


def coluna_custo(nome: str, cod: str = "") -> int:
    """0 mão de obra · 1 material · 2 equipamento · 3 outros. O catálogo do MC não diz a parte de cada composição;
    pelo nome: "- MO", "MÃO DE OBRA", "EMPREIT…" vão em mão de obra; taxas e serviços em outros; o resto em material."""
    t = _n(nome)
    if re.search(r"\bMO\b|MAO DE OBRA|EMPREIT", t) and "+ MO" not in t:
        return 0
    if re.search(r"^(ART|ITBI|INSS|ISSQN|DARF|HABITE|CERTIDAO|REGISTRO (DO|OU|DA)|VISTORIA|LICENCA|USO DO SOLO|TAXA|"
                 r"SERVICO|COMISSAO|SEGURO|CONTA MENSAL|ESCRITURA|IMPRESSAO|COPIA)", t):
        return 3
    return 1


def montar(linhas: list, etapas_modelo: list, nomes_etapa: dict | None = None) -> dict:
    """linhas: [{idx, etapa, cod, cat, nome, un, q, custo}] da prévia do portal. Devolve {"linhas": [[B..J]], "etapas",
    "itens", "total", "fora"} — "fora" = linhas com quantidade 0 (o MC não aceita item sem quantidade)."""
    nomes = {str(e["idx"]): str(e["nome"]) for e in etapas_modelo or []}
    nomes.update({str(k): str(v) for k, v in (nomes_etapa or {}).items() if v})
    ordem_modelo = [str(e["idx"]) for e in etapas_modelo or []]

    itens_de, fora, sem_codigo = {}, 0, []
    for l in linhas or []:
        try:
            q = float(l.get("q") or 0)
        except (TypeError, ValueError):
            q = 0.0
        nome = str(l.get("nome") or "").strip()
        if q <= 0 or not nome:
            fora += 1
            continue
        if not str(l.get("cod") or "").strip():
            sem_codigo.append(nome)        # sem código do MC: o MC criaria um item NOVO no catálogo — fica de fora
            continue
        et = str(l.get("etapa") or "").strip() or _pai(str(l.get("idx") or ""))
        if not et or et == "_revit" or not re.match(r"^\d+(\.\d+)*$", et):
            et = "_revit"
        itens_de.setdefault(et, []).append(l)

    # etapa "_revit" vira a próxima etapa de 1º nível
    if "_revit" in itens_de:
        topo = [int(x) for x in ordem_modelo if "." not in x and x.isdigit()] + \
               [int(x.split(".")[0]) for x in itens_de if x != "_revit"]
        nr = str((max(topo) if topo else 0) + 1)
        itens_de.setdefault(nr, []).extend(itens_de.pop("_revit"))
        nomes.setdefault(nr, "Do Revit, sem lugar no modelo")

    # nós (etapas/subetapas) que têm item embaixo, com todos os pais
    usados = set()
    for et in itens_de:
        p = et
        while p:
            usados.add(p)
            p = _pai(p)
    filhos = {}
    for n in usados:
        filhos.setdefault(_pai(n), []).append(n)
    todos_modelo = set(ordem_modelo) | usados

    saida, n_itens, total, mapa = [], 0, 0.0, {}

    def emitir(no: str) -> None:
        nonlocal n_itens, total
        saida.append([no, "Etapa/Subetapa", nomes.get(no) or "Etapa " + no, None, None, None, None, None, None])
        subs = sorted(filhos.get(no, []), key=_chave_idx)
        for s in subs:
            emitir(s)
        diretos = itens_de.get(no, [])
        if not diretos:
            return
        # item direto não pode repetir o número de uma subetapa (ex.: 12.1 é subetapa no modelo)
        nums_sub = [int(x.rsplit(".", 1)[1]) for x in todos_modelo if _pai(x) == no and x.rsplit(".", 1)[1].isdigit()]
        k = max(nums_sub) if nums_sub else 0
        for l in diretos:
            k += 1
            cod = str(l.get("cod") or "").strip()
            desc = str(l.get("nome")).strip()
            custo = round(float(l.get("custo") or 0), 4)
            q = float(l.get("q") or 0)
            cols = [0.0, 0.0, 0.0, 0.0]
            cols[coluna_custo(l.get("nome"), cod)] = custo
            ind = "%s.%d" % (no, k)
            saida.append([ind, "Item", desc[:250], (str(l.get("un") or "").strip() or "UN")[:20], q] + cols)
            mapa[ind] = {"cod": cod, "tipo": "COMPOSITION" if str(l.get("cat") or "").upper() == "C" or cod.upper().startswith("MAI-")
                         else "INPUT", "nome": desc}
            n_itens += 1
            total += q * custo

    for raiz in sorted(filhos.get("", []), key=_chave_idx):
        emitir(raiz)
    return {"linhas": saida, "etapas": len(saida) - n_itens, "itens": n_itens, "total": round(total, 2), "fora": fora,
            "sem_codigo": sem_codigo, "mapa": mapa}


def _esc(t) -> str:
    t = str(t).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    return re.sub(r"[\x00-\x08\x0b\x0c\x0e-\x1f]", "", t)


def _col(n: int) -> str:
    s = ""
    while n:
        n, r = divmod(n - 1, 26)
        s = chr(65 + r) + s
    return s


def xlsx_bytes(modelo_xlsx: str, linhas: list, aba: str = "Planilha de Importação") -> bytes:
    """O modelo do MC com a aba de importação preenchida a partir da linha 6 — só biblioteca padrão (zipfile):
    o servidor não precisa do openpyxl. As linhas 1 a 5 (título e cabeçalho do MC) ficam como estão."""
    import io
    import zipfile
    zin = zipfile.ZipFile(modelo_xlsx)
    wb = zin.read("xl/workbook.xml").decode("utf-8")
    rels = zin.read("xl/_rels/workbook.xml.rels").decode("utf-8")
    m = re.search(r'<sheet [^>]*name="%s"[^>]*r:id="([^"]+)"' % re.escape(_esc(aba)), wb)
    if not m:
        raise RuntimeError("o modelo do MC não tem a aba %s" % aba)
    alvo = re.search(r'<Relationship [^>]*Id="%s"[^>]*Target="([^"]+)"' % m.group(1), rels) or \
        re.search(r'<Relationship [^>]*Target="([^"]+)"[^>]*Id="%s"' % m.group(1), rels)
    caminho = "xl/" + alvo.group(1).lstrip("/").replace("xl/", "", 1)
    xml = zin.read(caminho).decode("utf-8")
    ini, fim = xml.index("<sheetData"), xml.index("</sheetData>")
    corpo = xml[xml.index(">", ini) + 1:fim]
    manter = [r.group(0) for r in re.finditer(r'<row [^>]*r="(\d+)"[^>]*?(?:/>|>.*?</row>)', corpo, re.S)
              if int(r.group(1)) < LINHA_INICIAL]
    novas = []
    for i, row in enumerate(linhas):
        n = LINHA_INICIAL + i
        cels = []
        for j, v in enumerate(row):
            if v is None or v == "":
                continue
            ref = "%s%d" % (_col(COLUNA_INICIAL + j), n)
            if isinstance(v, (int, float)) and not isinstance(v, bool):
                cels.append('<c r="%s"><v>%s</v></c>' % (ref, repr(float(v)) if isinstance(v, float) else v))
            else:
                cels.append('<c r="%s" t="inlineStr"><is><t xml:space="preserve">%s</t></is></c>' % (ref, _esc(v)))
        novas.append('<row r="%d">%s</row>' % (n, "".join(cels)))
    xml = xml[:ini] + "<sheetData>" + "".join(manter + novas) + xml[fim:]
    xml = re.sub(r"<dimension [^>]*/>", "", xml)
    saida = io.BytesIO()
    with zipfile.ZipFile(saida, "w", zipfile.ZIP_DEFLATED) as zout:
        for item in zin.infolist():
            if item.filename == "xl/calcChain.xml":
                continue
            dados = xml.encode("utf-8") if item.filename == caminho else zin.read(item.filename)
            if item.filename == "[Content_Types].xml":
                dados = dados.replace(b'<Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/>', b"")
            zout.writestr(item, dados)
    return saida.getvalue()


if __name__ == "__main__":      # teste: python planilha_importacao_mc.py dados.json modelo-casa-rua.json modelo.xlsx saida.xlsx
    import sys
    d = json.load(open(sys.argv[1], encoding="utf-8"))
    m = json.load(open(sys.argv[2], encoding="utf-8"))
    r = montar(d["linhas"], m["etapas"], d.get("nomes_etapa"))
    open(sys.argv[4], "wb").write(xlsx_bytes(sys.argv[3], r["linhas"]))
    print("%d etapas, %d itens, R$ %.2f, %d com quantidade 0, %d sem código" % (r["etapas"], r["itens"], r["total"], r["fora"], len(r["sem_codigo"])))
