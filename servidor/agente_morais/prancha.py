# -*- coding: utf-8 -*-
"""PRANCHA: abre o PDF no servidor (PyMuPDF), corta em recortes e amplia sob demanda (ferramenta ver_prancha).

Mesmo corte da página (analista-projetos.html, renderPagina): visão geral até 1280 px + recortes de no máximo
1024 x 768 com 7% de sobra, no máximo 48 por folha, pulando os recortes em branco. A diferença: aqui o laudo
também pode pedir de novo qualquer pedaço da folha, em resolução maior (ver_prancha)."""
from __future__ import annotations

import re
import unicodedata

REC_L, REC_A, REC_SOBRA, REC_MAX = 1024, 768, 0.07, 48
LADO_ZOOM = 1568           # o Claude reduz imagens maiores que isso; o zoom renderiza já nesse tamanho
DPI_ZOOM_MAX = 600


def _fitz():
    try:
        import pymupdf as fitz          # nome atual do PyMuPDF ("fitz" vai sair)
    except ImportError:
        import fitz
    return fitz


def abrir(pdf: bytes):
    return _fitz().open(stream=pdf, filetype="pdf")


def _jpeg(pix, qualidade: int = 86) -> bytes:
    try:
        return pix.tobytes("jpeg", jpg_quality=qualidade)
    except TypeError:                     # PyMuPDF antigo
        return pix.tobytes("jpeg")


def _vazio(pix) -> bool:
    """Recorte quase todo branco (mesmo critério da página: menos de 6 pontos escuros numa miniatura 40 x 28)."""
    fitz = _fitz()
    try:
        mini = fitz.Pixmap(pix, 0) if pix.alpha else pix
        k = max(1, int(max(mini.width / 40, mini.height / 28)))
        mini = fitz.Pixmap(mini, mini.width // k or 1, mini.height // k or 1, None)
    except Exception:
        return False
    s, n, esc = mini.samples, mini.n, 0
    for i in range(0, len(s) - n + 1, n):
        if sum(s[i:i + 3]) < 690:
            esc += 1
            if esc >= 6:
                return False
    return True


def grade(larg_pt: float, alt_pt: float, dpi: int) -> tuple[float, int, int]:
    """Escala, colunas e linhas da grade — igual à página (reduz a escala se passar de 9000 px ou 48 recortes)."""
    scale = dpi / 72.0

    def g(s):
        return (int(-(-larg_pt * s // (REC_L / (1 + 2 * REC_SOBRA)))), int(-(-alt_pt * s // (REC_A / (1 + 2 * REC_SOBRA)))))
    while max(larg_pt, alt_pt) * scale > 9000 or g(scale)[0] * g(scale)[1] > REC_MAX:
        scale *= 0.93
    c, l = g(scale)
    return scale, max(1, c), max(1, l)


def recortes(doc, n: int, dpi: int = 150) -> dict:
    """Página n (1, 2, ...) → {"imgs": [{"rot", "jpeg", "geral"}], "grade": (C, L), "dpi": dpi_real, "texto": str}."""
    fitz = _fitz()
    pg = doc[n - 1]
    r = pg.rect
    scale, C, L = grade(r.width, r.height, dpi)
    W, H = round(r.width * scale), round(r.height * scale)      # tamanho da folha inteira em pixels (sem renderizar)
    imgs = []
    k = min(1.0, 1280.0 / max(W, H))
    geral = pg.get_pixmap(matrix=fitz.Matrix(scale * k, scale * k), alpha=False)
    imgs.append({"rot": "P%d visão geral da prancha inteira (%d colunas x %d linhas de recortes)" % (n, C, L),
                 "jpeg": _jpeg(geral, 80), "geral": True})
    tw, th = W / C, H / L
    for li in range(L):
        for ci in range(C):
            x = max(0, round(ci * tw - tw * REC_SOBRA))
            y = max(0, round(li * th - th * REC_SOBRA))
            w = min(W - x, round(tw * (1 + 2 * REC_SOBRA)))
            h = min(H - y, round(th * (1 + 2 * REC_SOBRA)))
            clip = fitz.Rect(r.x0 + x / scale, r.y0 + y / scale, r.x0 + (x + w) / scale, r.y0 + (y + h) / scale)
            corte = pg.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False)
            if _vazio(corte):
                continue
            imgs.append({"rot": "P%d recorte linha %d/%d, coluna %d/%d" % (n, li + 1, L, ci + 1, C), "jpeg": _jpeg(corte)})
    texto = re.sub(r"\s+", " ", pg.get_text("text") or "").strip()
    return {"imgs": imgs, "grade": (C, L), "dpi": round(scale * 72), "texto": texto}


def ver(doc, n: int, x0: float, y0: float, x1: float, y1: float) -> bytes:
    """Ampliação de um pedaço da página n (frações 0–1 da largura e da altura), renderizada para ~1568 px no
    lado maior — tão nítida quanto o PDF permitir (até 600 dpi)."""
    fitz = _fitz()
    if not 1 <= n <= len(doc):
        raise ValueError("página %d não existe (o PDF tem %d)" % (n, len(doc)))
    x0, x1 = sorted((min(max(float(x0), 0.0), 1.0), min(max(float(x1), 0.0), 1.0)))
    y0, y1 = sorted((min(max(float(y0), 0.0), 1.0), min(max(float(y1), 0.0), 1.0)))
    if x1 - x0 < 0.01 or y1 - y0 < 0.01:
        raise ValueError("pedaço pequeno demais: use pelo menos 0,01 de largura e de altura")
    pg = doc[n - 1]
    r = pg.rect
    clip = fitz.Rect(r.x0 + x0 * r.width, r.y0 + y0 * r.height, r.x0 + x1 * r.width, r.y0 + y1 * r.height)
    scale = min(LADO_ZOOM / max(clip.width, clip.height), DPI_ZOOM_MAX / 72.0)
    pix = pg.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=clip, alpha=False)
    return _jpeg(pix, 88)


def _sem_acento(t: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", t) if unicodedata.category(c) != "Mn")


def detectar(texto: str, nome: str = "") -> dict:
    """Mesmo critério da página (detectarPorTexto): pontos para Senador Canedo e para Goiânia no texto da prancha."""
    t = _sem_acento(("%s %s" % (texto or "", nome or "")).upper())

    def conta(rx):
        return len(re.findall(rx, t))
    sc = conta(r"SENADOR\s+CANEDO") * 3 + conta(r"\bCANEDO\b") + conta(r"LEI\s*(MUNICIPAL\s*)?(N[ºO.]*\s*)?123/(19)?90") * 2 \
        + conta(r"1043/(20)?11") * 2 + conta(r"1377/(20)?08") * 2
    gyn = conta(r"\bGOIANIA\b") * 2 + conta(r"349/2022") * 2 + conta(r"364/2023") * 2 + conta(r"324/2019") * 2 \
        + conta(r"ALVARA\s+FACIL") * 3 + conta(r"171/2008") * 2
    if sc >= 3 and sc >= gyn * 2:
        return {"p": "SC", "sc": sc, "gyn": gyn}
    if gyn >= 3 and gyn >= sc * 2:
        return {"p": "GYN", "sc": sc, "gyn": gyn}
    return {"p": None, "sc": sc, "gyn": gyn}


def b64(jpeg: bytes) -> str:
    import base64
    return base64.b64encode(jpeg).decode("ascii")


