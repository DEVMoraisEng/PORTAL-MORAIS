# -*- coding: utf-8 -*-
"""CONTAS DO ANALISTA (ferramenta `calcular`): cópia fiel de contas(p, n) da página analista-projetos.html.

A conta fica no código, nunca "de cabeça" do modelo. Mudou uma conta na página? Mude aqui também — o teste
tests/test_agente_morais.py confere os casos principais nos dois lados (mesmos números, mesmo veredito)."""
from __future__ import annotations

import math
import re


def num(v):
    """numBR da página: aceita 1.234,56 · 1234.56 · '3,00 m' · número."""
    if v is None or isinstance(v, bool):
        return None
    if isinstance(v, (int, float)):
        return float(v) if math.isfinite(v) else None
    s = str(v)
    if "," in s:
        s = s.replace(".", "").replace(",", ".", 1)
    m = re.search(r"-?\d+(\.\d+)?", s)
    return float(m.group(0)) if m else None


def fmt(n, d: int = 2) -> str:
    if n is None:
        return "não lido"
    s = "{:,.{d}f}".format(n, d=d)
    return s.replace(",", "§").replace(".", ",").replace("§", ".")


def _lista(a):
    return [x for x in (num(y) for y in (a or [])) if x is not None]


def _soma(a):
    v = _lista(a)
    return round(sum(v) * 100) / 100 if v else None


