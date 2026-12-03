# -*- coding: utf-8 -*-
"""MEMÓRIA DO ANALISTA DE PROJETOS alimentada pelas correções (03/12/2026, pedido do Morais).

Cada pedido mandado na aba Correções de Projeto traz o despacho da prefeitura. Assim que ele chega, a fila do
servidor (servidor/robo_fila.py, de minuto em minuto) chama este módulo, que:

  1. baixa o despacho do pedido (Supabase, bucket correcoes-projeto);
  2. manda para a IA (a mesma chave do robô de correções) o despacho e o checklist do Analista daquela prefeitura
     (lido do próprio analista-projetos.html) mais as regras já aprendidas;
  3. para cada item do despacho, a IA diz qual regra do checklist já cobre aquilo — ou escreve uma regra NOVA de
     conferência, no mesmo estilo, genérica (sem endereço, nome, CPF ou valor do lote);
  4. guarda em _central\\analista-regras.json (regras novas + quantas vezes cada regra apareceu num despacho) e
     publica dist/analista_regras.json, que o analista-projetos.html junta ao checklist dele.

Nada aqui mexe no Revit nem no pedido. Um pedido por chamada (a fila não pode ficar parada); pedido que falhar 3
vezes é deixado de lado (fica no log).

Uso à mão (servidor):
    python servidor\\analista_aprende.py            # aprende o que falta e publica
    python servidor\\analista_aprende.py --ver      # mostra as regras aprendidas
"""
from __future__ import annotations

import difflib
import json
import os
import pathlib
import re
import sys
import tempfile
import time
import unicodedata

AQUI = pathlib.Path(__file__).resolve().parent
RAIZ = AQUI.parent
CENTRAL = pathlib.Path(os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central")
ESTADO = CENTRAL / "analista-regras.json"
ARQ_DIST = "dist/analista_regras.json"
HTML_ANALISTA = RAIZ / "analista-projetos.html"
MAX_FALHAS = 3
DIAS_PARA_TRAS = 120          # pedidos mais antigos que isto não são lidos (o 1º pedido é de 30/11/2026)
PREFIXO = {"SC": "C-APR-", "GYN": "G-APR-"}
GRUPO_NOVO = "Aprendidas com as correções"


def nz(s) -> str:
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().upper()
    return " ".join(re.sub(r"[^A-Z0-9]+", " ", s).split())


# ------------------------------------------------------------------ checklist do analista
RE_GRUPO = re.compile(r'\[\s*"([^"\]]{2,80})"\s*,\s*\[')
RE_REGRA = re.compile(r'\[\s*"([A-Z]-[A-Z]{2,4}-\d+)"\s*,\s*(\d)\s*,\s*"((?:[^"\\]|\\.)*)"\s*\]')


def regras_base(html: str | None = None) -> dict:
    """{"SC": [{"id","peso","txt","grupo"}], "GYN": [...]} tirado do REGRAS do analista-projetos.html."""
    if html is None:
        html = HTML_ANALISTA.read_text(encoding="utf-8")
    i = html.index("const REGRAS = {")
    bloco = html[i:html.index("/* ============================ ESTADO", i)]
    out: dict = {}
    for pref, prox in (("GYN", "SC: {"), ("SC", "EXE: {")):
        a = bloco.index(pref + ": {")
        trecho = bloco[a:bloco.index(prox, a)]
        trecho = trecho[:trecho.index("], docs:[")] if "], docs:[" in trecho else trecho
        regras, grupo = [], ""
        pos = 0
        eventos = sorted([(m.start(), "g", m) for m in RE_GRUPO.finditer(trecho) if not RE_REGRA.match(trecho, m.start())]
                         + [(m.start(), "r", m) for m in RE_REGRA.finditer(trecho)], key=lambda x: x[0])
        for pos, tipo, m in eventos:
            if tipo == "g":
                grupo = m.group(1)
            else:
                regras.append({"id": m.group(1), "peso": int(m.group(2)), "grupo": grupo,
                               "txt": json.loads('"%s"' % m.group(3))})
        out[pref] = regras
    return out


# ------------------------------------------------------------------ estado
def ler_estado() -> dict:
    try:
        e = json.loads(ESTADO.read_text(encoding="utf-8"))
    except Exception:
        e = {}
    e.setdefault("regras", {"SC": [], "GYN": []})
    e.setdefault("contagem", {"SC": {}, "GYN": {}})
    e.setdefault("vistos", [])
    e.setdefault("falhas", {})
    return e


def gravar_estado(e: dict) -> None:
    CENTRAL.mkdir(parents=True, exist_ok=True)
    tmp = ESTADO.with_suffix(".tmp")
    tmp.write_text(json.dumps(e, ensure_ascii=False, indent=1), encoding="utf-8")
    os.replace(tmp, ESTADO)


def publico(e: dict) -> dict:
    """O que vai para o dist/ (público): regras e contagem, sem id de pedido nem obra."""
    return {"ok": True, "atualizado_em": e.get("atualizado_em"),
            "regras": {p: [{k: r[k] for k in ("id", "grupo", "peso", "txt", "desde", "vezes") if k in r}
                           for r in e["regras"].get(p, [])] for p in ("SC", "GYN")},
            "contagem": e["contagem"], "pedidos_lidos": len(e["vistos"])}


# ------------------------------------------------------------------ IA
FERRAMENTA = {
    "name": "aprender",
    "description": "Para cada item do despacho, diz qual regra do checklist já cobre o item ou escreve uma regra nova.",
    "input_schema": {"type": "object", "properties": {"itens": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "pedido": {"type": "string", "description": "o item como a prefeitura escreveu (resumido)"},
            "tipo": {"type": "string", "enum": ["projeto", "documento"]},
            "regra": {"type": "string", "description": "id da regra do checklist que já cobre o item, ou vazio"},
            "nova": {"type": "object", "description": "só quando nenhuma regra cobre um item de projeto",
                     "properties": {"grupo": {"type": "string"}, "peso": {"type": "integer", "enum": [1, 2, 3]},
                                    "txt": {"type": "string"}}},
        },
        "required": ["pedido", "tipo"]}}}, "required": ["itens"]},
}


