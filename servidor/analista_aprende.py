# -*- coding: utf-8 -*-
"""MEMÓRIA DO ANALISTA DE PROJETOS alimentada pelas correções (03/12/2026, pedido do Morais).

10/12/2026 — Agente de Projetos, FASE 2 (aprender com aprovação): este módulo não escreve mais regra nenhuma.
  - As regras vêm da tabela agente_regra do Supabase (o REGRAS do analista-projetos.html só se o Supabase falhar).
  - Lê o despacho E a observação que a equipe escreveu no pedido ("O que o robô precisa saber").
  - Item já coberto por uma regra → +1 em agente_regra.vezes_vista (função agente_contar) e um precedente.
  - Regra que precisa de ajuste → proposta "editar"; item que nenhuma regra cobre → proposta "nova"
    (função agente_propor, que soma +1 numa proposta igual ainda pendente). Quem aprova é ADM/MASTER na página.
  - _central/analista-regras.json guarda só o que já foi lido (vistos/falhas); dist/analista_regras.json fica vazio.
Texto original (03/12):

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


def regras_banco(supa) -> dict:
    """Regras ativas do Supabase no mesmo formato de regras_base. {} se o Supabase não responder."""
    try:
        lista = supa.rest("GET", "agente_regra?status=eq.ativa&prefeitura=in.(SC,GYN)"
                                 "&select=id,prefeitura,grupo,texto,recorrencia,vezes_vista&order=id") or []
    except Exception:
        return {}
    out: dict = {"SC": [], "GYN": []}
    for r in lista:
        if r.get("prefeitura") in out and r.get("id") and r.get("texto"):
            out[r["prefeitura"]].append({"id": r["id"], "peso": int(r.get("recorrencia") or 2), "grupo": r.get("grupo") or "",
                                         "txt": r["texto"], "vezes": int(r.get("vezes_vista") or 0)})
    return out if out["SC"] and out["GYN"] else {}


def propostas_pendentes(supa) -> dict:
    """{"SC": [{"id","acao","regra_id","txt"}], "GYN": [...]} — para a IA e o servidor não repetirem proposta."""
    out: dict = {"SC": [], "GYN": []}
    try:
        lista = supa.rest("GET", "agente_proposta?situacao=eq.pendente&prefeitura=in.(SC,GYN)"
                                 "&select=id,acao,regra_id,prefeitura,texto_novo&order=id") or []
    except Exception:
        return out
    for r in lista:
        if r.get("prefeitura") in out:
            out[r["prefeitura"]].append({"id": r["id"], "acao": r.get("acao"), "regra_id": r.get("regra_id"),
                                         "txt": r.get("texto_novo") or ""})
    return out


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
    """O que vai para o dist/ (público). Desde a fase 2 (10/12/2026) as regras e as contagens ficam no Supabase
    (agente_regra), aprovadas por ADM/MASTER; este arquivo só avisa isso, sem id de pedido nem obra."""
    return {"ok": True, "regras": {"SC": [], "GYN": []}, "contagem": {"SC": {}, "GYN": {}},
            "aviso": "regras no Supabase (agente_regra), aprovadas na página do Analista"}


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
            "ajuste": {"type": "string", "description": "só quando a regra citada cobre o item mas está INCOMPLETA ou "
                                                        "errada diante do que a prefeitura pediu: o texto inteiro da "
                                                        "regra já corrigido, no mesmo estilo"},
            "nova": {"type": "object", "description": "só quando nenhuma regra cobre um item de projeto",
                     "properties": {"grupo": {"type": "string"}, "peso": {"type": "integer", "enum": [1, 2, 3]},
                                    "txt": {"type": "string"}}},
        },
        "required": ["pedido", "tipo"]}}}, "required": ["itens"]},
}


def instrucoes(pref: str, base: list, pendentes: list, obs: str = "") -> str:
    nome = "Senador Canedo" if pref == "SC" else "Goiânia"
    grupos = sorted({r["grupo"] for r in base if r.get("grupo")})
    lista = "\n".join("%s: %s" % (r["id"], r["txt"]) for r in base)
    novas = [p for p in pendentes if p.get("acao") == "nova" and p.get("txt")]
    extra = ""
    if novas:
        extra += ("\n\nREGRAS NOVAS JÁ PROPOSTAS E AINDA EM APROVAÇÃO (se o item for uma destas, mande 'nova' com o "
                  "MESMO texto, palavra por palavra, para somar +1):\n" + "\n".join("- " + p["txt"] for p in novas))
    if obs:
        extra += ("\n\nOBSERVAÇÃO QUE A EQUIPE ESCREVEU NESTE PEDIDO (trate cada exigência da prefeitura citada aqui "
                  "como mais um item do despacho; ignore o que for só instrução para o robô deste pedido):\n" + obs)
    return ("Você alimenta o checklist do ANALISTA DE PROJETOS da Morais Engenharia, que confere o projeto de aprovação "
            "ANTES de ir para a prefeitura de %s. As imagens são um despacho/parecer de correção que a prefeitura "
            "devolveu. Para CADA item do despacho, na ordem, chame a ferramenta aprender dizendo:\n"
            "- tipo 'documento' para ART/RRT, taxa, assinatura, certidão, procuração, requerimento (sem regra);\n"
            "- tipo 'projeto' e 'regra' = o id do checklist abaixo que JÁ cobre o item (mesmo que com outras palavras);\n"
            "- só se NENHUMA regra cobre o item de projeto: 'nova' com uma regra de conferência no MESMO estilo das de "
            "baixo — uma ou duas frases dizendo o que o analista tem de conferir na prancha, GENÉRICA (vale para qualquer "
            "lote): sem endereço, quadra/lote, nome, CPF/CNPJ, número de processo ou valores específicos deste projeto. "
            "'grupo' é um destes: %s. 'peso' 3 se a prefeitura trava a aprovação por isso, 2 se é comum, 1 se é detalhe.\n"
            "- se uma regra cobre o item mas ficou INCOMPLETA ou errada diante do pedido, mande 'regra' com o id e "
            "'ajuste' com o texto inteiro da regra corrigido (mesmo estilo, genérico).\n"
            "Nada do que você mandar entra direto: vira PROPOSTA para a equipe aprovar.\n\n"
            "CHECKLIST ATUAL (%s):\n%s%s" % (nome, "; ".join(grupos) or GRUPO_NOVO, nome, lista, extra))


def _usos(r: dict) -> list:
    return [b for b in (r or {}).get("content") or [] if b.get("type") == "tool_use" and b.get("name") == "aprender"]


def perguntar(chamar_ia, chave: str, modelo: str, sistema: str, imagens: list) -> list:
    texto = "Despacho acima." if imagens else "Este pedido não tem despacho legível: use só a observação da equipe."
    corpo = {"model": modelo, "max_tokens": 16000, "system": sistema, "tools": [FERRAMENTA],
             "tool_choice": {"type": "tool", "name": "aprender"},
             "messages": [{"role": "user", "content": imagens + [{"type": "text", "text": texto}]}]}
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


def _limpo(txt) -> str:
    return " ".join(str(txt or "").split())[:600]


def _parecida(lista: list, txt: str, minimo: float = 0.8):
    if not lista:
        return None
    melhor = max(lista, key=lambda r: difflib.SequenceMatcher(None, nz(r["txt"]), nz(txt)).ratio())
    return melhor if difflib.SequenceMatcher(None, nz(melhor["txt"]), nz(txt)).ratio() >= minimo else None


def aplicar(supa, pref: str, base: list, pendentes: list, itens: list, ped: dict) -> dict:
    """Leva a resposta da IA para o Supabase: conta regras cobertas, guarda precedentes e cria PROPOSTAS.
    Devolve {"contadas": [...], "propostas": [...], "ignoradas": n}."""
    ids = {r["id"]: r for r in base}
    novas_pend = [p for p in pendentes if p.get("acao") == "nova" and p.get("txt")]
    res = {"contadas": [], "propostas": [], "ignoradas": 0, "aprendidas": []}
    ref = str(ped.get("id") or "")
    obra = str(ped.get("obra_id") or ped.get("obra") or "").strip()

    def propor(acao, regra_id, txt, grupo, peso, item):
        pid = supa.rest("POST", "rpc/agente_propor", {
            "p_acao": acao, "p_regra_id": regra_id, "p_prefeitura": pref, "p_texto": txt, "p_grupo": grupo,
            "p_recorrencia": peso if peso in (1, 2, 3) else None,
            "p_justificativa": "Despacho da prefeitura (pedido de correção de %s): %s" % (
                time.strftime("%d/%m/%Y"), str(item.get("pedido") or "")[:300]),
            "p_origem_tipo": "parecer", "p_origem_ref": ref, "p_texto_origem": str(item.get("pedido") or "")[:500],
            "p_por": "servidor (analista_aprende)"})
        res["propostas"].append("%s:%s" % (acao, regra_id or pid))
        # 11/12 (aprender sozinho com trava): anota a obra; a mesma proposta em 2 obras diferentes vira regra
        # sozinha (função agente_proposta_obra). Sem a fase 5 no banco, segue só como proposta.
        if obra and isinstance(pid, int):
            try:
                r = supa.rest("POST", "rpc/agente_proposta_obra", {"p_id": pid, "p_obra": obra, "p_minimo": 2}) or {}
                if isinstance(r, dict) and r.get("aprovada"):
                    res["aprendidas"].append("%s:%s" % (acao, r.get("regra") or regra_id or pid))
            except Exception:
                pass
        return pid

    def precedente(item, regra_id):
        supa.rest("POST", "agente_precedente", {
            "prefeitura": pref, "pedido_id": ref, "texto": str(item.get("pedido") or "")[:1000] or "(sem texto)",
            "tipo": "projeto", "regra_id": regra_id}, prefer="return=minimal")

    for it in itens:
        if str(it.get("tipo") or "").lower() != "projeto":
            continue
        rid = str(it.get("regra") or "").strip().upper()
        nova = it.get("nova") if isinstance(it.get("nova"), dict) else None
        if rid in ids:
            supa.rest("POST", "rpc/agente_contar", {"p_regra_id": rid})
            precedente(it, rid)
            res["contadas"].append(rid)
            ajuste = _limpo(it.get("ajuste"))
            if len(ajuste) >= 20 and not RE_SENSIVEL.search(ajuste) and nz(ajuste) != nz(ids[rid]["txt"]):
                propor("editar", rid, ajuste, None, None, it)
            continue
        txt = _limpo((nova or {}).get("txt"))
        if len(txt) < 20 or RE_SENSIVEL.search(txt):
            res["ignoradas"] += 1                  # regra vazia ou com dado do lote: não vira proposta
            continue
        igual = _parecida(base, txt)
        if igual:                                  # a IA escreveu de novo uma regra que já existe
            supa.rest("POST", "rpc/agente_contar", {"p_regra_id": igual["id"]})
            precedente(it, igual["id"])
            res["contadas"].append(igual["id"])
            continue
        pend = _parecida(novas_pend, txt)
        if pend:
            txt = pend["txt"]                      # mesmo texto da pendente: a função soma +1 nela
        precedente(it, None)
        grupo = str((nova or {}).get("grupo") or "").strip()
        grupos = {r["grupo"] for r in base}
        propor("nova", None, txt, grupo if grupo in grupos else GRUPO_NOVO, (nova or {}).get("peso"), it)
        if not pend:
            novas_pend.append({"acao": "nova", "txt": txt})
    return res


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
    """Aprende com até max_pedidos pedidos ainda não lidos. Devolve {"lidos", "novas", "mudou"}.
    "novas" = propostas criadas ou somadas; "mudou" fica False: nada mais é publicado no dist/ (fase 2)."""
    import datetime as dt
    import urllib.parse
    if chamar_ia is None:
        import correcoes_motor as M
        chamar_ia = M.chamar_ia
    e = ler_estado()
    desde = (dt.datetime.now(dt.timezone.utc) - dt.timedelta(days=DIAS_PARA_TRAS)).isoformat(timespec="seconds")
    peds = supa.rest("GET", "correcoes_projeto?select=id,obra,obra_id,prefeitura,anexos,obs,pedido_em&pedido_em=gt.%s&order=pedido_em.asc"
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
    if base is None:
        base = regras_banco(supa)
        if not base:
            log("[analista] Supabase sem as regras (agente_regra): usei as do analista-projetos.html")
            base = regras_base()
    pendentes = propostas_pendentes(supa)
    import correcoes_motor as M
    modelo = M.modelo_ia(cfg)
    for ped in falta[:max_pedidos]:
        pref = ped["prefeitura"]
        try:
            imgs = imagens_do_pedido(supa, ped)
            obs = " ".join(str(ped.get("obs") or "").split())[:3000]
            if not imgs and not obs:
                raise RuntimeError("pedido sem despacho legível e sem observação")
            itens = perguntar(chamar_ia, chave, modelo, instrucoes(pref, base[pref], pendentes.get(pref, []), obs), imgs)
            r = aplicar(supa, pref, base[pref], pendentes.setdefault(pref, []), itens, ped)
            e["vistos"].append(ped["id"])
            e["falhas"].pop(ped["id"], None)
            res["lidos"] += 1
            res["novas"] += r["propostas"]
            res.setdefault("aprendidas", []).extend(r.get("aprendidas") or [])
            log("[analista] pedido %s (%s): %d item(ns) de projeto, propostas %s, já cobertas: %s%s%s" % (
                ped["id"][:8], pref, len([i for i in itens if str(i.get("tipo")).lower() == "projeto"]),
                r["propostas"] or "-", ", ".join(r["contadas"]) or "-",
                ", virou regra sozinho (2 obras): %s" % r["aprendidas"] if r.get("aprendidas") else "",
                ", %d ignorada(s) (texto curto ou com dado do lote)" % r["ignoradas"] if r["ignoradas"] else ""))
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
    ap = argparse.ArgumentParser(description="Memória do Analista de Projetos: propõe regras a partir das correções")
    ap.add_argument("--ver", action="store_true")
    a = ap.parse_args(argv)
    if a.ver:
        print(json.dumps(publico(ler_estado()), ensure_ascii=False, indent=1))
        return 0
    sys.path.insert(0, str(AQUI))
    import robo_correcoes as C
    cfg = C.ler_config()
    r = rodada(C.Supa(cfg["_supa_url"], cfg["_supa_key"]), cfg, max_pedidos=50)
    print("lidos %d, propostas %s, faltam %d" % (r["lidos"], r["novas"], r["faltam"] - r["lidos"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