def contas(p: str, n: dict | None) -> list[dict]:
    L: list[dict] = []
    if not n:
        return L

    def add(nome, lido, regra, ok, id_):
        L.append({"nome": nome, "lido": lido, "regra": regra, "ok": ok, "id": id_})

    E = 1e-9
    if p == "EXE":
        def par(nome, tem, tot, id_):
            a, b = num(tem), num(tot)
            if a is not None and b is not None and b > 0:
                add(nome, "%s de %s" % (fmt(a, 0), fmt(b, 0)) + (" (nenhuma lida — confira se ficou ilegível)" if a == 0 else ""),
                    "todos", None if a == 0 else a >= b, id_)
        par("Banheiros com bancada cotada", n.get("banheiros_com_bancada_cotada"), n.get("banheiros_total"), "E-BAN-1")
        par("Banheiros com bacia cotada", n.get("banheiros_com_bacia_cotada"), n.get("banheiros_total"), "E-BAN-2")
        par("Banheiros com box cotado", n.get("banheiros_com_box_cotado"), n.get("banheiros_total"), "E-BAN-3")
        par("Fossas cotadas", n.get("fossas_cotadas"), n.get("fossas_desenhadas"), "E-FOS-1")
        par("Sumidouros cotados", n.get("sumidouros_cotados"), n.get("sumidouros_desenhados"), "E-FOS-1")
        return L

    lote = num(n.get("area_lote"))
    if p == "GYN":
        pg0, pc0 = _soma(n.get("parcelas_grama_m2")), _soma(n.get("parcelas_concregrama_m2"))
        g = pg0 if pg0 is not None else num(n.get("permeavel_grama"))
        c = (pc0 if pc0 is not None else num(n.get("concregrama"))) or 0
        if pg0 is not None:
            add("Grama cotada em planta", "%s = %s m²" % (" + ".join(fmt(x) for x in _lista(n.get("parcelas_grama_m2"))), fmt(pg0)),
                "soma das parcelas", None, "G-PER-2")
        if pc0 is not None:
            add("Concregrama cotado em planta", "%s = %s m²" % (" + ".join(fmt(x) for x in _lista(n.get("parcelas_concregrama_m2"))), fmt(pc0)),
                "soma das parcelas", None, "G-PER-4")
        ccar = num(n.get("concregrama_no_carimbo"))
        if c > 0:
            add("Concregrama no carimbo", "não informado" if ccar is None else "%s m²" % fmt(ccar),
                "cobertura vegetal não permeável = %s m²" % fmt(c), ccar is not None and abs(ccar - c) <= 0.011, "G-CAR-4")
        ud, uc = num(n.get("unidades_desenhadas")), num(n.get("unidades_no_carimbo"))
        if ud is not None and uc is not None:
            add("Unidades: desenho × carimbo", "%s desenhadas · %s no carimbo" % (fmt(ud, 0), fmt(uc, 0)), "valores iguais", ud == uc, "G-CAR-2")
        cl, ncx = num(n.get("caixas_locadas_em_planta")), num(n.get("n_caixas"))
        if cl is not None and ncx is not None:
            add("Caixas de recarga: planta × memorial", "%s em planta · %s no memorial" % (fmt(cl, 0), fmt(ncx, 0)), "valores iguais", cl == ncx, "G-REC-3")
        if lote and g is not None:
            pg, pc = g / lote * 100, min(c / lote * 100, 5)
            tot = pg + pc
            add("Índice paisagístico", "%s m² grama%s = %s%% de %s m²" % (
                fmt(g), (" + %s m² concregrama (conta %s%%)" % (fmt(c), fmt(pc, 1))) if c else "", fmt(tot, 1), fmt(lote)),
                "mínimo 15%% = %s m²" % fmt(lote * .15), tot >= 15 - E, "G-PER-1")
            imp = lote - g
            vn, vu = imp / 200, num(n.get("volume_caixa_utilizado"))
            add("Área impermeabilizada", "%s − %s = %s m²" % (fmt(lote), fmt(g), fmt(imp)), "lote − grama (concregrama não desconta)", None, "G-REC-1")
            vm = num(n.get("volume_caixa_necessario_memorial"))
            if vm is not None:
                add("Volume necessário no memorial", "%s m³" % fmt(vm), "%s ÷ 200 = %s m³" % (fmt(imp), fmt(vn)), abs(vm - vn) <= 0.011, "G-REC-1")
            add("Volume da caixa de recarga", "não lido" if vu is None else "%s m³" % fmt(vu), "mínimo %s m³" % fmt(vn),
                None if vu is None else vu >= vn - 0.005, "G-REC-1")
        sp = pg0 if pg0 is not None else num(n.get("permeavel_soma_planta"))
        pc2, pq = num(n.get("permeavel_no_carimbo")), num(n.get("permeavel_no_quadro"))
        vs = [x for x in (("planta", sp), ("carimbo", pc2), ("quadro", pq)) if x[1] is not None]
        if len(vs) >= 2:
            add("Área permeável entre peças", " · ".join("%s %s" % (k, fmt(v)) for k, v in vs), "valores iguais",
                all(abs(v - vs[0][1]) <= 0.011 for _, v in vs), "G-PER-2")
        for i, r in enumerate(_lista(n.get("rebaixos_m"))):
            add("Rebaixo de meio-fio %d" % (i + 1), "%s m" % fmt(r), "entre 3,00 e 3,50 m, sem abas", 3 - E <= r <= 3.5 + E, "G-CAL-2")
        for i, f in enumerate(_lista(n.get("fracoes_m2"))):
            add("Fração ideal %d" % (i + 1), "%s m²" % fmt(f), "mínimo 90,00 m²", f >= 90 - E, "G-QUA-1")
        acs = []
        for a in n.get("acessos_faixas_m") or []:
            v = [num(x) for x in (a if isinstance(a, list) else [])]
            if len(v) == 3 and all(x is not None for x in v):
                acs.append(v)
        if not acs:
            fg, fr = num(n.get("faixa_grama_acesso_m")), num(n.get("faixa_rolagem_m"))
            if fg is not None and fr is not None:
                acs = [[fr, fg, fr]]
        for i, (r1, gr, r2) in enumerate(acs):
            tot = round((r1 + gr + r2) * 100) / 100
            q = " · casa %d" % (i + 1) if len(acs) > 1 else ""
            add("Largura do acesso em faixas%s" % q, "%s + %s + %s = %s m" % (fmt(r1), fmt(gr), fmt(r2), fmt(tot)),
                "rolagem + grama + rolagem ≥ 2,40 m", tot >= 2.4 - E, "G-ACE-1")
            if gr > 1 + E:
                add("Faixa de grama do acesso%s" % q, "%s m" % fmt(gr), "máximo 1,00 m", False, "G-ACE-1")
            if min(r1, r2) < .5 - E:
                add("Faixa de rolagem%s" % q, "%s m" % fmt(min(r1, r2)), "mínimo 0,50 m cada", False, "G-ACE-1")
        vg = _lista(n.get("vagas_comp_m"))
        for i, v in enumerate(vg):
            add("Comprimento da vaga%s" % (" · casa %d" % (i + 1) if len(vg) > 1 else ""), "%s m" % fmt(v), "mínimo 5,00 m (vaga M)", v >= 5 - E, "G-ACE-2")
        ipm, aim = num(n.get("indice_paisagistico_memorial")), num(n.get("area_impermeabilizada_memorial"))
        if ipm is not None and g is not None:
            add("Memorial: índice paisagístico", "%s m²" % fmt(ipm), "soma da grama em planta = %s m²" % fmt(g), abs(ipm - g) <= 0.011, "G-REC-0")
        if aim is not None and lote and g is not None:
            add("Memorial: área impermeabilizada", "%s m²" % fmt(aim), "%s − %s = %s m²" % (fmt(lote), fmt(g), fmt(lote - g)),
                abs(aim - (lote - g)) <= 0.011, "G-REC-0")
        if pq is not None and g is not None:
            add("Quadro: área permeável", "%s m²" % fmt(pq), "soma da grama em planta = %s m²" % fmt(g), abs(pq - g) <= 0.011, "G-PER-2")
        ab, ah, vu1 = num(n.get("area_base_caixa")), num(n.get("altura_caixa")), num(n.get("volume_unitario_caixa"))
        nc, vtot = num(n.get("n_caixas")), num(n.get("volume_caixa_utilizado"))
        if ab is not None and ah is not None and vu1 is not None:
            add("Memorial: volume unitário", "%s m³" % fmt(vu1), "%s x %s = %s m³" % (fmt(ab), fmt(ah), fmt(ab * ah)), abs(vu1 - ab * ah) <= 0.011, "G-REC-0")
        if vu1 is not None and nc and vtot is not None:
            add("Memorial: volume total", "%s m³" % fmt(vtot), "%s x %s = %s m³" % (fmt(vu1), fmt(nc, 0), fmt(vu1 * nc)), abs(vtot - vu1 * nc) <= 0.011, "G-REC-0")
        rf = num(n.get("recuo_frontal_m"))
        if rf is not None:
            add("Recuo frontal", "%s m" % fmt(rf), "mínimo 5,00 m", rf >= 5 - E, "G-LOC-1")
        ad = num(n.get("altura_na_divisa_m"))
        if ad is not None:
            add("Altura na divisa", "%s m" % fmt(ad), "máximo 7,50 m", ad <= 7.5 + E, "G-LOC-5")
        nl, ns, lc = num(n.get("nivel_calcada_lote")), num(n.get("nivel_calcada_sarjeta")), num(n.get("largura_calcada_m"))
        if nl is not None and ns is not None and lc:
            i = abs(nl - ns) / lc * 100
            add("Inclinação transversal da calçada", "(%s − %s) ÷ %s = %s%%" % (fmt(nl), fmt(ns), fmt(lc), fmt(i, 1)), "máximo 3%", i <= 3 + E, "G-CAL-3")
        return L

    # Senador Canedo
    pp0 = _soma(n.get("parcelas_permeavel_m2"))
    pm = pp0 if pp0 is not None else num(n.get("permeavel_m2"))
    ex = num(n.get("permeavel_exigido_pct")) or 15
    alc = num(n.get("area_lote_no_carimbo"))
    if lote and alc is not None:
        add("Área do terreno: situação × carimbo", "%s · %s m²" % (fmt(lote), fmt(alc)), "valores iguais", abs(lote - alc) <= 0.011, "C-CAR-4")
    hd, hm = num(n.get("altura_caixa_detalhe")), num(n.get("altura_caixa_memorial"))
    if hd is not None and hm is not None:
        add("Altura da caixa: detalhe × memorial", "%s · %s m" % (fmt(hd), fmt(hm)), "valores iguais", abs(hd - hm) <= 0.011, "C-REC-2")
    mu = num(n.get("altura_muro_frontal_m"))
    if mu is not None:
        add("Muro na fachada frontal", "%s m" % fmt(mu), "máximo 2,50 m", mu <= 2.5 + E, "C-FAC-2")
    epd = num(n.get("espessura_parede_divisa_cm"))
    if epd is not None:
        add("Parede na divisa", "%s cm" % fmt(epd, 0), "21 cm", epd >= 21 - E, "C-PB-4")
    if lote and pm is not None:
        add("Área permeável", "%s m² = %s%% de %s m²" % (fmt(pm), fmt(pm / lote * 100, 1), fmt(lote)),
            "mínimo %s%% = %s m²" % (fmt(ex, 0), fmt(lote * ex / 100)), pm / lote * 100 >= ex - E, "C-IMP-1")
    pq = num(n.get("permeavel_no_quadro"))
    if pm is not None and pq is not None:
        add("Permeável: implantação × quadro", "%s · %s" % (fmt(pm), fmt(pq)), "valores iguais", abs(pm - pq) <= 0.011, "C-IMP-1")
    vc = num(n.get("volume_por_caixa"))
    if vc is not None:
        add("Volume por caixa de recarga", "%s m³" % fmt(vc), "mínimo 1,00 m³ por caixa", vc >= 1 - E, "C-REC-2")
    vt = num(n.get("volume_caixa_total"))
    if vt is not None and lote and pm is not None:
        imp = lote - pm
        vn = max(1, imp / 200)
        add("Volume total das caixas", "%s m³" % fmt(vt), "%s m² impermeável → mínimo %s m³" % (fmt(imp), fmt(vn)), vt >= vn - 0.005, "C-REC-2")
    fs, fl = num(n.get("faixa_servico_m")), num(n.get("faixa_livre_m"))
    if fs is not None:
        add("Faixa de serviço da calçada", "%s m" % fmt(fs), "mínimo 0,80 m", fs >= .8 - E, "C-CAL-1")
    if fl is not None:
        add("Faixa livre da calçada", "%s m" % fmt(fl), "mínimo 1,20 m", fl >= 1.2 - E, "C-CAL-1")
    vl, vp = num(n.get("vaga_larg_m")), num(n.get("vaga_comp_m"))
    if vl is not None and vp is not None:
        add("Vaga de garagem", "%s x %s m" % (fmt(min(vl, vp)), fmt(max(vl, vp))), "mínimo 2,50 x 5,00 m",
            min(vl, vp) >= 2.5 - E and max(vl, vp) >= 5 - E, "C-IMP-6")
    md = num(n.get("menor_dim_dormitorio_m"))
    if md is not None:
        add("Menor dimensão de dormitório", "%s m" % fmt(md), "círculo de 2,50 m", md >= 2.5 - E, "C-PB-1")
    sf, ft = num(n.get("soma_cotas_frente_m")), num(n.get("frente_terreno_m"))
    if sf is not None and ft is not None:
        add("Soma das cotas × terreno", "%s · %s m" % (fmt(sf), fmt(ft)), "valores iguais", abs(sf - ft) <= 0.011, "C-IMP-5")
    fr = {"sala": 6, "dormitorio": 6, "escritorio": 6, "cozinha": 8, "banheiro": 8, "outro": 10}
    for a in n.get("ambientes") or []:
        if not isinstance(a, dict):
            continue
        ap, ab = num(a.get("area_piso")), num(a.get("area_aberturas"))
        d = fr.get(str(a.get("tipo") or "").lower(), 10)
        if a.get("nome") and ap and ab is not None:
            add("Iluminação · %s" % a["nome"], "%s m² de vão para %s m² de piso" % (fmt(ab), fmt(ap)),
                "mínimo 1/%d = %s m²" % (d, fmt(ap / d)), ab >= ap / d - 0.005, "C-PB-2")
    return L


def texto(lista: list[dict]) -> str:
    """Resultado legível para o modelo (resposta da ferramenta calcular)."""
    if not lista:
        return "Nenhuma conta possível com esses números (faltam valores lidos)."
    sim = {True: "ATENDE", False: "NÃO ATENDE", None: "base (sem veredito)"}
    return "\n".join("%s [%s]: %s · regra: %s · %s" % (x["nome"], x["id"], x["lido"], x["regra"], sim[x["ok"]]) for x in lista)