def instrucoes(pref: str, base: list, aprendidas: list) -> str:
    nome = "Senador Canedo" if pref == "SC" else "Goiânia"
    grupos = sorted({r["grupo"] for r in base if r.get("grupo")})
    lista = "\n".join("%s: %s" % (r["id"], r["txt"]) for r in base + aprendidas)
    return ("Você alimenta o checklist do ANALISTA DE PROJETOS da Morais Engenharia, que confere o projeto de aprovação "
            "ANTES de ir para a prefeitura de %s. As imagens são um despacho/parecer de correção que a prefeitura "
            "devolveu. Para CADA item do despacho, na ordem, chame a ferramenta aprender dizendo:\n"
            "- tipo 'documento' para ART/RRT, taxa, assinatura, certidão, procuração, requerimento (sem regra);\n"
            "- tipo 'projeto' e 'regra' = o id do checklist abaixo que JÁ cobre o item (mesmo que com outras palavras);\n"
            "- só se NENHUMA regra cobre o item de projeto: 'nova' com uma regra de conferência no MESMO estilo das de "
            "baixo — uma ou duas frases dizendo o que o analista tem de conferir na prancha, GENÉRICA (vale para qualquer "
            "lote): sem endereço, quadra/lote, nome, CPF/CNPJ, número de processo ou valores específicos deste projeto. "
            "'grupo' é um destes: %s. 'peso' 3 se a prefeitura trava a aprovação por isso, 2 se é comum, 1 se é detalhe.\n\n"
            "CHECKLIST ATUAL (%s):\n%s" % (nome, "; ".join(grupos) or GRUPO_NOVO, nome, lista))


def _usos(r: dict) -> list:
    return [b for b in (r or {}).get("content") or [] if b.get("type") == "tool_use" and b.get("name") == "aprender"]


def perguntar(chamar_ia, chave: str, modelo: str, sistema: str, imagens: list) -> list:
    corpo = {"model": modelo, "max_tokens": 16000, "system": sistema, "tools": [FERRAMENTA],
             "tool_choice": {"type": "tool", "name": "aprender"},
             "messages": [{"role": "user", "content": imagens + [{"type": "text", "text": "Despacho acima."}]}]}
    usos = []
    try:
        usos = _usos(chamar_ia(chave, corpo))
    except RuntimeError as e:
        if "HTTP 400" not in str(e):
            raise
    if not usos:     # modelo com raciocínio ligado recusa a ferramenta obrigatória: repete no automático
        usos = _usos(chamar_ia(chave, dict(corpo, max_tokens=32000, tool_choice={"type": "auto"})))
    if not usos:
        raise RuntimeError("a IA não devolveu os itens do despacho")
    return (usos[0].get("input") or {}).get("itens") or []


RE_SENSIVEL = re.compile(r"\b\d{3}\.?\d{3}\.?\d{3}-?\d{2}\b|\b\d{2}\.?\d{3}\.?\d{3}/?\d{4}-?\d{2}\b|\b(QD|QUADRA|LT|LOTE)\s*\d", re.I)


def juntar(e: dict, pref: str, base: list, itens: list, quando: str) -> dict:
    """Aplica a resposta da IA ao estado. Devolve {"novas": [...], "contadas": [...]}."""
    ids_base = {r["id"] for r in base}
    aprendidas = e["regras"].setdefault(pref, [])
    cont = e["contagem"].setdefault(pref, {})
    grupos = {r["grupo"] for r in base}
    novas, contadas = [], []
    todas = base + aprendidas
    for it in itens:
        if str(it.get("tipo") or "").lower() != "projeto":
            continue
        rid = str(it.get("regra") or "").strip().upper()
        nova = it.get("nova") if isinstance(it.get("nova"), dict) else None
        if rid and (rid in ids_base or any(a["id"] == rid for a in aprendidas)):
            cont[rid] = int(cont.get(rid) or 0) + 1
            for a in aprendidas:
                if a["id"] == rid:
                    a["vezes"] = int(a.get("vezes") or 1) + 1
            contadas.append(rid)
            continue
        txt = " ".join(str((nova or {}).get("txt") or "").split())[:600]
        if len(txt) < 20 or RE_SENSIVEL.search(txt):
            continue                       # regra vazia ou com dado do lote: não entra
        parecida = max(todas, key=lambda r: difflib.SequenceMatcher(None, nz(r["txt"]), nz(txt)).ratio(), default=None)
        if parecida and difflib.SequenceMatcher(None, nz(parecida["txt"]), nz(txt)).ratio() >= 0.8:
            cont[parecida["id"]] = int(cont.get(parecida["id"]) or 0) + 1
            contadas.append(parecida["id"])
            continue
        n = 1 + max([int(a["id"].rsplit("-", 1)[1]) for a in aprendidas] or [0])
        grupo = str((nova or {}).get("grupo") or "").strip()
        peso = (nova or {}).get("peso")
        r = {"id": "%s%d" % (PREFIXO[pref], n), "grupo": grupo if grupo in grupos else GRUPO_NOVO,
             "peso": peso if peso in (1, 2, 3) else 2, "txt": txt, "desde": quando, "vezes": 1,
             "pedido": str(it.get("pedido") or "")[:200]}
        aprendidas.append(r)
        todas.append(r)
        cont[r["id"]] = 1
        novas.append(r["id"])
    return {"novas": novas, "contadas": contadas}


# ------------------------------------------------------------------ um pedido / rodada
def imagens_do_pedido(supa, ped: dict) -> list:
    import correcoes_motor as M
    blocos = []
    with tempfile.TemporaryDirectory() as d:
        for a in ped.get("anexos") or []:
            if (a.get("papel") or "despacho") != "despacho" or not a.get("caminho"):
                continue
            arq = pathlib.Path(d) / pathlib.Path(str(a["caminho"])).name
            arq.write_bytes(supa.baixar(a["caminho"]))
            for tipo, b64 in M.imagens_de(arq):
                blocos.append({"type": "image", "source": {"type": "base64", "media_type": tipo, "data": b64}})
    return blocos


def rodada(supa, cfg: dict, log=print, chamar_ia=None, base: dict | None = None, max_pedidos: int = 1) -> dict:
    """Aprende com até max_pedidos pedidos ainda não lidos. Devolve {"lidos", "novas", "mudou"}."""
    import datetime as dt
    import urllib.parse
    if chamar_ia is None:
        import correcoes_motor as M
        chamar_ia = M.chamar_ia
    e = ler_estado()
    desde = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=DIAS_PARA_TRAS)).isoformat(timespec="seconds")
    peds = supa.rest("GET", "correcoes_projeto?select=id,obra,prefeitura,anexos,pedido_em&pedido_em=gt.%s&order=pedido_em.asc"
                     % urllib.parse.quote(desde)) or []
    falta = [p for p in peds if p["id"] not in e["vistos"] and int(e["falhas"].get(p["id"]) or 0) < MAX_FALHAS
             and p.get("prefeitura") in PREFIXO]
    res = {"lidos": 0, "novas": [], "mudou": False, "faltam": len(falta)}
    if not falta:
        return res
    arq_chave = cfg.get("ia_chave_arquivo")
    if not (arq_chave and pathlib.Path(arq_chave).exists()):
        log("[analista] sem a chave de IA (ia_chave_arquivo); não aprendi nada")
        return res
    chave = pathlib.Path(arq_chave).read_text(encoding="utf-8").strip()
    base = base or regras_base()
    modelo = cfg.get("ia_modelo") or "claude-fable-5-2"
    for ped in falta[:max_pedidos]:
        pref = ped["prefeitura"]
        try:
            imgs = imagens_do_pedido(supa, ped)
            if not imgs:
                raise RuntimeError("pedido sem despacho legível")
            itens = perguntar(chamar_ia, chave, modelo, instrucoes(pref, base[pref], e["regras"].get(pref, [])), imgs)
            r = juntar(e, pref, base[pref], itens, time.strftime("%Y-%m-%d"))
            e["vistos"].append(ped["id"])
            e["falhas"].pop(ped["id"], None)
            res["lidos"] += 1
            res["novas"] += r["novas"]
            res["mudou"] = True
            log("[analista] pedido %s (%s): %d item(ns) de projeto, %d regra(s) nova(s) %s, já cobertas: %s" % (
                ped["id"][:8], pref, len([i for i in itens if str(i.get("tipo")).lower() == "projeto"]),
                len(r["novas"]), r["novas"], ", ".join(r["contadas"]) or "-"))
        except Exception as ex:
            e["falhas"][ped["id"]] = int(e["falhas"].get(ped["id"]) or 0) + 1
            log("[analista] pedido %s: FALHOU (%s: %s) — tentativa %d de %d" % (
                ped["id"][:8], type(ex).__name__, str(ex)[:150], e["falhas"][ped["id"]], MAX_FALHAS))
    e["atualizado_em"] = time.strftime("%Y-%m-%dT%H:%M:%S")
    gravar_estado(e)
    return res


def escrever_dist(e: dict | None = None) -> pathlib.Path:
    arq = RAIZ / ARQ_DIST
    arq.parent.mkdir(parents=True, exist_ok=True)
    arq.write_text(json.dumps(publico(e or ler_estado()), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    return arq


def main(argv=None) -> int:
    import argparse
    ap = argparse.ArgumentParser(description="Memória do Analista de Projetos alimentada pelas correções")
    ap.add_argument("--ver", action="store_true")
    a = ap.parse_args(argv)
    if a.ver:
        print(json.dumps(publico(ler_estado()), ensure_ascii=False, indent=1))
        return 0
    sys.path.insert(0, str(AQUI))
    import robo_correcoes as C
    cfg = C.ler_config()
    r = rodada(C.Supa(cfg["_supa_url"], cfg["_supa_key"]), cfg, max_pedidos=50)
    print("lidos %d, regras novas %s, faltam %d" % (r["lidos"], r["novas"], r["faltam"] - r["lidos"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
