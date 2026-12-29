# -*- coding: utf-8 -*-
"""ROTINAS PRONTAS do robô de correções (01/12/2026).

Nascidas da correção feita à mão no servidor em 01/12/2026 (RR 03 QD 03 LT 05, parecer de Senador Canedo), pelo
mesmo caminho do robô: Revit aberto com /nosplash, modelo aberto pela rota /abrir, folha "ARQUITETÔNICO
RESIDENCIAL", correção pela rota /exec, conferência pela rota /imagem, /salvar e /pdf.

Regra nova: a IA do robô NÃO escreve código para o Revit. Ela só lê o despacho e escolhe, para cada item, uma
rotina deste catálogo (com os parâmetros) — ou diz que o item não é de projeto, ou que não há rotina. Quem mexe no
modelo é o código abaixo, sempre igual, testado.

Cada rotina:
  - recebe parâmetros simples (números/textos) e o id da folha de aprovação;
  - roda UM código IronPython pela rota /exec, numa Transaction (se algo não fecha, desfaz tudo daquele item);
  - CONFERE relendo o modelo (texto/cota/posição) e testando colisão de anotação; devolve o resultado numa linha
    "##RES## {json}";
  - o motor exporta a imagem das vistas mexidas para a pasta de saída (evidência no relatório).
"""
from __future__ import annotations

import base64
import json
import math
import pathlib
import re
import unicodedata

MARCA = "##RES##"

# --------------------------------------------------------------------------------------------- catálogo
CATALOGO = {
    "caixa_recarga_volume": {
        "quando": "Senador Canedo: caixa de recarga — compatibilizar a altura entre detalhamento e memorial de "
                  "cálculo, ou o memorial não atinge o volume mínimo (1,00 m³ por caixa), ou apresentar a memória de "
                  "cálculo do volume por fração / por caixa.",
        "params": {"diametro": "diâmetro da manilha em metros (padrão 0,80)",
                   "altura": "altura em metros — SÓ se a equipe informou; senão o robô calcula e o item sai CONFERIR",
                   "volume_min": "volume mínimo por caixa em m³ (padrão 1,00)"},
    },
    "seta_inclinacao_calcada": {
        "quando": "Apresentar o sentido da inclinação transversal da calçada pública.",
        "params": {"inclinacao": "ex.: \"3%\" (padrão: o I: X% da nota da calçada, senão 3%)"},
    },
    "piso_tatil_centro": {
        "quando": "Calçada: centralizar o piso tátil na faixa livre / corrigir as cotas das faixas da calçada "
                  "(faixa de acesso junto ao lote, faixa livre com o tátil no meio, faixa de serviço com grama + meio-fio).",
        "params": {"acesso": "largura da faixa de acesso em m (padrão 0,80)",
                   "servico": "faixa de serviço em m, grama + meio-fio (padrão 0,80)"},
    },
    "fachada_lateral_aprovacao": {
        "quando": "Fachada lateral errada: cortando ambientes, mostrando parede cega/divisa, ou com itens pós habite-se "
                  "(telhado sobre área aprovada descoberta, madeiramento, painéis, calhas, muro acima de 2,30 m). "
                  "Refaz a lateral de fora, olhando o lado com janelas.",
        "params": {},
    },
    "texto_corte_cobertura": {
        "quando": "Texto de cobertura nos cortes: o despacho fala em laje x telha, \"acabamento tipo laje\", acabamento "
                  "da cobertura no corte. Regra do Morais: onde é telhado o texto indica o telhado e o tipo "
                  "(\"TELHA FIBROCIMENTO\"); onde é laje, um texto \"LAJE\" na laje — nunca \"TELHA + LAJE\" junto.",
        "params": {},
    },
    "elementos_cobertura_cortes": {
        "quando": "Indicar nos cortes os ELEMENTOS da cobertura: laje, rufos, calhas, tipo de telhado/telha e inclinação "
                  "do telhado (ex.: \"indicar os elementos de cobertura nos cortes (laje, rufos, calhas, tipo de telhado, "
                  "inclinação)\"). Faz também o da texto_corte_cobertura (telha certa, LAJE na laje) e escreve o que falta: "
                  "TELHA … - INCLINAÇÃO X% em cima do telhado, CALHA junto da calha, RUFO onde o telhado encosta na parede.",
        "params": {},
    },
    "cota_altura_total_cortes": {
        "quando": "Apresentar/indicar a cota de ALTURA TOTAL da edificação nos cortes (do chão ao ponto mais alto).",
        "params": {},
    },
    "cota_recuo_frontal": {
        "quando": "Apresentar/indicar a cota do RECUO FRONTAL (da divisa/limite da frente do terreno até a casa), "
                  "pedida na planta baixa, na implantação ou na fachada frontal — a cota vai na planta baixa.",
        "params": {},
    },
    "corte_area_descoberta": {
        "quando": "Corte mostra cobertura/laje sobre ambiente que é descoberto na planta (ex.: garagem no corte AA).",
        "params": {"corte": "letra do corte (ex.: \"A\" para CORTE A-A)", "ambiente": "nome do ambiente (ex.: \"GARAGEM\")"},
    },
    "quarto_empregada": {
        "quando": "Senador Canedo: \"rever a dimensão do ambiente Quarto 01\" (o círculo de 2,50 m não cabe). Regra do "
                  "Morais: NÃO mexe em parede — o Quarto 01 vira QUARTO DE EMPREGADA e os outros quartos sobem um "
                  "número (Quarto 02 vira QUARTO 01…), em todas as casas do projeto.",
        "params": {},
    },
    "trocar_texto": {
        "quando": "Texto ERRADO que a prefeitura aponta e que basta trocar por outro, sem desenhar nada: erro de grafia "
                  "ou digitação (C-TXT-1/G-TXT-1, ex.: 'HABITAÇAO' -> 'HABITAÇÃO'), tipologia escrita errado (C-CAR-5/"
                  "G-CAR-2), título do carimbo (C-CAR-3: 'ARQUITETURA - APROVAÇÃO'), lei antiga nas notas ou no memorial "
                  "(G-CAR-1/G-REC-2/G-CAL-1: 'LC 171/2008' -> 'LC 349/2022', 'ART 128' -> 'ART. 300'), nomenclatura "
                  "(G-PER-3: 'COBERTURA VEGETAL IMPERMEÁVEL' -> 'COBERTURA VEGETAL NÃO PERMEÁVEL'). Use SÓ quando o "
                  "despacho (ou a equipe) diz qual é o texto errado; texto que FALTA (nota nova) não é esta rotina.",
        "params": {"trocas": "lista de {\"de\": texto errado como está no projeto, \"para\": texto certo} — até 6"},
    },
    "data_prancha": {
        "quando": "Data da prancha/carimbo desatualizada ou anterior ao último parecer (C-CAR-6, G-CAR-7): põe a data "
                  "de hoje no campo de data da folha de aprovação, no mesmo formato que já está lá.",
        "params": {},
    },
    "representante_legal_carimbo": {
        "quando": "Proprietário é empresa: indicar no carimbo, abaixo do proprietário, o nome e o CPF do responsável/"
                  "representante legal (sócio que assina pela empresa), ou trocar o sócio/representante errado que já "
                  "está no carimbo (ex.: \"no carimbo foi indicado Fulano como sócio, rever\"). O robô busca no cadastro de proprietários do "
                  "portal (Notion); não peça nome nem CPF.",
        "params": {},
    },
    "vaga_projecao": {
        "quando": "Projeção da vaga / garagem com tamanho errado ou diferente entre as casas (ex.: \"indicar projeção da "
                  "garagem com 2,50x5,00\", \"casa 01 continua com 4,80\"): acerta o retângulo tracejado da vaga na planta.",
        "params": {"largura": "largura da vaga em m (padrão 2,50)", "comprimento": "comprimento em m (padrão 5,00)"},
    },
    "indicar_fachadas_cortes": {"quando": "Planta baixa (ou cobertura) sem a indicação da localização e do sentido das FACHADAS e/ou das linhas de CORTE (C-PB-6; ex.: \"identificar a localização e o sentido de visualização das fachadas representadas\", \"indicar as vistas das fachadas e os cortes na planta\"): mostra na planta as marcas das fachadas e cortes da prancha. Se o despacho fala só da planta baixa, so_planta_baixa=true.", "params": {"so_planta_baixa": "true/false"}},
    "largura_calcada_situacao": {"quando": "Planta de SITUAÇÃO sem a cota da largura da calçada (C-SIT-3; ex.: \"indicar, por cota dimensional, a largura da calçada\"); se pedir também a caixa de rua / largura da rua, caixa_rua=true.", "params": {"caixa_rua": "true/false"}},
    "numero_prancha": {"quando": "Numeração da prancha/folha no carimbo (C-CAR-3; ex.: \"informar a numeração da prancha\", \"indicar a página do projeto\"). Projeto de uma folha só vira FOLHA ÚNICA; com várias, NN/TT.", "params": {}},
    "volume_fachada_frontal": {
        "quando": "FACHADA FRONTAL incompatível/diferente da planta baixa (ex.: \"fachada frontal: revisar a "
                  "representação, incompatível com a planta baixa\"), ou volume representado na FACHADA FRONTAL que "
                  "não aparece nas plantas (ex.: \"verificar volume "
                  "representado na fachada frontal que não foi demonstrado nas plantas (volume na lateral do recuo)\"): "
                  "regra do Morais: é SEMPRE a parede alta por cima da garagem — oculta na fachada frontal essa parede, ao "
                  "lado do volume mais alto da casa.",
        "params": {},
    },
    "medidas_terreno_certidao": {
        "quando": "Medidas e/ou área do TERRENO (lote) erradas, divergentes ou a apresentar de acordo com o documento do "
                  "imóvel, na planta de situação (ex.: \"rever medidas e área do terreno descritos na planta de situação\", "
                  "\"apresentar medidas do terreno de acordo com o documento do imóvel\"). Os valores vêm SÓ da "
                  "ESCRITURA/MATRÍCULA/CERTIDÃO anexada (bloco ESCRITURA/MATRÍCULA) — nunca do despacho. Sem esse anexo, "
                  "use a rotina mesmo assim, sem parâmetros (o robô pede a certidão).",
        "params": {"area": "área total do terreno na certidão, em m² (ex.: \"265,17\")",
                   "frente": "medida da frente na certidão, em m", "fundos": "medida do fundo, em m",
                   "direito": "lado direito, em m", "esquerdo": "lado esquerdo, em m"},
    },
    "area_privativa_fracao": {
        "quando": "Revisar a informação da área privativa / fração de cada unidade (planta baixa, implantação) ou a "
                  "divisa das frações.",
        "params": {},
    },
}

# limites aceitos para parâmetros que vierem da IA (o resto é descartado)
_FAIXAS = {"diametro": (0.4, 1.5), "altura": (0.5, 3.0), "volume_min": (0.5, 3.0), "acesso": (0.5, 1.5),
           "servico": (0.5, 1.5), "largura": (2.0, 3.5), "comprimento": (4.0, 6.0),
           "area": (30.0, 100000.0), "frente": (2.0, 1000.0), "fundos": (2.0, 1000.0), "direito": (2.0, 1000.0),
           "esquerdo": (2.0, 1000.0)}


def num(v) -> float | None:
    """'0,80' / '0.80 m' / 0.8 -> 0.8"""
    if isinstance(v, (int, float)):
        return float(v)
    m = re.search(r"-?\d+(?:[.,]\d+)?", str(v or ""))
    return float(m.group(0).replace(",", ".")) if m else None


def limpar_params(rotina: str, params: dict | None) -> dict:
    """Só passa parâmetro conhecido e dentro da faixa — o que a IA inventar fora disso cai fora."""
    out = {}
    for k, v in (params or {}).items():
        if k not in CATALOGO.get(rotina, {}).get("params", {}):
            continue
        if k in _FAIXAS:
            x = num(v)
            lo, hi = _FAIXAS[k]
            if x is not None and lo <= x <= hi:
                out[k] = x
        elif k == "trocas":
            trocas = []
            for t in (v if isinstance(v, list) else [])[:6]:
                if not isinstance(t, dict):
                    continue
                de, para = str(t.get("de") or "").strip(), str(t.get("para") or "").strip()
                if len(de) >= 3 and para and de != para and len(de) <= 300 and len(para) <= 300:
                    trocas.append({"de": de, "para": para})
            if trocas:
                out[k] = trocas
        elif k in ("so_planta_baixa", "caixa_rua"):
            out[k] = v if isinstance(v, bool) else str(v).strip().lower() in ("true", "sim", "1", "yes")
        elif k == "inclinacao":
            x = num(v)
            if x is not None and 0 < x <= 10:
                out[k] = ("%g" % x).replace(".", ",") + "%"
        else:
            s = str(v or "").strip()
            if s:
                out[k] = s[:40]
    return out


def br(x: float, casas: int = 2) -> str:
    return ("%.*f" % (casas, x)).replace(".", ",")


# --------------------------------------------------------------------------------------------- cálculos (Python)
def caixa_recarga(diametro: float = 0.80, altura: float | None = None, volume_min: float = 1.00) -> dict:
    """Mesma conta do memorial (pi = 3,14). Sem altura: menor múltiplo de 5 cm que atinge o volume."""
    r = diametro / 2.0
    escolhida = altura is None
    if altura is None:
        altura = math.ceil(round(volume_min / (3.14 * r * r) / 0.05, 6)) * 0.05
    vol = 3.14 * r * r * altura
    return {
        "diametro": diametro, "raio": r, "altura": round(altura, 2), "volume": vol, "escolhida": escolhida,
        "atende": vol >= volume_min - 0.005,
        "cotas": {"diametro": br(diametro), "altura": br(altura)},
        "textos": {
            "necessario": "VOLUME NECESSÁRIO = %sm³ POR CAIXA" % br(volume_min),
            "formula": "%s = 3,14 x %s² x H" % (br(volume_min), br(r)),
            "altura": "H = %sm" % br(altura),
            "total": "VOLUME POR CAIXA = 3,14 x %s² x %s = %sm³" % (br(r), br(altura), br(vol)),
        },
    }


# --------------------------------------------------------------------------------------------- IronPython
# Código que roda DENTRO do Revit (IronPython do pyRevit). Escrito para IronPython 2.7 e 3: sem f-string, print com
# um argumento só. Variáveis prontas da rota /exec: doc, uidoc, DB, SemAvisos e tudo de Autodesk.Revit.DB.
COMUM = r'''
import json, re, math, unicodedata
from System.Collections.Generic import List
FT = 0.3048
M = 1.0 / FT
RES = {"status": "FALHOU", "feito": [], "motivo": "", "avisos": [], "vistas": [], "mudou": False, "diag": []}

def iv(i):
    try:
        return int(i.Value)          # Revit 2025: Int64 do .NET -> int do Python (o json não aceita Int64)
    except Exception:
        return int(i.IntegerValue)

def eid(e):
    return iv(e.Id)

def N(s):
    try:
        s = unicode(s or u"")
    except NameError:
        s = s or u""
    return unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode("ascii").upper()

def js(o):
    """JSON só com ASCII. 01/12: o json do IronPython 2.7 quebra com "²"/acento (UnicodeDecodeError) e com Int64."""
    if o is None:
        return "null"
    if o is True:
        return "true"
    if o is False:
        return "false"
    if isinstance(o, dict):
        return "{" + ", ".join(js(u"%s" % k) + ": " + js(v) for k, v in o.items()) + "}"
    if isinstance(o, (list, tuple, set)):
        return "[" + ", ".join(js(x) for x in o) + "]"
    if isinstance(o, float):
        return repr(o)
    try:
        if not isinstance(o, basestring):
            return str(int(o))
    except NameError:
        if not isinstance(o, str):
            return str(int(o))
    out = []
    for ch in o:
        c = ord(ch)
        if ch == '"' or ch == "\\":
            out.append("\\" + ch)
        elif c < 32 or c > 126:
            out.append("\\u%04x" % c)
        else:
            out.append(ch)
    return '"' + "".join(out) + '"'

def fim():
    print("##RES##" + js(RES))

def limpo(t):
    return (t or u"").replace(u"\r", u" | ").replace(u"\x0b", u" | ").strip(u" |")

class Falha(Exception):
    pass

def transacao(nome, fn):
    t = Transaction(doc, nome)
    op = t.GetFailureHandlingOptions()
    op.SetFailuresPreprocessor(SemAvisos())
    t.SetFailureHandlingOptions(op)
    t.Start()
    try:
        r = fn()
        t.Commit()
        return r
    except Exception:
        t.RollBack()
        raise

FOLHA = doc.GetElement(ElementId(int(PARAMS["folha"])))

def vistas_na_folha():
    out = []
    for vpid in FOLHA.GetAllViewports():
        out.append(doc.GetElement(doc.GetElement(vpid).ViewId))
    return out

def achar_vista(tipos, contem):
    for v in vistas_na_folha():
        if (not tipos or v.ViewType in tipos) and N(contem) in N(v.Name):
            return v
    return None

def textos(v):
    return list(FilteredElementCollector(doc, v.Id).OfClass(TextNote).ToElements())

def caixa(e, v, folga=0.0):
    b = e.get_BoundingBox(v)
    if b is None:
        return None
    return (b.Min.X - folga, b.Min.Y - folga, b.Max.X + folga, b.Max.Y + folga)

def cruza(a, b):
    return a and b and a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

def colisoes(v, cx, ignorar):
    """anotações e linhas de detalhe da vista cuja caixa encosta em cx (pés, coordenadas do modelo)"""
    out = []
    for e in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
        if eid(e) in ignorar or e.Category is None:
            continue
        if not (isinstance(e, (TextNote, Dimension, IndependentTag, CurveElement, FilledRegion)) or
                iv(e.Category.Id) == int(BuiltInCategory.OST_GenericAnnotation)):
            continue
        try:
            if e.IsHidden(v):
                continue
        except Exception:
            pass
        if cruza(caixa(e, v), cx):
            out.append(eid(e))
    return out

def estilo_linha(nome):
    for gs in FilteredElementCollector(doc).OfClass(GraphicsStyle).ToElements():
        try:
            cat = gs.GraphicsStyleCategory
            if cat.Parent is not None and iv(cat.Parent.Id) == int(BuiltInCategory.OST_Lines) and \
               gs.Name == nome and gs.GraphicsStyleType == GraphicsStyleType.Projection:
                return gs
        except Exception:
            pass
    return None

def tipo_texto(nome):
    for tt in FilteredElementCollector(doc).OfClass(TextNoteType).ToElements():
        if Element.Name.GetValue(tt) == nome:
            return tt
    return None

def tipo_opaco(tipo):
    nome = Element.Name.GetValue(tipo)
    if nome.endswith(u" (opaco)"):
        return tipo
    t2 = tipo_texto(nome + u" (opaco)")
    if t2 is None:
        t2 = tipo.Duplicate(nome + u" (opaco)")
        t2.get_Parameter(BuiltInParameter.TEXT_BACKGROUND).Set(0)
    return t2
'''

# ---- 1. caixa de recarga ---------------------------------------------------------------------------------------
CAIXA = r'''
C = PARAMS["calc"]
v = achar_vista([], u"CAIXA DE RECARGA")
ALVO = {}
REGRAS_TXT = [("necessario", r"^VOLUME NECESSARIO\s*="),
              ("formula", r"^[\d\s,.]+=\s*3[,.]14\s*X"),
              ("altura", r"^H\s*="),
              ("total", r"^VOLUME (TOTAL|POR CAIXA)\s*=")]
def fazer():
    if v is None:
        raise Falha(u"não achei a legenda CAIXA DE RECARGA na prancha")
    RES["vistas"].append(eid(v))
    achados = {}
    for t in textos(v):
        s = N(t.Text).strip()
        for chave, rx in REGRAS_TXT:
            if chave not in achados and re.search(rx, s):
                achados[chave] = t
    falta = [k for k, rx in REGRAS_TXT if k not in achados]
    if falta:
        raise Falha(u"no memorial não achei a linha: %s" % u", ".join(falta))
    for chave, rx in REGRAS_TXT:
        t = achados[chave]
        antes = limpo(t.Text)
        # 03/12: o complemento depois da conta (ex.: " (1 CAIXA POR CASA)") é da equipe e fica — na 1ª rodada
        # real o robô tirou esse complemento do RR 03 QD 03 LT 05.
        fins = list(re.finditer(u"\\d+[,.]\\d+\\s*m[\u00b33]?", antes, re.I))
        resto = antes[fins[-1].end():] if fins else u""
        if resto and not re.match(u"^\\s*[(\\-]", resto):
            resto = u""
        alvo = C["textos"][chave] + resto
        ALVO[chave] = alvo
        if antes == alvo:
            continue                      # 03/12: já está certo — não mexe (o robô não salva à toa)
        t.Text = alvo
        RES["feito"].append(u"memorial: '%s' -> '%s'" % (antes, alvo))
    cotas = {}
    for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
        if d.Segments.Size > 0:
            continue
        try:
            dr = d.Curve.Direction
        except Exception:
            continue
        chave = "altura" if abs(dr.Y) > abs(dr.X) else "diametro"
        cotas.setdefault(chave, d)
    falta = [k for k in ("altura", "diametro") if k not in cotas]
    if falta:
        raise Falha(u"no detalhe não achei a cota de: %s" % u", ".join(falta))
    for chave in ("diametro", "altura"):
        d = cotas[chave]
        antigo = d.ValueOverride or u""
        sufixo = u"⁭" if u"⁭" in antigo else u""
        if antigo.replace(u"⁭", u"") == C["cotas"][chave]:
            continue
        d.ValueOverride = C["cotas"][chave] + sufixo
        RES["feito"].append(u"cota %s: '%s' -> '%s'" % (chave, (antigo or d.ValueString).replace(u"⁭", u""), C["cotas"][chave]))
    doc.Regenerate()
    # conferência: relê tudo
    for chave, rx in REGRAS_TXT:
        if limpo(achados[chave].Text) != ALVO[chave]:
            raise Falha(u"conferência: o texto '%s' não ficou como devia" % chave)
    for chave in ("diametro", "altura"):
        if (cotas[chave].ValueOverride or u"").replace(u"⁭", u"") != C["cotas"][chave]:
            raise Falha(u"conferência: a cota %s não ficou como devia" % chave)
try:
    transacao(u"Correção prefeitura - caixa de recarga", fazer)
    RES["mudou"] = bool(RES["feito"])
    if not RES["feito"]:
        RES["feito"].append(u"memorial e cotas já estavam com %s m / %s m" % (C["cotas"]["diametro"], C["cotas"]["altura"]))
    # altura escolhida pelo robô só pede conferência se ele MUDOU algo (se já estava assim, a decisão foi da equipe)
    RES["status"] = "CONFERIR" if C["escolhida"] and RES["mudou"] else "FEITO"
    if C["escolhida"] and RES["mudou"]:
        RES["motivo"] = u"altura %s m escolhida pelo robô para dar o volume mínimo — confirme a decisão de engenharia" % C["cotas"]["altura"]
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 2. seta de inclinação da calçada -----------------------------------------------------------------------------
SETA = r'''
v = achar_vista([ViewType.FloorPlan], u"PLANTA BAIXA")
ESC = (v.Scale if v is not None else 100) / 1000.0 * M      # 1 mm de papel em pés de modelo
def inclinacao():
    if PARAMS.get("inclinacao"):
        return PARAMS["inclinacao"]
    for t in textos(v):
        m = re.search(r"\bI\s*[:=]\s*(\d+(?:[,.]\d+)?)\s*%", N(t.Text))
        if m and "CALCADA" in N(t.Text):
            return m.group(1).replace(".", ",") + "%"
    return "3%"
def fazer():
    if v is None:
        raise Falha(u"não achei a PLANTA BAIXA na prancha")
    RES["vistas"].append(eid(v))
    rebaixos = [t for t in textos(v) if "REBAIXO" in N(t.Text) and "MEIO" in N(t.Text)]
    if not rebaixos:
        raise Falha(u"não achei o texto REBAIXO MEIO FIO na planta para localizar a calçada")
    inc = inclinacao()
    ls = estilo_linha(u"<Linhas m\xe9dias>") or estilo_linha(u"<Linhas finas>")
    cal = [t for t in textos(v) if "CALCADA" in N(t.Text)]
    tt = doc.GetElement(cal[0].GetTypeId()) if cal else doc.GetElement(rebaixos[0].GetTypeId())
    cb = v.CropBox
    centro = cb.Transform.OfPoint((cb.Min + cb.Max) * 0.5)
    existentes = [t for t in textos(v) if N(t.Text).replace(" ", "").startswith("I=")]
    feitas = 0
    for rb in rebaixos:
        b = caixa(rb, v)
        horizontal = abs(rb.BaseDirection.X) >= abs(rb.BaseDirection.Y)
        # eixo da seta: perpendicular ao texto, apontando para longe do lote (para o meio-fio)
        if horizontal:
            sinal = -1 if (b[1] + b[3]) / 2 < centro.Y else 1
        else:
            sinal = -1 if (b[0] + b[2]) / 2 < centro.X else 1
        perto = False
        for t in existentes:
            if abs(t.Coord.X - (b[0] + b[2]) / 2) < 1.5 * M and abs(t.Coord.Y - (b[1] + b[3]) / 2) < 1.5 * M:
                perto = True
        if perto:
            RES["avisos"].append(u"já havia seta de inclinação perto do rebaixo %d" % eid(rb))
            feitas += 1
            continue
        ok = False
        for passo in range(5):
            if horizontal:
                x = b[0] + passo * 3.0 * ESC
                ponta = (b[3] + 1.3 * ESC) if sinal < 0 else (b[1] - 1.3 * ESC)
                cauda = ponta - sinal * 6.6 * ESC
                pts = [(x, cauda), (x, ponta), (x - 0.7 * ESC, ponta - sinal * 1.6 * ESC), (x + 0.7 * ESC, ponta - sinal * 1.6 * ESC)]
                txt_pt = XYZ(x + 1.2 * ESC, (ponta + cauda) / 2 + 0.9 * ESC, 0)
            else:
                y = b[1] + passo * 3.0 * ESC
                ponta = (b[2] + 1.3 * ESC) if sinal < 0 else (b[0] - 1.3 * ESC)
                cauda = ponta - sinal * 6.6 * ESC
                pts = [(cauda, y), (ponta, y), (ponta - sinal * 1.6 * ESC, y - 0.7 * ESC), (ponta - sinal * 1.6 * ESC, y + 0.7 * ESC)]
                txt_pt = XYZ((ponta + cauda) / 2, y + 1.2 * ESC, 0)
            criados = []
            segs = [(pts[0], pts[1]), (pts[1], pts[2]), (pts[1], pts[3])]
            for a, c in segs:
                dc = doc.Create.NewDetailCurve(v, Line.CreateBound(XYZ(a[0], a[1], 0), XYZ(c[0], c[1], 0)))
                if ls is not None:
                    dc.LineStyle = ls
                criados.append(dc)
            op = TextNoteOptions(tt.Id)
            op.HorizontalAlignment = HorizontalTextAlignment.Left
            if not horizontal:
                op.Rotation = math.pi / 2
            tn = TextNote.Create(doc, v.Id, txt_pt, u"i = " + inc, op)
            criados.append(tn)
            doc.Regenerate()
            ids = set(eid(e) for e in criados)
            bate = []
            for e in criados:
                bate += colisoes(v, caixa(e, v, 0.3 * ESC), ids)
            if not bate:
                ok = True
                feitas += 1
                RES["feito"].append(u"seta 'i = %s' junto do rebaixo %d (linhas %s, texto %d)" % (
                    inc, eid(rb), [eid(c) for c in criados[:3]], eid(tn)))
                break
            doc.Delete(List[ElementId]([e.Id for e in criados]))
        if not ok:
            RES["avisos"].append(u"não coube seta sem encostar em nada junto do rebaixo %d" % eid(rb))
    if feitas == 0:
        raise Falha(u"não coube nenhuma seta sem sobrepor outra anotação")
    return feitas, len(rebaixos)
try:
    feitas, total = transacao(u"Correção prefeitura - inclinação da calçada", fazer)
    RES["mudou"] = bool(RES["feito"])
    RES["status"] = "FEITO" if feitas == total else "CONFERIR"
    if feitas != total:
        RES["motivo"] = u"%d de %d calçadas ficaram com seta" % (feitas, total)
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 3. corte com ambiente descoberto -----------------------------------------------------------------------------
CORTE = r'''
letra = N(PARAMS.get("corte") or "A").replace("-", "").strip()[:1]
amb = N(PARAMS.get("ambiente") or "GARAGEM")
v = None
for x in vistas_na_folha():
    if x.ViewType == ViewType.Section and re.search(r"CORTE\s*%s\s*-?\s*%s\b" % (letra, letra), N(x.Name)):
        v = x
def faixa(pts, eixo):
    vals = [p.X * eixo.X + p.Y * eixo.Y + p.Z * eixo.Z for p in pts]
    return min(vals), max(vals)
def cantos(bb):
    return [XYZ(x, y, z) for x in (bb.Min.X, bb.Max.X) for y in (bb.Min.Y, bb.Max.Y) for z in (bb.Min.Z, bb.Max.Z)]
def candidatos(v, salas, so_visiveis, so_ocultos=False):
    eixo = v.RightDirection
    out = []
    for e in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
        if not isinstance(e, CurveElement) or eh_linha_do_robo(e):
            continue
        oculto = e.IsHidden(v)
        if (so_visiveis and oculto) or (so_ocultos and not oculto):
            continue
        c = e.GeometryCurve
        p0, p1 = c.GetEndPoint(0), c.GetEndPoint(1)
        if abs(p0.Z - p1.Z) > 0.01:
            continue
        a, b = faixa([p0, p1], eixo)
        for (sa, sb, piso) in salas:
            sob = min(b, sb) - max(a, sa)
            if piso + 1.8 * M <= p0.Z <= piso + 4.0 * M and sob > 0.5 * min(b - a, sb - sa):
                out.append(e)
                break
    return out
def coberturas(v, objs, salas):
    # telhado/laje/forro do modelo em cima do ambiente (oculto ou não na vista)
    out = []
    for bic in (BuiltInCategory.OST_Roofs, BuiltInCategory.OST_Floors, BuiltInCategory.OST_Ceilings):
        for e in FilteredElementCollector(doc).OfCategory(bic).WhereElementIsNotElementType().ToElements():
            bb = e.get_BoundingBox(None)
            if bb is None:
                continue
            for r, (sa, sb, piso) in zip(objs, salas):
                if bb.Min.Z < piso + 1.8 * M:
                    continue
                cx, cy = (bb.Min.X + bb.Max.X) / 2, (bb.Min.Y + bb.Max.Y) / 2
                if r.IsPointInRoom(XYZ(cx, cy, piso + 1.0 * M)):
                    out.append(e)
                    break
    return out
ESTILO = None
def estilo():
    for n in (u"<Linhas largas>", u"<Linhas m\xe9dias>", u"<Linhas finas>"):
        gs = estilo_linha(n)
        if gs is not None:
            return gs
    return None
def fechar_paredes(v, tirados):
    # 03/12 (pedido do Morais, RR 03 QD 03 LT 05): a laje/telhado oculto estava unido à parede e a linha da face da
    # parede ficou aberta naquela altura. Desenha a linha de detalhe na face da parede, na altura do que saiu.
    R, Vd = v.RightDirection, v.ViewDirection
    d = v.Origin.X * Vd.X + v.Origin.Y * Vd.Y + v.Origin.Z * Vd.Z
    def ponto(s, z):
        return XYZ(R.X * s + Vd.X * d, R.Y * s + Vd.Y * d, z)
    def cortadas(d):
        out = []
        for w in FilteredElementCollector(doc, v.Id).OfClass(Wall).ToElements():
            bb = w.get_BoundingBox(None)
            if bb is None:
                continue
            pa, pb = faixa(cantos(bb), Vd)
            if not (pa - 0.05 * M <= d <= pb + 0.05 * M):
                continue             # só parede cortada pelo corte
            wa, wb = faixa(cantos(bb), R)
            out.append((w, wa, wb, bb.Min.Z, bb.Max.Z))
        return out
    paredes = cortadas(d)
    if not paredes:                  # plano do corte pela caixa de corte da vista
        o = v.CropBox.Transform.Origin
        d = o.X * Vd.X + o.Y * Vd.Y + o.Z * Vd.Z
        paredes = cortadas(d)
    RES["diag"].append(u"corte: plano d=%.3f m; paredes cortadas: %s" % (d * FT, [u"%d s=%.2f..%.2f z=%.2f..%.2f" % (
        eid(pw_), pa_ * FT, pb_ * FT, pz0_ * FT, pz1_ * FT) for (pw_, pa_, pb_, pz0_, pz1_) in paredes]))
    existentes = []
    for e in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
        if isinstance(e, CurveElement) and not e.IsHidden(v):
            c = e.GeometryCurve
            p0, p1 = c.GetEndPoint(0), c.GetEndPoint(1)
            if abs(p0.Z - p1.Z) > 0.05:
                s0, s1 = faixa([p0, p1], R)
                existentes.append(((s0 + s1) / 2, min(p0.Z, p1.Z), max(p0.Z, p1.Z)))
    tol = 0.05 * M
    gs = estilo()
    feitas = []
    trechos = {}
    for e in tirados:
        bb = e.get_BoundingBox(None)
        if bb is None or bb.Max.Z - bb.Min.Z < 0.02 * M:
            continue
        ea, eb = faixa(cantos(bb), R)
        z0, z1 = bb.Min.Z, bb.Max.Z
        RES["diag"].append(u"tirado %d (%s) s=%.2f..%.2f z=%.2f..%.2f" % (eid(e), e.Category.Name if e.Category else u"?",
                                                                         ea * FT, eb * FT, z0 * FT, z1 * FT))
        for (w, wa, wb, wz0, wz1) in paredes:
            if not (eb >= wa - tol and ea <= wb + tol):
                continue
            # 03/12: no RR 03 a parede do banho vai até 2,95 e a de cima (platibanda) começa em 2,95 — a laje/telhado
            # que saiu fica na emenda das duas. Cada parede fecha o trecho dela (antes exigia uma parede só cobrindo tudo).
            s0, s1 = max(z0, wz0), min(z1, wz1)
            if s1 - s0 < 0.01 * M:
                continue
            face = wa if (ea + eb) / 2 < (wa + wb) / 2 else wb
            chave = (eid(w), int(round(face * FT * 100)))
            if chave in trechos:      # 03/12 12:38: um trecho por face (antes saíam linhas sobrepostas)
                trechos[chave] = (face, min(trechos[chave][1], s0), max(trechos[chave][2], s1), w)
            else:
                trechos[chave] = (face, s0, s1, w)
    for chave in sorted(trechos):
        face, s0, s1, w = trechos[chave]
        ja = [x for x in existentes if abs(x[0] - face) < 0.01 * M and x[1] <= s0 + 0.01 and x[2] >= s1 - 0.01]
        if ja:
            continue
        ln = doc.Create.NewDetailCurve(v, Line.CreateBound(ponto(face, s0), ponto(face, s1)))
        if gs is not None:
            ln.LineStyle = gs
        existentes.append((face, s0, s1))
        feitas.append(eid(ln))
        RES["feito"].append(u"linha da parede %d fechada no %s (de %.2f a %.2f m de altura)" % (eid(w), v.Name, s0 * FT, s1 * FT))
    return feitas
NOME_ESTILO_MURO = u"MORAIS - LINHA DE MURO"
def estilo_robo_muro():
    """Estilo de linha próprio da linha de muro do robô: o robô reconhece e nunca oculta essa linha depois."""
    cat = doc.Settings.Categories.get_Item(BuiltInCategory.OST_Lines)
    sub = None
    for c in cat.SubCategories:
        if N(c.Name) == N(NOME_ESTILO_MURO):
            sub = c
    if sub is None:
        try:
            sub = doc.Settings.Categories.NewSubcategory(cat, NOME_ESTILO_MURO)
            sub.SetLineWeight(1, GraphicsStyleType.Projection)
        except Exception:
            return None
    return sub.GetGraphicsStyle(GraphicsStyleType.Projection)
def eh_linha_do_robo(e):
    try:
        return N(e.LineStyle.Name) == N(NOME_ESTILO_MURO)
    except Exception:
        return False
def apagar_iguais(linhas, e0, e1, z, R, feitas, motivo, existentes=None):
    for ln in list(linhas):
        if eh_linha_do_robo(ln):
            continue
        c = ln.GeometryCurve
        p0, p1 = c.GetEndPoint(0), c.GetEndPoint(1)
        l0, l1 = faixa([p0, p1], R)
        if abs(p0.Z - z) < 0.01 * M and abs(p1.Z - z) < 0.01 * M and abs(l0 - e0) < 0.01 * M and abs(l1 - e1) < 0.01 * M:
            doc.Delete(ln.Id)
            linhas.remove(ln)
            feitas.append(-1)
            if existentes is not None:
                for x in list(existentes):
                    if abs(x[0] - z) < 0.01 * M and abs(x[1] - l0) < 0.01 * M and abs(x[2] - l1) < 0.01 * M:
                        existentes.remove(x)
            RES["feito"].append(u"linha errada de rodada anterior tirada (%s)" % motivo)
def tampam(v, d, R, Vd, prof_muro, z, muro):
    """Trechos (s0, s1) em que um elemento visível do modelo, NA FRENTE do muro, cobre a altura z."""
    out = []
    for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
        try:
            if e.Category is None or e.Category.CategoryType != CategoryType.Model or eid(e) == eid(muro):
                continue
            if iv(e.Category.Id) in (int(BuiltInCategory.OST_Rooms), int(BuiltInCategory.OST_Topography),
                                     int(BuiltInCategory.OST_Lines)):
                continue
            bb = e.get_BoundingBox(None)
            if bb is None or not (bb.Min.Z < z - 0.01 * M and bb.Max.Z > z + 0.01 * M):
                continue
            pa, pb = faixa(cantos(bb), Vd)
            if pb <= prof_muro + 0.01 * M:
                continue             # está atrás do muro (ou é o próprio plano dele)
            s0, s1 = faixa(cantos(bb), R)
            if s1 - s0 > 6.0 * M:
                continue             # piso/laje/telhado grande não "tampa" o muro
            out.append((s0, s1, e.Category.Name))
            RES["diag"].append(u"tampa o muro: %d %s s=%.2f..%.2f" % (eid(e), e.Category.Name, s0 * FT, s1 * FT))
        except Exception:
            pass
    return out
def topo_vizinho(v, d, R, Vd, wa, wb, piso, muro):
    """Topo do muro VISÍVEL que encosta no muro oculto (qualquer categoria: parede, modelo genérico...).
    03/12 14:00 (RR 03): o muro da área permeável (s 0,12..2,15, topo 2,30 do terreno) não é parede na lista dos
    muros e a linha saiu a 2,30 do piso da garagem (+0,15) — 15 cm acima do muro do lado."""
    achados = []
    for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
        try:
            if e.Category is None or e.Category.CategoryType != CategoryType.Model or eid(e) == eid(muro):
                continue
            if iv(e.Category.Id) in (int(BuiltInCategory.OST_Rooms), int(BuiltInCategory.OST_Topography),
                                     int(BuiltInCategory.OST_Lines), int(BuiltInCategory.OST_Roofs),
                                     int(BuiltInCategory.OST_Floors), int(BuiltInCategory.OST_Doors),
                                     int(BuiltInCategory.OST_Windows)):
                continue
            if e.IsHidden(v):
                continue
            bb = e.get_BoundingBox(None)
            if bb is None:
                continue
            pa, pb = faixa(cantos(bb), Vd)
            if pa > d + 0.01 * M:
                continue                 # na frente do plano do corte
            s0, s1 = faixa(cantos(bb), R)
            if s1 - s0 < 0.30 * M:
                continue
            encosta = (abs(s1 - wa) < 0.10 * M or abs(s0 - wb) < 0.10 * M
                       or (s0 < wa - 0.15 * M < s1 <= wb + 0.05 * M) or (wa - 0.05 * M <= s0 < wb + 0.15 * M < s1))
            if not encosta:
                continue                 # não encosta na ponta do muro oculto
            if bb.Min.Z > piso + 0.30 * M:
                continue                 # não nasce no chão (bancada, prateleira...)
            topo = bb.Max.Z
            if not (piso + 1.6 * M <= topo <= piso + 2.7 * M):
                continue
            achados.append(topo)
            RES["diag"].append(u"muro visível do lado: %d %s s=%.2f..%.2f z=%.2f..%.2f" % (
                eid(e), e.Category.Name, s0 * FT, s1 * FT, bb.Min.Z * FT, topo * FT))
        except Exception:
            pass
    return max(achados) if achados else None
def apagar_linhas_robo_fora(linhas, wa, wb, altura, R, feitas, existentes):
    """Linha de muro do PRÓPRIO robô (estilo MORAIS - LINHA DE MURO) na faixa do muro, mas em outra altura: sai."""
    for ln in list(linhas):
        if not eh_linha_do_robo(ln):
            continue
        c = ln.GeometryCurve
        p0, p1 = c.GetEndPoint(0), c.GetEndPoint(1)
        l0, l1 = faixa([p0, p1], R)
        if l1 < wa - 0.05 * M or l0 > wb + 0.05 * M or abs(p0.Z - altura) < 0.01 * M:
            continue
        doc.Delete(ln.Id)
        linhas.remove(ln)
        feitas.append(-1)
        for x in list(existentes):
            if abs(x[0] - p0.Z) < 0.01 * M and abs(x[1] - l0) < 0.01 * M and abs(x[2] - l1) < 0.01 * M:
                existentes.remove(x)
        RES["feito"].append(u"linha do muro da rodada anterior (altura errada, %.2f) tirada" % (p0.Z * FT))
def fechar_muros(v, tirados, salas):
    # 03/12 (Morais, RR 03 QD 03 LT 05): no Corte A-A, sem a cobertura da garagem, o muro do fundo ficou "vazio"
    # entre a área permeável e a churrasqueira. Muro oculto NESTA vista atrás do ambiente: desenha a linha do topo
    # dele (linha de detalhe), na faixa do ambiente — mesma regra do muro de 2,30 m da fachada lateral (19/11).
    R, Vd = v.RightDirection, v.ViewDirection
    d = v.Origin.X * Vd.X + v.Origin.Y * Vd.Y + v.Origin.Z * Vd.Z
    def ponto(s, z):
        return XYZ(R.X * s + Vd.X * d, R.Y * s + Vd.Y * d, z)
    fx = [faixa(cantos(e.get_BoundingBox(None)), R) for e in tirados if e.get_BoundingBox(None) is not None]
    fx += [(sa, sb) for (sa, sb, piso) in salas]
    if not fx:
        return []
    sa_, sb_ = min(a for a, b in fx), max(b for a, b in fx)
    piso = min(p for (a, b, p) in salas)
    gs = estilo()
    existentes = []
    linhas_vista = []
    for e in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
        if isinstance(e, CurveElement) and not e.IsHidden(v):
            c = e.GeometryCurve
            p0, p1 = c.GetEndPoint(0), c.GetEndPoint(1)
            if abs(p0.Z - p1.Z) < 0.01:
                s0, s1 = faixa([p0, p1], R)
                existentes.append((p0.Z, s0, s1))
                linhas_vista.append(e)
    feitas = []
    muros = []
    for w in FilteredElementCollector(doc).OfClass(Wall).ToElements():
        bb = w.get_BoundingBox(None)
        if bb is None:
            continue
        pa, pb = faixa(cantos(bb), Vd)
        wa, wb = faixa(cantos(bb), R)
        topo = bb.Max.Z
        atras = pb < d + 0.01 and pa > d - 15.0 * M
        perto = wb > sa_ - 0.05 * M and wa < sb_ + 0.05 * M
        if not (atras and perto):
            continue
        try:
            oculto = w.IsHidden(v)
        except Exception:
            oculto = False
        RES["diag"].append(u"muro? %d oculto=%s s=%.2f..%.2f prof=%.2f..%.2f topo=%.2f" % (
            eid(w), oculto, wa * FT, wb * FT, (d - pb) * FT, (d - pa) * FT, topo * FT))
        muros.append((w, oculto, wa, wb, d - pb, topo))
    # 03/12 14:00 (RR 03): o muro do fundo é feito de pedaços (7028928 até 4,94 + 7028844 de 4,93 a 5,24); o
    # pedaço curto sozinho não conta como muro, mas emenda no grande — a linha vai até a parede do banho.
    for i in range(len(muros)):
        w, oculto, wa, wb, prof, topo = muros[i]
        if not oculto or prof < 0.20 * M or wb - wa < 0.50 * M or topo < piso + 1.8 * M:
            continue
        mudou = True
        while mudou:
            mudou = False
            for (w2, o2, a2, b2, p2, t2) in muros:
                if w2 is w or not o2 or abs(p2 - prof) > 0.05 * M or t2 < piso + 1.8 * M:
                    continue
                if a2 <= wb + 0.10 * M and b2 > wb + 0.01 * M and a2 >= wa:
                    RES["diag"].append(u"muro %d emenda no %d: vai até %.2f" % (eid(w2), eid(w), b2 * FT))
                    wb, mudou = b2, True
                elif b2 >= wa - 0.10 * M and a2 < wa - 0.01 * M and b2 <= wb:
                    RES["diag"].append(u"muro %d emenda no %d: começa em %.2f" % (eid(w2), eid(w), a2 * FT))
                    wa, mudou = a2, True
        muros[i] = (w, oculto, wa, wb, prof, topo)
    # muro visível de altura de muro (1,80 a 2,60 m) — a linha nova segue a altura dele
    visiveis = [(wa, wb, topo) for (w, oculto, wa, wb, prof, topo) in muros
                if not oculto and piso + 1.8 * M <= topo <= piso + 2.6 * M]
    estilo_muro = estilo_robo_muro()
    for (w, oculto, wa, wb, prof, topo) in muros:
        if oculto and (prof < 0.20 * M or wb - wa < 0.50 * M) and topo >= piso + 1.8 * M:
            # a c16 (rodada de 03/12 12:53) desenhou linha numa parede dessas; tira SÓ a linha idêntica à que ela fez
            apagar_iguais(linhas_vista, max(wa, sa_), min(wb, sb_), topo, R, feitas, u"parede %d não é muro" % eid(w), existentes)
        if not oculto or prof < 0.20 * M or wb - wa < 0.50 * M or topo < piso + 1.8 * M:
            continue
        viz = [t for (a, b, t) in visiveis if abs(a - wb) < 0.10 * M or abs(b - wa) < 0.10 * M
               or (a < wb and b > wa)]
        if not viz:
            t = topo_vizinho(v, d, R, Vd, wa, wb, piso, w)
            viz = [t] if t is not None else []
        altura = max(viz) if viz else min(topo, piso + 2.30 * M)   # sem vizinho: regra dos 2,30 m (19/11)
        apagar_linhas_robo_fora(linhas_vista, wa, wb, altura, R, feitas, existentes)
        # a c17 (13:25) cortou a linha na faixa da garagem e passou por cima da churrasqueira: tira essa linha
        apagar_iguais(linhas_vista, max(wa, sa_ - 0.05 * M), min(wb, sb_ + 0.05 * M), altura, R, feitas,
                      u"linha do muro %d passava por cima da churrasqueira" % eid(w), existentes)
        # 03/12 13:25 (PDF do RR 03): a linha vai do fim do muro visível até onde o muro oculto acaba, a 2,30 m (a
        # altura do muro da área permeável), e para onde algo na frente tampa o muro (churrasqueira, bancada, parede).
        trechos = [(wa, wb)]
        for (o0, o1, nome) in tampam(v, d, R, Vd, d - prof, altura, w):
            novos = []
            for (t0, t1) in trechos:
                if o1 <= t0 or o0 >= t1:
                    novos.append((t0, t1))
                    continue
                if o0 > t0:
                    novos.append((t0, o0))
                if o1 < t1:
                    novos.append((o1, t1))
            trechos = novos
        for (s0, s1) in trechos:
            if s1 - s0 < 0.05 * M:
                continue
            if [x for x in existentes if abs(x[0] - altura) < 0.02 * M and x[1] <= s0 + 0.02 * M and x[2] >= s1 - 0.02 * M]:
                continue
            ln = doc.Create.NewDetailCurve(v, Line.CreateBound(ponto(s0, altura), ponto(s1, altura)))
            if estilo_muro is not None:
                ln.LineStyle = estilo_muro
            elif gs is not None:
                ln.LineStyle = gs
            existentes.append((altura, s0, s1))
            feitas.append(eid(ln))
            RES["feito"].append(u"muro %d continua oculto; linha do muro a %.2f m, de %.2f a %.2f" % (
                eid(w), (altura - piso) * FT, s0 * FT, s1 * FT))
    return feitas
def fazer():
    if v is None:
        raise Falha(u"não achei o CORTE %s-%s na prancha" % (letra, letra))
    RES["vistas"].append(eid(v))
    eixo = v.RightDirection
    salas, objs = [], []
    for r in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Rooms).WhereElementIsNotElementType().ToElements():
        nm = r.get_Parameter(BuiltInParameter.ROOM_NAME).AsString()
        if amb in N(nm):
            bb = r.get_BoundingBox(None)
            pts = [XYZ(bb.Min.X, bb.Min.Y, 0), XYZ(bb.Max.X, bb.Min.Y, 0), XYZ(bb.Min.X, bb.Max.Y, 0), XYZ(bb.Max.X, bb.Max.Y, 0)]
            a, b = faixa(pts, eixo)
            salas.append((a, b, bb.Min.Z))
            objs.append(r)
    if not salas:
        raise Falha(u"não achei o ambiente %s no corte" % (PARAMS.get("ambiente") or "GARAGEM"))
    ocultar = [e.Id for e in candidatos(v, salas, True)]
    linhas = set(iv(i) for i in ocultar)
    # cotas presas nessas linhas
    for d in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).OfClass(Dimension).ToElements():
        try:
            if any(iv(r.ElementId) in linhas for r in d.References):
                ocultar.append(d.Id)
        except Exception:
            pass
    cobs = coberturas(v, objs, salas)
    for e in cobs:
        if not e.IsHidden(v):
            ocultar.append(e.Id)
            RES["avisos"].append(u"ocultei no corte o elemento do modelo %s %d em cima do ambiente" % (e.Category.Name, eid(e)))
    if ocultar:
        v.HideElements(List[ElementId](ocultar))
        doc.Regenerate()
        if candidatos(v, salas, True):
            raise Falha(u"conferência: ainda sobrou linha cobrindo o ambiente no corte")
        RES["feito"].append(u"ocultos no %s (não apagados): %s" % (v.Name, [iv(i) for i in ocultar]))
    # o que já está oculto em cima do ambiente (desta rodada ou de antes) pode ter deixado a parede aberta
    tirados = [e for e in cobs] + candidatos(v, salas, False, True)
    fechadas = fechar_paredes(v, tirados) + fechar_muros(v, tirados, salas)
    if fechadas:
        doc.Regenerate()
    return len(ocultar) + len(fechadas)
try:
    n = transacao(u"Correção prefeitura - ambiente descoberto no corte", fazer)
    if n:
        RES["mudou"] = True
        RES["status"] = "FEITO"
    else:
        RES["status"] = "CONFERIR"
        RES["motivo"] = u"não achei nada desenhado cobrindo o ambiente no corte nem parede aberta; nada foi mudado"
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 4. área privativa das frações + divisa das frações -----------------------------------------------------------
AREA = r'''
def m2(s):
    return re.sub(r"\s+m", u"m", (s or u"").strip())
def ler_tabela():
    for si in FilteredElementCollector(doc, FOLHA.Id).OfClass(ScheduleSheetInstance).ToElements():
        sch = doc.GetElement(si.ScheduleId)
        nn = N(sch.Name)
        if "TABELA DE AREAS" not in nn or "TOTAIS" in nn:
            continue
        sec = sch.GetTableData().GetSectionData(SectionType.Body)
        linhas = []
        for r in range(sec.NumberOfRows):
            linhas.append([sch.GetCellText(SectionType.Body, r, c) for c in range(sec.NumberOfColumns)])
        cab = None
        for i, l in enumerate(linhas):
            if any("FRACAO" in N(x) for x in l):
                cab = i
                break
        if cab is None:
            continue
        col = {}
        for j, x in enumerate(linhas[cab]):
            n = N(x)
            if "DESCRI" in n: col["desc"] = j
            elif "FRACAO" in n: col["fracao"] = j
            elif "TOTAL CONSTRU" in n: col["constr"] = j
            elif "CONSTRU" in n: col.setdefault("constr", j)
            elif "PERMEAVEL" in n and "INDICE" not in n: col["perm"] = j
        casas = {}
        for l in linhas[cab + 1:]:
            m = re.match(r"CASA\s*0*(\d+)", N(l[col.get("desc", 0)]))
            if m and all(k in col for k in ("fracao", "constr", "perm")):
                casas[int(m.group(1))] = {"fracao": m2(l[col["fracao"]]), "constr": m2(l[col["constr"]]), "perm": m2(l[col["perm"]])}
        return sch, casas
    return None, {}
def valor(s):
    m = re.search(r"(\d+(?:[.,]\d+)?)", (s or u"").replace(".", "").replace(",", "."))
    return float(m.group(1)) if m else None
def fazer():
    sch, casas = ler_tabela()
    if not casas:
        raise Falha(u"não consegui ler a TABELA DE ÁREAS da prancha (colunas FRAÇÃO / CONSTRUÍDA / PERMEÁVEL)")
    RES["tabela"] = casas
    trocados = 0
    for v in vistas_na_folha():
        if v.ViewType not in (ViewType.FloorPlan, ViewType.AreaPlan, ViewType.DraftingView):
            continue
        mexeu = False
        for t in textos(v):
            nt = N(t.Text)
            m = re.match(r"\s*CASA\s*0*(\d+)", nt)
            if not m or not any(k in nt for k in ("FRACAO", "PRIVATIVA", "CONSTRUIDA", "PERMEAVEL")):
                continue
            n = int(m.group(1))
            if n not in casas:
                RES["avisos"].append(u"%s: CASA %02d não está na TABELA DE ÁREAS" % (v.Name, n))
                continue
            c = casas[n]
            novo = u"CASA %02d\r\xc1. PRIVATIVA: %s\r\xc1. CONSTRU\xcdDA: %s\r\xc1. PERME\xc1VEL: %s" % (n, c["fracao"], c["constr"], c["perm"])
            if limpo(t.Text) != limpo(novo):
                antes = limpo(t.Text)
                t.Text = novo
                RES["feito"].append(u"%s: '%s' -> '%s'" % (v.Name, antes, novo.replace(u"\r", u" | ")))
                mexeu = True
            if "PLANTA BAIXA" in N(v.Name):
                tp = doc.GetElement(t.GetTypeId())
                op = tipo_opaco(tp)
                if op.Id != tp.Id:
                    t.ChangeTypeId(op.Id)
            trocados += 1
        # divisa das frações: as cotas presas na linha DIVISA têm de bater com a tabela
        larguras = [valor(c["fracao"]) for c in casas.values()]
        iguais = len(set(round(x or 0, 2) for x in larguras)) == 1
        for ln in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
            if not isinstance(ln, CurveElement) or "DIVISA" not in N(ln.LineStyle.Name):
                continue
            prof = ln.GeometryCurve.Length * FT
            for d in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).OfClass(Dimension).ToElements():
                try:
                    refs = [iv(r.ElementId) for r in d.References]
                except Exception:
                    continue
                if eid(ln) not in refs or d.Segments.Size != 2:
                    continue
                segs = [s.Value * FT for s in d.Segments]
                total = sum(segs)
                if not iguais:
                    RES["avisos"].append(u"%s: frações de tamanhos diferentes — a divisa não foi conferida" % v.Name)
                    continue
                alvo = total / 2.0
                if abs(alvo * prof - (larguras[0] or 0)) > 0.5:
                    RES["avisos"].append(u"%s: a cota da divisa (%.2f x %.2f) não bate com a fração da tabela" % (v.Name, alvo, prof))
                    continue
                if abs(segs[0] - alvo) <= 0.005:
                    continue
                dr = d.Curve.Direction
                desl = (alvo - segs[0]) * M
                ElementTransformUtils.MoveElement(doc, ln.Id, XYZ(dr.X * desl, dr.Y * desl, 0))
                doc.Regenerate()
                d2 = doc.GetElement(d.Id)
                novos = [s.Value * FT for s in d2.Segments]
                if any(abs(x - alvo) > 0.005 for x in novos):
                    raise Falha(u"conferência: a divisa em %s não ficou em %s / %s" % (v.Name, alvo, alvo))
                RES["feito"].append(u"%s: linha de divisa das frações movida — cota %s -> %s" % (
                    v.Name, u" / ".join(u"%.2f" % x for x in segs), u" / ".join(u"%.2f" % x for x in novos)))
                mexeu = True
        if mexeu:
            RES["vistas"].append(eid(v))
    if not trocados:
        raise Falha(u"não achei o texto 'CASA 0X / Á. FRAÇÃO...' em nenhuma planta da prancha")
    return trocados
try:
    transacao(u"Correção prefeitura - área privativa das frações", fazer)
    RES["mudou"] = bool(RES["feito"])
    RES["status"] = "FEITO" if RES["feito"] else "CONFERIR"
    if not RES["feito"]:
        RES["motivo"] = u"os textos e a divisa já estavam de acordo com a TABELA DE ÁREAS; nada foi mudado"
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 5. Quarto 01 que não comporta o círculo -> QUARTO DE EMPREGADA (regra do Morais, 03/12) ----------------------
QUARTO = r'''
def nome(r):
    p = r.get_Parameter(BuiltInParameter.ROOM_NAME)
    return p, (p.AsString() or u"") if p is not None else u""
def numero(nm):
    m = re.match(r"^QUARTO\s*0*(\d+)$", N(nm).strip())
    return int(m.group(1)) if m else None
def fazer():
    salas = [r for r in FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).WhereElementIsNotElementType().ToElements()
             if r.Location is not None and r.Area > 0]
    quartos = [(r, numero(nome(r)[1])) for r in salas]
    quartos = [(r, n) for r, n in quartos if n]
    if not [r for r, n in quartos if n == 1]:
        if [r for r in salas if "EMPREGADA" in N(nome(r)[1])]:
            return "ja"
        raise Falha(u"não achei o ambiente QUARTO 01 no modelo")
    novo = {}
    for r, n in quartos:
        novo[eid(r)] = u"QUARTO DE EMPREGADA" if n == 1 else u"QUARTO %02d" % (n - 1)
    for r, n in quartos:
        antes = nome(r)[1]
        nome(r)[0].Set(novo[eid(r)])
        RES["feito"].append(u"ambiente '%s' -> '%s'" % (antes, novo[eid(r)]))
    doc.Regenerate()
    for r, n in quartos:
        if nome(doc.GetElement(r.Id))[1] != novo[eid(r)]:
            raise Falha(u"conferência: o ambiente %d não ficou com o nome novo" % eid(r))
    # a etiqueta ficou mais comprida: não pode encostar em outra anotação na planta da prancha
    ids = set(eid(r) for r, n in quartos)
    for v in vistas_na_folha():
        if v.ViewType != ViewType.FloorPlan:
            continue
        for t in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_RoomTags).WhereElementIsNotElementType().ToElements():
            try:
                sala = t.Room
            except Exception:
                sala = None
            if sala is None or eid(sala) not in ids:
                continue
            if eid(v) not in RES["vistas"]:
                RES["vistas"].append(eid(v))
            bate = colisoes(v, caixa(t, v), set([eid(t)]))
            if bate:
                RES["avisos"].append(u"%s: a etiqueta de '%s' pode estar encostando em %s" % (v.Name, nome(sala)[1], bate[:5]))
    return "feito"
try:
    r = transacao(u"Correção prefeitura - quarto de empregada", fazer)
    if r == "ja":
        RES["status"] = "CONFERIR"
        RES["motivo"] = u"já existe QUARTO DE EMPREGADA e não há QUARTO 01; nada foi mudado"
    else:
        RES["mudou"] = True
        RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 6. trocar um texto errado por outro (03/12) ---------------------------------------------------------------------
# Procura nas notas de texto da folha de aprovação e das vistas dela, e nos parâmetros de texto da folha e das
# Informações do Projeto (o carimbo lê daí). Maiúscula/minúscula e espaço/pontuação entre as palavras não importam.
# Troca pelo FormattedText (o negrito fica). Mais de 12 lugares = texto genérico demais: não troca nada.
TEXTO = r'''
def padrao(de):
    partes = [re.escape(x) for x in re.split(r"[\s.,;:\-]+", de.strip()) if x]
    return re.compile(r"[\s.,;:\-]*".join(partes), re.I | re.U)
def notas():
    vistos, out = set(), []
    for v in [FOLHA] + vistas_na_folha():
        for t in FilteredElementCollector(doc, v.Id).OfClass(TextNote).ToElements():
            if eid(t) not in vistos:
                vistos.add(eid(t))
                out.append((v, t))
    return out
def params_texto():
    out = []
    for e in (FOLHA, doc.ProjectInformation):
        for p in e.Parameters:
            try:
                if p.StorageType == StorageType.String and not p.IsReadOnly and p.AsString():
                    out.append((e, p))
            except Exception:
                pass
    return out
def fazer():
    total = 0
    mexidas = []
    for tr in PARAMS.get("trocas") or []:
        rx = padrao(tr["de"])
        achou = 0
        for v, t in notas():
            ft = t.GetFormattedText()
            txt = ft.GetPlainText()
            ms = list(rx.finditer(txt))
            if not ms:
                continue
            antes = set(colisoes(v, caixa(t, v), set([eid(t)]))) if v.Id != FOLHA.Id else set()
            for m in reversed(ms):
                ft.SetPlainText(TextRange(m.start(), m.end() - m.start()), tr["para"])
            t.SetFormattedText(ft)
            achou += len(ms)
            mexidas.append((v, t, antes))
            if eid(v) not in RES["vistas"] and v.Id != FOLHA.Id:
                RES["vistas"].append(eid(v))
        for e, p in params_texto():
            val = p.AsString()
            if rx.search(val):
                p.Set(rx.sub(lambda m: tr["para"], val))
                achou += 1
                RES["feito"].append(u"campo '%s': '%s' -> '%s'" % (p.Definition.Name, val, p.AsString()))
        if not achou:
            RES["avisos"].append(u"não achei '%s' na prancha de aprovação" % tr["de"])
        else:
            RES["feito"].append(u"'%s' -> '%s' (%d lugar(es))" % (tr["de"], tr["para"], achou))
        total += achou
    if total > 12:
        raise Falha(u"o texto aparece em %d lugares — genérico demais, não troquei nada (faça à mão)" % total)
    if not total:
        raise Falha(u"nenhum dos textos apontados foi achado na prancha de aprovação (pode estar dentro da família do carimbo)")
    doc.Regenerate()
    for v, t, antes in mexidas:
        if v.Id == FOLHA.Id:
            continue
        novas = [x for x in colisoes(v, caixa(t, v), set([eid(t)])) if x not in antes]
        if novas:
            RES["avisos"].append(u"%s: o texto %d ficou maior e pode estar encostando em %s" % (v.Name, eid(t), novas[:5]))
    return total
try:
    n = transacao(u"Correção prefeitura - trocar texto", fazer)
    RES["mudou"] = True
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
    if RES["avisos"]:
        RES["motivo"] += u" · " + u" · ".join(RES["avisos"])
fim()
'''

# ---- 7. data da prancha de aprovação (03/12) -----------------------------------------------------------------------
DATA = r'''
H = PARAMS["hoje"]
MESES = ["JANEIRO","FEVEREIRO","MARCO","ABRIL","MAIO","JUNHO","JULHO","AGOSTO","SETEMBRO","OUTUBRO","NOVEMBRO","DEZEMBRO"]
def nova(val):
    s = val or u""
    if re.search(r"\b\d{1,2}/\d{1,2}/\d{4}\b", s):
        return re.sub(r"\b\d{1,2}/\d{1,2}/\d{4}\b", H["dmy"], s, 1)
    if re.search(r"\b\d{1,2}/\d{1,2}/\d{2}\b", s):
        return re.sub(r"\b\d{1,2}/\d{1,2}/\d{2}\b", H["dmy2"], s, 1)
    if re.search(r"\b\d{1,2}\.\d{1,2}\.\d{4}\b", s):
        return re.sub(r"\b\d{1,2}\.\d{1,2}\.\d{4}\b", H["dmy"].replace("/", "."), s, 1)
    if re.search(r"\b\d{1,2}/\d{4}\b", s):
        return re.sub(r"\b\d{1,2}/\d{4}\b", H["my"], s, 1)
    m = re.search(r"([^\s/\d]+)\s*(/|DE|de)\s*(\d{4})\b", s)
    if m and N(m.group(1)) in MESES:
        return s[:m.start()] + H["mes"] + s[m.end():]
    return None
def fazer():
    alvos = []
    for e, bip in ((FOLHA, BuiltInParameter.SHEET_ISSUE_DATE), (doc.ProjectInformation, BuiltInParameter.PROJECT_ISSUE_DATE)):
        p = e.get_Parameter(bip)
        if p is not None and not p.IsReadOnly and (p.AsString() or u"").strip():
            alvos.append(p)
    if not alvos:
        raise Falha(u"a data não está no campo de data da folha nem das Informações do Projeto (pode estar escrita como texto)")
    for p in alvos:
        antes = p.AsString()
        n = nova(antes)
        if n is None:
            RES["avisos"].append(u"não reconheci o formato da data '%s' (%s)" % (antes, p.Definition.Name))
            continue
        if n != antes:
            p.Set(n)
            RES["feito"].append(u"%s: '%s' -> '%s'" % (p.Definition.Name, antes, n))
    if not RES["feito"] and RES["avisos"]:
        raise Falha(u" · ".join(RES["avisos"]))
try:
    transacao(u"Correção prefeitura - data da prancha", fazer)
    RES["mudou"] = bool(RES["feito"])
    if not RES["feito"]:
        RES["feito"].append(u"a data já era a de hoje")
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''

# ---- 8. representante legal no carimbo (11/12) ------------------------------------------------------------------
# Regra do Morais: proprietário EMPRESA → abaixo de PROPRIETÁRIO/CPF-CNPJ do carimbo vão "REPRESENTANTE LEGAL: <nome>"
# e "CPF/CNPJ: <cpf>", mesma fonte, rótulo em negrito. Nome e CPF vêm do CADASTRO DE PROPRIETÁRIOS (Notion) da obra.
CARIMBO = r'''
def fam_do_carimbo():
    tbs = list(FilteredElementCollector(doc, FOLHA.Id).OfCategory(BuiltInCategory.OST_TitleBlocks).ToElements())
    if not tbs:
        raise Falha(u"a folha de aprovação não tem carimbo")
    return tbs[0]
def medir(tb):
    """No carimbo: onde ficam o rótulo 'CPF/CNPJ:' do proprietário e a linha que fecha o quadro embaixo dele."""
    fd = doc.EditFamily(tb.Symbol.Family)
    try:
        rot = [e for e in FilteredElementCollector(fd).OfClass(TextNote).ToElements() if N(e.Text).strip() in ("PROPRIETARIO:",)]
        doc_ = [e for e in FilteredElementCollector(fd).OfClass(TextNote).ToElements() if N(e.Text).strip() in ("CPF/CNPJ:", "CPF:", "CNPJ:")]
        if not rot or not doc_:
            raise Falha(u"não achei os rótulos PROPRIETÁRIO:/CPF/CNPJ: no carimbo")
        p0, p1 = rot[0].Coord, sorted(doc_, key=lambda e: abs(e.Coord.Y - rot[0].Coord.Y))[0].Coord
        passo = p0.Y - p1.Y
        tt = fd.GetElement(doc_[0].GetTypeId())
        tam = tt.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble()
        fonte = tt.get_Parameter(BuiltInParameter.TEXT_FONT).AsString()
        fundo = None
        for e in FilteredElementCollector(fd).OfClass(CurveElement).ToElements():
            c = e.GeometryCurve
            a, b = c.GetEndPoint(0), c.GetEndPoint(1)
            if abs(a.Y - b.Y) < 1e-6 and a.Y < p1.Y - 1e-4 and min(a.X, b.X) <= p1.X + 1e-3 <= max(a.X, b.X):
                if fundo is None or a.Y > fundo:
                    fundo = a.Y
    finally:
        fd.Close(False)
    T = tb.GetTransform()
    return T.OfPoint(p1), passo, tam, fonte, (T.OfPoint(XYZ(p1.X, fundo, 0)).Y if fundo is not None else None)
def tipo_carimbo(tam, fonte):
    nome = u"MORAIS - CARIMBO %.1fmm" % (tam * 304.8)
    t = tipo_texto(nome)
    if t is None:
        base = list(FilteredElementCollector(doc).OfClass(TextNoteType).ToElements())[0]
        t = base.Duplicate(nome)
        t.get_Parameter(BuiltInParameter.TEXT_SIZE).Set(tam)
        t.get_Parameter(BuiltInParameter.TEXT_FONT).Set(fonte)
        t.get_Parameter(BuiltInParameter.TEXT_STYLE_BOLD).Set(0)
        t.get_Parameter(BuiltInParameter.LEADER_OFFSET_SHEET).Set(0)
        try:
            t.get_Parameter(BuiltInParameter.TEXT_BOX_VISIBILITY).Set(0)
            t.get_Parameter(BuiltInParameter.TEXT_BACKGROUND).Set(1)
        except Exception:
            pass
    return t
def linha(tt, pt, rotulo, valor):
    op = TextNoteOptions(tt.Id)
    op.HorizontalAlignment = HorizontalTextAlignment.Left
    op.VerticalAlignment = VerticalTextAlignment.Top
    tn = TextNote.Create(doc, FOLHA.Id, pt, rotulo + u" " + valor, op)
    ft = tn.GetFormattedText()
    ft.SetBoldStatus(TextRange(0, len(rotulo)), True)
    tn.SetFormattedText(ft)
    return tn
SOCIO = ("PROPRIETARIO LEGAL", "SOCIO", "RESPONSAVEL LEGAL", "REPRESENTANTE LEGAL", "REPRESENTANTE:")
def editar_socio(nome, cpf, velhos):
    achou = None
    for t in FilteredElementCollector(doc, FOLHA.Id).OfClass(TextNote).ToElements():
        ls = t.Text.replace(u"\n", u"").split(u"\r")
        for i, l in enumerate(ls):
            if N(l).strip().startswith(SOCIO) and (len(ls) > 1 or not velhos or eid(t) not in [eid(x) for x in velhos]):
                achou = (t, ls, i)
                break
        if achou and len([x for x in achou[1] if x.strip()]) > 1:
            break
    if not achou:
        return False
    t, ls, i = achou
    antes = ls[i].strip()
    ls[i] = u"REPRESENTANTE LEGAL: " + nome.upper()
    if i + 1 < len(ls) and N(ls[i + 1]).strip().startswith(("CPF", "CNPJ")):
        ls[i + 1] = u"CPF: " + cpf
    else:
        ls.insert(i + 1, u"CPF: " + cpf)
    while ls and not ls[-1].strip():
        ls.pop()
    t.Text = u"\r".join(ls)
    # linhas soltas de REPRESENTANTE LEGAL (e o CPF logo abaixo) postas antes por cima: saem
    ids = set()
    for v in velhos:
        if eid(v) == eid(t):
            continue
        ids.add(eid(v))
        for o in FilteredElementCollector(doc, FOLHA.Id).OfClass(TextNote).ToElements():
            if eid(o) not in ids and eid(o) != eid(t) and N(o.Text).startswith("CPF") and abs(o.Coord.X - v.Coord.X) < 0.01 \
                    and 0 < v.Coord.Y - o.Coord.Y < 0.03:
                ids.add(eid(o))
    if ids:
        doc.Delete(List[ElementId]([ElementId(x) for x in ids]))
        RES["feito"].append(u"apaguei %d linha(s) de representante que estavam por cima do carimbo" % len(ids))
    RES["feito"].append(u"carimbo: troquei '%s' por REPRESENTANTE LEGAL: %s e o CPF (%s) no mesmo texto (texto %d)" % (
        re.sub(r"\d(?=\d{2})", "*", antes), nome.upper(), re.sub(r"\d(?=\d{2})", "*", cpf), eid(t)))
    RES["vistas"].append(eid(FOLHA))
    return True
def fazer():
    nome, cpf = (PARAMS.get("nome") or u"").strip(), (PARAMS.get("cpf") or u"").strip()
    if not nome or not cpf:
        raise Falha(u"não achei o representante legal e o CPF no cadastro de proprietários (Notion) — preencha lá e peça de novo")
    pi = doc.ProjectInformation
    docp = u""
    for p in pi.Parameters:
        if N(p.Definition.Name) == "DOC. PROPRIETARIO":
            docp = p.AsString() or u""
    if len(re.sub(r"\D", "", docp)) != 14 and not PARAMS.get("forcar"):
        raise Falha(u"o proprietário no carimbo não é empresa (documento não é CNPJ) — não precisa de representante legal")
    velhos = [t for t in FilteredElementCollector(doc, FOLHA.Id).OfClass(TextNote).ToElements() if N(t.Text).startswith("REPRESENTANTE LEGAL")]
    # 15/12 (LT 11): se o carimbo já tem uma linha de sócio/representante (ex.: "PROPRIETARIO LEGAL/SÓCIO: JULIO…" com
    # o CPF e o TÍTULO no mesmo texto), EDITA essa linha e a do CPF logo abaixo; nada de escrever outra por cima.
    if editar_socio(nome, cpf, velhos):
        return
    if velhos:
        RES["avisos"].append(u"já havia REPRESENTANTE LEGAL na folha; troquei pelo do cadastro")
        ids = set()
        for t in velhos:
            ids.add(eid(t))
            for o in FilteredElementCollector(doc, FOLHA.Id).OfClass(TextNote).ToElements():
                if eid(o) not in ids and N(o.Text).startswith("CPF") and abs(o.Coord.X - t.Coord.X) < 0.01 and 0 < t.Coord.Y - o.Coord.Y < 0.03:
                    ids.add(eid(o))
        doc.Delete(List[ElementId]([ElementId(i) for i in ids]))
    p1, passo, tam, fonte, fundo = MED
    tt = tipo_carimbo(tam, fonte)
    y1, y2 = p1.Y - passo, p1.Y - 2 * passo
    if fundo is not None and y2 - tam * 1.15 < fundo:
        passo2 = (p1.Y - fundo - tam * 1.2) / 2.0
        if passo2 < tam * 1.1:
            raise Falha(u"não cabem duas linhas abaixo do proprietário no carimbo")
        y1, y2 = p1.Y - passo2, p1.Y - 2 * passo2
    a = linha(tt, XYZ(p1.X, y1, 0), u"REPRESENTANTE LEGAL:", nome.upper())
    b = linha(tt, XYZ(p1.X, y2, 0), u"CPF/CNPJ:", cpf)
    doc.Regenerate()
    if fundo is not None:                      # 11/12: a caixa real do texto é maior que o tamanho da letra
        folga = tam * 0.25
        falta = (fundo + folga) - b.get_BoundingBox(FOLHA).Min.Y
        if falta > 0:
            ElementTransformUtils.MoveElement(doc, b.Id, XYZ(0, falta, 0))
            ElementTransformUtils.MoveElement(doc, a.Id, XYZ(0, falta / 2.0, 0))
            doc.Regenerate()
            if a.get_BoundingBox(FOLHA).Min.Y < b.get_BoundingBox(FOLHA).Max.Y - tam * 0.1:
                raise Falha(u"não cabem duas linhas abaixo do proprietário no carimbo")
    bate = [x for x in colisoes(FOLHA, caixa(a, FOLHA), set([eid(a), eid(b)])) + colisoes(FOLHA, caixa(b, FOLHA), set([eid(a), eid(b)]))]
    if bate:
        RES["avisos"].append(u"as linhas novas encostam em %s — confira o carimbo" % sorted(set(bate))[:5])
    RES["feito"].append(u"carimbo: REPRESENTANTE LEGAL: %s e CPF (%s) abaixo do proprietário (textos %d e %d)" % (
        nome.upper(), re.sub(r"\d(?=\d{2})", "*", cpf), eid(a), eid(b)))
    RES["vistas"].append(eid(FOLHA))
try:
    MED = medir(fam_do_carimbo())          # EditFamily não pode rodar dentro da transação
    transacao(u"Correção prefeitura - representante legal no carimbo", fazer)
    RES["mudou"] = True
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''


# ---- 9. piso tátil no centro da faixa livre (11/12) -------------------------------------------------------------
# Regra do Morais: faixa de acesso 0,80 junto ao lote (linha azul tracejada), faixa de serviço 0,80 junto à guia
# (grama + meio-fio), faixa livre = o resto, com o piso tátil (família DIRECIONAL) no centro. Cotas 80 / livre / 80.
PISO = r'''
v = achar_vista([ViewType.FloorPlan], u"PLANTA BAIXA")
ACESSO = float(PARAMS.get("acesso") or 0.80) * M
SERVICO = float(PARAMS.get("servico") or 0.80) * M
TOL = 0.01 * M
def br(x, casas=2):
    return ((u"%%.%df" % casas) % x).replace(u".", u",")
def bb(e):
    b = e.get_BoundingBox(v)
    return b
def tatis():
    out = []
    for e in FilteredElementCollector(doc, v.Id).OfClass(FamilyInstance).ToElements():
        nm = N(e.Name) + " " + N(e.Symbol.FamilyName)
        if ("DIRECIONAL" in nm or "TATIL" in nm) and bb(e) is not None:
            out.append(e)
    return out
def paredes_centro():
    xs, ys = [], []
    for w in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Walls).WhereElementIsNotElementType().ToElements():
        b = bb(w)
        if b is not None:
            xs += [b.Min.X, b.Max.X]
            ys += [b.Min.Y, b.Max.Y]
    return XYZ((min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2, 0)
def fazer():
    if v is None:
        raise Falha(u"não achei a PLANTA BAIXA na prancha")
    RES["vistas"].append(eid(v))
    ts = tatis()
    if not ts:
        raise Falha(u"não achei o piso tátil (família DIRECIONAL/TÁTIL) na planta baixa")
    t0 = bb(ts[0])
    ao_longo_x = (t0.Max.X - t0.Min.X) >= (t0.Max.Y - t0.Min.Y)
    def c(p):                       # coordenada no sentido da profundidade da calçada
        return p.Y if ao_longo_x else p.X
    def vet(d):
        return XYZ(0, d, 0) if ao_longo_x else XYZ(d, 0, 0)
    ct = (c(t0.Min) + c(t0.Max)) / 2
    meio = (t0.Min + t0.Max) * 0.5
    # calçada: o piso que contém o tátil
    cal = None
    for f in FilteredElementCollector(doc, v.Id).OfClass(Floor).ToElements():
        b = bb(f)
        if b and b.Min.X - TOL <= meio.X <= b.Max.X + TOL and b.Min.Y - TOL <= meio.Y <= b.Max.Y + TOL and "GRAMA" not in N(f.Name):
            prof = c(b.Max) - c(b.Min)
            if 1.5 * M <= prof <= 6 * M and (cal is None or prof < c(bb(cal).Max) - c(bb(cal).Min)):
                cal = f
    if cal is None:
        raise Falha(u"não achei o piso da calçada embaixo do piso tátil")
    bc = bb(cal)
    casa = c(paredes_centro())
    a, b_ = c(bc.Min), c(bc.Max)
    lote, guia = (a, b_) if abs(a - casa) < abs(b_ - casa) else (b_, a)
    s = 1.0 if guia > lote else -1.0
    RES["diag"].append(u"calçada %d: lote %.2f guia %.2f (m)" % (eid(cal), lote / M, guia / M))
    # grama (faixa de serviço): borda do lado do lote
    gr = []
    for f in FilteredElementCollector(doc, v.Id).OfClass(Floor).ToElements():
        if "GRAMA" not in N(f.Name):
            continue
        sk = doc.GetElement(f.SketchId)
        for arr in sk.Profile:
            pts = [cv.GetEndPoint(0) for cv in arr]
            cs = [c(p) for p in pts]
            if all(min(lote, guia) - TOL <= x <= max(lote, guia) + TOL for x in cs):
                gr.append(min(cs) if s > 0 else max(cs))
    alvo_gr = guia - s * SERVICO
    if gr:
        borda = min(gr) if s > 0 else max(gr)
        if abs(borda - alvo_gr) > TOL:
            RES["avisos"].append(u"a faixa de serviço (grama + meio-fio) tem %s m; a regra é %s m — ajuste a grama à mão" % (
                br(abs(guia - borda) / M), br(SERVICO / M)))
    else:
        borda = alvo_gr
        RES["avisos"].append(u"não achei a grama na calçada; contei a faixa de serviço com %s m" % br(SERVICO / M))
    alvo_ac = lote + s * ACESSO
    centro = (alvo_ac + borda) / 2
    # 1. linha da faixa de acesso
    linhas = []
    for e in FilteredElementCollector(doc, v.Id).OfClass(CurveElement).ToElements():
        try:
            cv = e.GeometryCurve
        except Exception:
            continue
        if not isinstance(cv, Line):
            continue
        p, q = cv.GetEndPoint(0), cv.GetEndPoint(1)
        if abs(c(p) - c(q)) > TOL or (abs(p.X - q.X) if ao_longo_x else abs(p.Y - q.Y)) < 1.0 * M:
            continue
        y = c(p)
        if min(lote, ct) + TOL < y < max(lote, ct) - TOL:
            linhas.append(e)
    if not linhas:
        raise Falha(u"não achei a linha da faixa de acesso entre o lote e o piso tátil")
    for e in linhas:
        d = alvo_ac - c(e.GeometryCurve.GetEndPoint(0))
        if abs(d) > 1e-6:
            ElementTransformUtils.MoveElement(doc, e.Id, vet(d))
            RES["feito"].append(u"linha da faixa de acesso %d: %s m do lote" % (eid(e), br(ACESSO / M)))
    # 2. piso tátil no centro da faixa livre
    for t in ts:
        bt = bb(t)
        d = centro - (c(bt.Min) + c(bt.Max)) / 2
        if abs(d) > 0.002 * M:
            ElementTransformUtils.MoveElement(doc, t.Id, vet(d))
            RES["feito"].append(u"piso tátil %d movido %s cm para o centro da faixa livre" % (eid(t), br(abs(d) / M * 100, 0)))
        else:
            RES["feito"].append(u"piso tátil %d já estava no centro da faixa livre" % eid(t))
    # 3. texto FAIXA DE ACESSO: centrado entre a linha de cota mais próxima e a linha nova da faixa de acesso
    #    (11/12: a linha nova passava por cima do texto; buscar "lugar livre" jogava o texto em cima dos números)
    doc.Regenerate()
    kc = None
    for dm in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
        try:
            cv = dm.Curve
            if abs(cv.Direction.Y if ao_longo_x else cv.Direction.X) > 0.01:
                continue
            k = c(cv.Origin)
        except Exception:
            continue
        if min(lote, alvo_ac) < k < max(lote, alvo_ac) and (kc is None or abs(k - alvo_ac) < abs(kc - alvo_ac)):
            kc = k
    for tn in textos(v):
        if "FAIXA DE ACESSO" not in N(tn.Text):
            continue
        btx = bb(tn)
        cm = (c(btx.Min) + c(btx.Max)) / 2
        try:                            # a caixa do Revit é maior que as letras: usa a altura do tipo × escala
            meia = tn.TextNoteType.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble() * v.Scale * 0.6
        except Exception:
            meia = (c(btx.Max) - c(btx.Min)) / 2
        if kc is not None and abs(alvo_ac - kc) / 2 >= meia + 0.02 * M:
            alvo = (kc + alvo_ac) / 2
        else:
            alvo = (lote + alvo_ac) / 2
            RES["avisos"].append(u"o texto FAIXA DE ACESSO (%d) ficou no meio da faixa; confira se encosta na cota" % eid(tn))
        if abs(alvo - cm) > 0.005 * M:
            ElementTransformUtils.MoveElement(doc, tn.Id, vet(alvo - cm))
        # ao longo da calçada: longe das pontas (lá ficam as notas "NÃO HAVERÁ DESNÍVEL")
        def ao_longo(p):
            return p.X if ao_longo_x else p.Y
        ini, fim_ = ao_longo(bc.Min) + 1.0 * M, ao_longo(bc.Max) - 1.0 * M
        bt2 = bb(tn)
        a0, a1 = ao_longo(bt2.Min), ao_longo(bt2.Max)
        d = (ini - a0) if a0 < ini else ((fim_ - a1) if a1 > fim_ else 0.0)
        if abs(d) > 1e-6:
            ElementTransformUtils.MoveElement(doc, tn.Id, XYZ(d, 0, 0) if ao_longo_x else XYZ(0, d, 0))
    doc.Regenerate()
    # 4. cotas: referências dentro da calçada só na linha de acesso, na grama e no tátil
    opt = Options()
    opt.ComputeReferences = True
    opt.View = v
    face_gr = None
    for g in cal.get_Geometry(opt):
        if not isinstance(g, Solid):
            continue
        for fc in g.Faces:
            if isinstance(fc, PlanarFace):
                n = fc.FaceNormal
                if abs((n.Y if ao_longo_x else n.X)) > 0.99 and abs(c(fc.Origin) - borda) < TOL:
                    face_gr = fc.Reference
    ref_ac = linhas[0].GeometryCurve.Reference
    ids_t = set(eid(t) for t in ts) | set(eid(e) for e in linhas)
    for dm in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
        try:
            dl = dm.Curve.Direction
        except Exception:
            continue
        if abs(dl.Y if ao_longo_x else dl.X) < 0.99 or dm.NumberOfSegments < 1:
            continue
        segs = list(dm.Segments)
        pos = [segs[0].Origin - dl * (segs[0].Value / 2.0)] + [sg.Origin + dl * (sg.Value / 2.0) for sg in segs]
        refs = list(dm.References)
        if len(refs) != len(pos):
            continue
        ruins = [i for i in range(len(refs)) if min(lote, guia) + TOL < c(pos[i]) < max(lote, guia) - TOL
                 and iv(refs[i].ElementId) not in ids_t
                 and abs(c(pos[i]) - borda) > TOL and abs(c(pos[i]) - alvo_ac) > TOL]
        if not ruins:
            continue
        if face_gr is None:
            RES["avisos"].append(u"a cota %d mede pontos errados na calçada e não achei a borda da grama para refazer" % eid(dm))
            continue
        novas = ReferenceArray()
        tem_gr = tem_ac = False
        for i, r in enumerate(refs):
            if i in ruins:
                continue
            tem_ac = tem_ac or iv(r.ElementId) in set(eid(e) for e in linhas)
            tem_gr = tem_gr or abs(c(pos[i]) - borda) <= TOL
            novas.Append(r)
        if not tem_gr:
            novas.Append(face_gr)
        if not tem_ac:
            novas.Append(ref_ac)
        velha = eid(dm)
        nova = doc.Create.NewDimension(v, dm.Curve, novas, dm.DimensionType)
        doc.Delete(dm.Id)
        RES["feito"].append(u"cota %d refeita (%d) medindo acesso %s / livre %s / serviço %s" % (
            velha, eid(nova), br(ACESSO / M), br(abs(borda - alvo_ac) / M), br(abs(guia - borda) / M)))
    return True
try:
    transacao(u"Correção prefeitura - piso tátil no centro da faixa livre", fazer)
    RES["mudou"] = True
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''


# ---- 10. fachada lateral de aprovação (11/12) -------------------------------------------------------------------
# Erro que o dono apontou: a vista olhava a parede cega da divisa e o robô antigo ocultou as camadas da parede,
# mostrando o interior. Certo: a lateral vista de FORA, do afastamento lateral, olhando a parede com janelas;
# paredes da casa visíveis; ocultos só os itens pós habite-se e os muros acima de 2,30 (com a linha a 2,30).
# O marcador antigo não se move pela API: cria-se uma elevação nova e troca-se na prancha (a antiga fica guardada).
FACHADA = r'''
import math
from System.Collections.Generic import List
v = achar_vista([ViewType.Elevation], u"FACHADA LATERAL")
POS = (u"TELHADO DE CONCRETO", u"MADEIRAMENTO", u"VIGOTA", u"CAIBRIM", u"CALHA")
CAT_POS = (BuiltInCategory.OST_CurtainWallPanels, BuiltInCategory.OST_CurtainWallMullions,
           BuiltInCategory.OST_CurtaSystemFaceManager, BuiltInCategory.OST_Fascia, BuiltInCategory.OST_Gutter,
           BuiltInCategory.OST_RoofSoffit, BuiltInCategory.OST_EdgeSlab)
def eixo(p):                     # coordenada no sentido do olhar (perpendicular à fachada)
    d = v.ViewDirection
    return p.X * d.X + p.Y * d.Y
def paredes_altas():
    out = []
    for w in FilteredElementCollector(doc).OfClass(Wall).ToElements():
        b = w.get_BoundingBox(None)
        if b is None or (b.Max.Z - b.Min.Z) < 2.5 * M:
            continue
        cv = getattr(w.Location, "Curve", None)
        if cv is None or not isinstance(cv, Line):
            continue
        d = cv.Direction
        if abs(d.X * v.ViewDirection.X + d.Y * v.ViewDirection.Y) > 0.05 or cv.Length < 1.5 * M:
            continue                 # só paredes paralelas ao plano da fachada
        out.append((w, min(eixo(b.Min), eixo(b.Max)), max(eixo(b.Min), eixo(b.Max))))
    return out
def aberturas():
    out = []
    for cat in (BuiltInCategory.OST_Windows, BuiltInCategory.OST_Doors):
        for e in FilteredElementCollector(doc).OfCategory(cat).WhereElementIsNotElementType().ToElements():
            h = getattr(e, "Host", None)
            if isinstance(h, Wall):
                out.append(h.Id.Value)
    return out
def fazer():
    global v
    if v is None:
        raise Falha(u"não achei a FACHADA LATERAL na prancha")
    RES["vistas"].append(eid(v))
    mk = None
    for m in FilteredElementCollector(doc).OfClass(ElevationMarker).ToElements():
        for i in range(4):
            try:
                if m.GetViewId(i).Value == v.Id.Value:
                    mk = m
            except Exception:
                pass
    if mk is None:
        raise Falha(u"não achei o marcador da fachada lateral")
    ps = paredes_altas()
    com_ab = set(aberturas())
    obs = eixo(v.Origin)             # o observador está em "obs"; olha para valores MENORES do eixo
    # 1. a primeira parede que a vista encontra tem janela/porta? se não, é parede cega: virar a fachada
    frente = sorted([p for p in ps if p[2] <= obs + 0.01 * M], key=lambda p: -p[2])
    if not frente:
        raise Falha(u"a fachada lateral não encontra nenhuma parede")
    face = frente[0][2]
    cegas = [p for p in frente if abs(p[2] - face) < 0.35 * M]
    tem = any(p[0].Id.Value in com_ab for p in cegas)
    RES["diag"].append(u"face vista a %.2f m: %s" % (face / M, "com aberturas" if tem else "cega"))
    if tem:
        RES["feito"].append(u"a fachada lateral já olha para o lado com janelas")
    else:
        # a casa = os ambientes internos encadeados a partir da parede cega (descoberto/permeável não conta)
        amb = []
        for r in FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).ToElements():
            try:
                if r.Area <= 0:
                    continue
                nm = N(r.get_Parameter(BuiltInParameter.ROOM_NAME).AsString())
            except Exception:
                continue
            if "DESCOBERT" in nm or "PERMEAVEL" in nm or "CALCADA" in nm:
                continue
            rb = r.get_BoundingBox(None)
            if rb:
                amb.append((min(eixo(rb.Min), eixo(rb.Max)), max(eixo(rb.Min), eixo(rb.Max))))
        lo = None
        for a_, b_ in amb:
            if b_ >= face - 0.6 * M:
                lo = a_ if lo is None else min(lo, a_)
        if lo is None:
            raise Falha(u"não achei os ambientes da casa junto da parede cega")
        mudou_ = True
        while mudou_:
            mudou_ = False
            for a_, b_ in amb:
                if a_ < lo and b_ > lo + 0.05 * M:
                    lo, mudou_ = a_, True
        lado = [p for p in ps if abs(p[2] - lo) < 0.4 * M]
        if not lado:
            raise Falha(u"não achei a parede externa do outro lado da casa")
        if not any(p[0].Id.Value in com_ab for p in lado):
            raise Falha(u"as duas laterais da casa são cegas (sem janela nem porta) — confira qual lateral a prefeitura quer")
        face_ab = min(p[1] for p in lado)               # face externa do lado aberto
        viz = [p for p in ps if p[2] <= face_ab - 0.3 * M]
        limite = max([p[2] for p in viz]) if viz else face_ab - 1.5 * M
        plano = (limite + face_ab) / 2.0                 # no meio do afastamento lateral
        RES["diag"].append(u"lado aberto a %.2f m; vizinho a %.2f m; plano novo a %.2f m" % (face_ab / M, limite / M, plano / M))
        # o marcador antigo não se move pela API: cria uma elevação nova no afastamento e troca na prancha
        planta = achar_vista([ViewType.FloorPlan], u"PLANTA BAIXA")
        if planta is None:
            raise Falha(u"não achei a PLANTA BAIXA para criar a elevação nova")
        D = v.ViewDirection                     # aponta para o observador; o novo olha ao contrário
        o = v.Origin
        base = XYZ(o.X - D.X * (eixo(o) - plano), o.Y - D.Y * (eixo(o) - plano), o.Z)   # eixo(base) = plano
        mk2 = ElevationMarker.CreateElevationMarker(doc, v.GetTypeId(), base, v.Scale)
        nova = None
        for i in range(4):
            vv = mk2.CreateElevation(doc, planta.Id, i)
            if vv.ViewDirection.DotProduct(D) < -0.99:
                nova = vv
                break
            doc.Delete(vv.Id)
        if nova is None:
            raise Falha(u"não consegui criar a elevação virada")
        doc.Regenerate()
        # plano da vista nova: o marcador pode deixar o plano fora do ponto pedido; acerta pelo próprio marcador
        ox = nova.Origin
        falta = (plano - (ox.X * D.X + ox.Y * D.Y))
        if abs(falta) > 0.01 * M:
            ElementTransformUtils.MoveElement(doc, mk2.Id, XYZ(D.X * falta, D.Y * falta, 0))
            doc.Regenerate()
        nova.Scale = v.Scale
        if v.ViewTemplateId.Value > 0:
            nova.ViewTemplateId = v.ViewTemplateId
        nova.CropBoxActive = True
        Rn = nova.RightDirection
        us = []
        for w, a_, b_ in ps:
            bb_ = w.get_BoundingBox(None)
            for q in (bb_.Min, bb_.Max):
                us.append((q.X - nova.Origin.X) * Rn.X + (q.Y - nova.Origin.Y) * Rn.Y)
        cb, cv0 = nova.CropBox, v.CropBox
        cb.Min = XYZ(min(us) - 1.0 * M, cv0.Min.Y + (o.Z - nova.Origin.Z), cb.Min.Z)
        cb.Max = XYZ(max(us) + 1.0 * M, cv0.Max.Y + (o.Z - nova.Origin.Z), cb.Max.Z)
        nova.CropBox = cb
        pf = nova.get_Parameter(BuiltInParameter.VIEWER_BOUND_OFFSET_FAR)
        if pf and not pf.IsReadOnly:
            pf.Set((face - face_ab) + (face_ab - plano) + 1.0 * M)
        # o que estava oculto na antiga (terreno, fossa...) continua oculto, menos parede/porta/janela
        ocultas = List[ElementId]()
        for e in FilteredElementCollector(doc).WhereElementIsNotElementType().ToElements():
            try:
                if e.Category and e.CanBeHidden(v) and e.IsHidden(v) and e.Category.Id.Value not in (
                        int(BuiltInCategory.OST_Walls), int(BuiltInCategory.OST_Doors), int(BuiltInCategory.OST_Windows)) \
                        and e.CanBeHidden(nova):
                    ocultas.Add(e.Id)
            except Exception:
                pass
        if ocultas.Count:
            nova.HideElements(ocultas)
        # troca na prancha, mesmo lugar e mesmo tipo de título; a antiga fica guardada com outro nome
        for vpid in FOLHA.GetAllViewports():
            vp = doc.GetElement(vpid)
            if vp.ViewId.Value == v.Id.Value:
                centro, tipo = vp.GetBoxCenter(), vp.GetTypeId()
                nome = v.Name
                doc.Delete(vp.Id)
                v.Name = nome + u" - ANTES DO ROBO"
                nova.Name = nome
                vp2 = Viewport.Create(doc, FOLHA.Id, nova.Id, centro)
                vp2.ChangeTypeId(tipo)
                break
        RES["diag"].append(u"vista nova %d (plano a %.2f m); a antiga %d ficou fora da prancha" % (eid(nova), plano / M, eid(v)))
        RES["vistas"] = [eid(nova)]
        v = nova
        RES["feito"].append(u"fachada lateral virada para o lado com janelas (afastamento lateral), sem cortar ambientes")
    # 2. mostra paredes, portas e janelas que estavam ocultas nesta vista
    mostrar = List[ElementId]()
    for cat in (BuiltInCategory.OST_Walls, BuiltInCategory.OST_Doors, BuiltInCategory.OST_Windows):
        for e in FilteredElementCollector(doc).OfCategory(cat).WhereElementIsNotElementType().ToElements():
            try:
                if e.IsHidden(v) and not any(k in N(e.Name) for k in POS):
                    mostrar.Add(e.Id)
            except Exception:
                pass
    if mostrar.Count:
        v.UnhideElements(mostrar)
        RES["feito"].append(u"%d parede(s)/porta(s)/janela(s) voltaram a aparecer" % mostrar.Count)
    # 3. oculta o que é pós habite-se
    ocultar = List[ElementId]()
    desc = []                        # ambientes aprovados como descobertos: telhado em cima é pós habite-se
    for r in FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).ToElements():
        try:
            if r.Area > 0 and "DESCOBERT" in N(r.get_Parameter(BuiltInParameter.ROOM_NAME).AsString()):
                rb = r.get_BoundingBox(None)
                if rb:
                    desc.append(rb)
        except Exception:
            pass
    for e in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Roofs).WhereElementIsNotElementType().ToElements():
        b = e.get_BoundingBox(None)
        if b is None:
            continue
        cx, cy = (b.Min.X + b.Max.X) / 2, (b.Min.Y + b.Max.Y) / 2
        if any(rb.Min.X <= cx <= rb.Max.X and rb.Min.Y <= cy <= rb.Max.Y for rb in desc):
            ocultar.Add(e.Id)
    for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
        try:
            if e.Category is None or not e.CanBeHidden(v):
                continue
            nm = N(e.Name)
            cat = e.Category.Id.Value
            if any(k in nm for k in POS) or any(cat == int(c) for c in CAT_POS):
                ocultar.Add(e.Id)
        except Exception:
            pass
    # 4. muros acima de 2,30 m fora da casa: ocultar e desenhar a linha do muro a 2,30 m, fechando na ponta
    R2, O2 = v.RightDirection, v.Origin
    def u(p):
        return (p.X - O2.X) * R2.X + (p.Y - O2.Y) * R2.Y
    casa_u = []
    for r in FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Rooms).ToElements():
        try:
            if r.Area <= 0:
                continue
            nmr = N(r.get_Parameter(BuiltInParameter.ROOM_NAME).AsString())
            if "DESCOBERT" in nmr or "PERMEAVEL" in nmr:
                continue
            rb = r.get_BoundingBox(None)
            fl = sorted([eixo(rb.Min), eixo(rb.Max)])
            if fl[1] < -1e8:
                continue
            casa_u.append(sorted([u(rb.Min), u(rb.Max)]))
        except Exception:
            pass
    vis = set(e.Id.Value for e in FilteredElementCollector(doc, v.Id).OfClass(Wall).ToElements())
    trechos = []
    if casa_u:
        c0, c1 = min(a for a, b in casa_u), max(b for a, b in casa_u)
        for w in FilteredElementCollector(doc, v.Id).OfClass(Wall).ToElements():
            b = w.get_BoundingBox(None)
            if b is None or (b.Max.Z - b.Min.Z) <= 2.35 * M:
                continue
            cv = getattr(w.Location, "Curve", None)
            if cv is None or abs(cv.Direction.DotProduct(R2)) < 0.95:
                continue                                  # só muro paralelo à fachada
            a, bb2 = sorted([u(b.Min), u(b.Max)])
            meio = (a + bb2) / 2
            if c0 + 0.05 * M < meio < c1 - 0.05 * M:
                continue                                  # parede da casa
            ocultar.Add(w.Id)
            trechos.append((a, bb2, b.Min.Z))
    if ocultar.Count:
        v.HideElements(ocultar)
        RES["feito"].append(u"%d elemento(s) pós habite-se ocultos (telhados sobre área descoberta, madeiramento, painéis, bordas, calhas, muros acima de 2,30 m)" % ocultar.Count)
    if trechos:
        def pt(uu, z):
            return XYZ(O2.X + R2.X * uu, O2.Y + R2.Y * uu, z)
        for lado in (-1, 1):
            tt = [t for t in trechos if ((t[0] + t[1]) / 2 < c0) == (lado < 0)]
            if not tt:
                continue
            a, b2 = min(t[0] for t in tt), max(t[1] for t in tt)
            z0 = min(t[2] for t in tt)
            z = z0 + 2.30 * M
            doc.Create.NewDetailCurve(v, Line.CreateBound(pt(a, z), pt(b2, z)))
            ponta = a if lado < 0 else b2
            doc.Create.NewDetailCurve(v, Line.CreateBound(pt(ponta, z0), pt(ponta, z)))
        RES["feito"].append(u"linha do muro a 2,30 m desenhada onde o muro foi ocultado")
    RES["avisos"].append(u"fachada lateral refeita pelo robô: confira contra a planta")
    return True
try:
    transacao(u"Correção prefeitura - fachada lateral de aprovação", fazer)
    RES["mudou"] = True
    RES["status"] = "CONFERIR"
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
'''


# ---- 11. texto de cobertura nos cortes (11/12; refeito 15/12) -------------------------------------------------
# Regra do dono (15/12): onde é telhado, o texto indica o telhado e o tipo ("TELHA FIBROCIMENTO"); onde é laje, um
# texto "LAJE" na laje. Nada de "TELHA + LAJE" junto. O texto que já existe vira o da telha (a telha vem do telhado
# embaixo do texto no corte; sem telhado, da seta de inclinação mais próxima); sobre laje sem telhado ele vira
# "LAJE". Cada laje do corte ganha um "LAJE" logo abaixo dela, num lugar sem texto, cota, etiqueta nem parede.
COB_FUNCS = r"""
class Rotulo(object):
    # texto solto (TextNote) ou parâmetro de texto de uma anotação (ex.: MATERIAL da CALHAS), com a mesma cara
    def __init__(self, e, p, v):
        self.e, self.p, self.Id = e, p, e.Id
        self.TextNoteType = e.TextNoteType if p is None else None
        if p is None:
            self.Coord = e.Coord
        else:
            b = e.get_BoundingBox(v)
            self.Coord = (b.Min + b.Max) / 2.0 if b else None
    @property
    def Text(self):
        return self.e.Text if self.p is None else (self.p.AsString() or u"")
    @Text.setter
    def Text(self, t):
        if self.p is None:
            self.e.Text = t
        else:
            self.p.Set(t)

def telha_do_nome(nm):
    nm = N(nm)
    for k, t in ((u"FIBROCIMENTO", u"TELHA FIBROCIMENTO"), (u"CONCRETO", u"TELHA DE CONCRETO"),
                 (u"CERAMIC", u"TELHA CERÂMICA"), (u"SANDUICHE", u"TELHA SANDUÍCHE"), (u"METALIC", u"TELHA METÁLICA"),
                 (u"TERMOACUST", u"TELHA TERMOACÚSTICA")):
        if k in nm:
            return t
    return None
def setas():
    out = []
    for e in FilteredElementCollector(doc).OfClass(FamilyInstance).ToElements():
        fn = N(e.Symbol.FamilyName)
        if "SETA" in fn and "INCLIN" in fn:
            p = e.LookupParameter("MATERIAL")
            m = p.AsString() if p else None
            if m and getattr(e.Location, "Point", None):
                out.append((e.Location.Point, m))
    return out
def lajes(v, u):
    # pisos altos (laje de forro/cobertura) que aparecem no corte: (u0, u1, z_baixo, z_cima, elemento)
    out = []
    for f in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Floors).WhereElementIsNotElementType().ToElements():
        b = f.get_BoundingBox(None)
        if b is None or b.Max.Z < 2.0 * M:
            continue
        Dv, o = v.ViewDirection, v.Origin
        pr = sorted([b.Min.X * Dv.X + b.Min.Y * Dv.Y, b.Max.X * Dv.X + b.Max.Y * Dv.Y])
        if not (pr[0] - 0.05 * M <= o.X * Dv.X + o.Y * Dv.Y <= pr[1] + 0.05 * M):
            continue                                    # 20/12: laje vista ao fundo (a outra casa) não ganha texto
        a, c = sorted([u(b.Min), u(b.Max)])
        out.append((a, c, b.Min.Z, b.Max.Z, f))
    return out
def ocupados(v, u):
    # retângulos (u0, z0, u1, z1) de texto, cota, etiqueta, parede, porta e janela no corte
    out = []
    for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
        if e.Category is None:
            continue
        c = iv(e.Category.Id)
        if not (isinstance(e, (TextNote, Dimension, IndependentTag, SpatialElementTag)) or c in (
                int(BuiltInCategory.OST_Walls), int(BuiltInCategory.OST_Doors), int(BuiltInCategory.OST_Windows),
                int(BuiltInCategory.OST_GenericAnnotation), int(BuiltInCategory.OST_RoomTags))):
            continue
        if c == int(BuiltInCategory.OST_Walls):
            cv = getattr(e.Location, "Curve", None)       # parede ao fundo (ao longo do corte) pode ficar atrás
            R = v.RightDirection                          # do texto; só a parede CORTADA atrapalha
            if isinstance(cv, Line) and abs(cv.Direction.X * R.X + cv.Direction.Y * R.Y) > 0.3:
                continue
        b = e.get_BoundingBox(v)
        if b is None:
            continue
        a, d = sorted([u(b.Min), u(b.Max)])
        out.append((a, b.Min.Z, d, b.Max.Z))
    return out
def ponto(v, uu, z):
    # ponto no plano do corte com coordenada horizontal uu (ao longo de RightDirection) e altura z
    R, o = v.RightDirection, v.Origin
    u0 = o.X * R.X + o.Y * R.Y
    return XYZ(o.X + R.X * (uu - u0), o.Y + R.Y * (uu - u0), z)
def por_laje(v, u, tipo, la, ocup):
    a, c, zb, zt, f = la
    for tn in textos(v):
        if N(tn.Text).strip() == u"LAJE" and a - 0.2 * M <= u(tn.Coord) <= c + 0.2 * M and abs(tn.Coord.Z - zb) < 1.0 * M:
            return u"%s: já tinha o texto LAJE" % v.Name
    h = tipo.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble() * v.Scale
    w, alto, gap = 4 * h * 0.8, h * 1.3, 0.06 * M
    zt_txt = zb - gap
    passo = 0.15 * M
    meio = (a + c) / 2
    cands = []
    x = a + 0.15 * M
    while x + w < c - 0.15 * M:
        cands.append((abs(x + w / 2 - meio), x))
        x += passo
    cands.sort()
    for d, x in cands:
        r = (x - 0.05 * M, zt_txt - alto - 0.05 * M, x + w + 0.05 * M, zt_txt + 0.02 * M)
        if any(r[0] < o[2] and o[0] < r[2] and r[1] < o[3] and o[1] < r[3] for o in ocup):
            continue
        tn = TextNote.Create(doc, v.Id, ponto(v, x, zt_txt), u"LAJE", tipo.Id)
        try:
            tn.HorizontalAlignment = HorizontalTextAlignment.Left
        except Exception:
            pass
        ocup.append(r)
        return u"%s: texto 'LAJE' na laje (%s)" % (v.Name, f.Name)
    RES["avisos"].append(u"%s: não achei lugar livre embaixo da laje para escrever LAJE — incluir à mão" % v.Name)
    return None
def fazer():
    cortes = [vv for vv in vistas_na_folha() if vv.ViewType == ViewType.Section]
    if not cortes:
        raise Falha(u"não achei corte na prancha")
    st = setas()
    for v in cortes:
        R = v.RightDirection
        def u(p):
            return None if p is None else p.X * R.X + p.Y * R.Y
        tel = []
        for r in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Roofs).WhereElementIsNotElementType().ToElements():
            t = telha_do_nome(r.Name)
            b = r.get_BoundingBox(None)
            if t and b and "TELHADO" in N(r.Name):
                a, c = sorted([u(b.Min), u(b.Max)])
                tel.append((a, c, t))
        ls = lajes(v, u)
        def cobre(t):
            t = N(t).strip()
            return "ACABAMENTO" in t or "TELHA" in t or ("LAJE" in t and t != u"LAJE")
        alvo = [Rotulo(tn, None, v) for tn in textos(v) if cobre(tn.Text)]
        # 15/12 (LT 11): o dizer da telha também vem no parâmetro MATERIAL da anotação genérica CALHAS, não só em texto
        for e in FilteredElementCollector(doc, v.Id).OfClass(FamilyInstance).ToElements():
            for p in e.Parameters:
                if p.StorageType == StorageType.String and not p.IsReadOnly and p.Element.Id == e.Id and cobre(p.AsString() or u""):
                    alvo.append(Rotulo(e, p, v))
        if not alvo and not ls:
            RES["avisos"].append(u"%s não tem texto de cobertura nem laje — incluir à mão" % v.Name)
            continue
        RES["vistas"].append(eid(v))
        tipo = None
        for tn in alvo:
            tipo = tipo or tn.TextNoteType
            x = u(tn.Coord)
            if x is None:
                RES["avisos"].append(u"não achei a posição do texto %d do %s" % (eid(tn), v.Name))
                continue
            em = [t for a, c, t in tel if a - 0.1 * M <= x <= c + 0.1 * M]
            if not em and any(a - 0.1 * M <= x <= c + 0.1 * M for a, c, zb, zt, f in ls):
                em = [u"LAJE"]                      # sobre laje sem telhado
            if not em and tel:
                em = [min(tel, key=lambda q: min(abs(q[0] - x), abs(q[1] - x)))[2]]
            if not em and st:
                m = min(st, key=lambda q: abs(u(q[0]) - x))[1]
                em = [telha_do_nome(m) or (m if N(m).startswith("TELHA") else u"TELHA " + m)]
            if not em:
                RES["avisos"].append(u"não achei o tipo de telha para o texto %d do %s" % (eid(tn), v.Name))
                continue
            novo = em[0]
            velho = tn.Text.strip()
            if N(velho) == N(novo) or N(novo) in N(velho):
                # 21/12 (LT 15): "TELHA FIBROCIMENTO / INCLINAÇÃO 10%" já diz a telha — rodar de novo não pode cortar a inclinação
                RES["feito"].append(u"%s: texto %d já dizia %s" % (v.Name, eid(tn), novo))
                continue
            tn.Text = novo
            RES["feito"].append(u"%s: '%s' → '%s'" % (v.Name, velho, novo))
            RES["mudou"] = True
        if tipo is None:
            t0 = textos(v)
            tipo = t0[0].TextNoteType if t0 else doc.GetElement(doc.GetDefaultElementTypeId(ElementTypeGroup.TextNoteType))
        ocup = ocupados(v, u)
        for la in ls:
            if not any(a - 0.1 * M <= (la[0] + la[1]) / 2 <= c + 0.1 * M or (a < la[1] and la[0] < c) for a, c, t in tel):
                continue                            # laje sem telhado: o texto de cima já virou LAJE
            r = por_laje(v, u, tipo, la, ocup)
            if r:
                RES["feito"].append(r)
                if u"já tinha" not in r:
                    RES["mudou"] = True
    return True
"""
COBERTURA = COB_FUNCS + r"""
try:
    transacao(u"Correção prefeitura - texto de cobertura nos cortes", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


# ---- 12. projeção da vaga (15/12) --------------------------------------------------------------------------------
# "Indicar projeção da garagem com 2,50x5,00 (casa 01 continua com 4,80)". A projeção é um retângulo de linhas de
# detalhe (estilo PROJEÇÃO…) com o texto VAGA… dentro. O lado do fundo (junto da casa) fica; anda o lado do texto
# (o da rua), e o texto anda junto. Se a outra vaga já está certa, o fundo é alinhado com ela. As cotas que pegam
# nas linhas acompanham sozinhas.


# ---- 13. elementos de cobertura nos cortes (20/12) ---------------------------------------------------------------
# "Indicar os elementos de cobertura nos cortes (laje, rufos, calhas, tipo de telhado, inclinação do telhado)".
# Faz primeiro o mesmo da texto_corte_cobertura (telha certa, LAJE na laje) e depois, em cada corte da prancha:
# tipo de telha + inclinação em cima de cada telhado; CALHA e RUFO (com seta) só onde o corte pega a peça do modelo
# (20/12: texto solto, sem peça, não vale). O que já está escrito fica; só entra o que falta, em lugar livre.
COBERTURA_EL = r"""
def faixa_crop(v):
    cb = v.CropBox
    T = cb.Transform
    R = v.RightDirection
    us, zs = [], []
    for x in (cb.Min.X, cb.Max.X):
        for y in (cb.Min.Y, cb.Max.Y):
            p = T.OfPoint(XYZ(x, y, cb.Min.Z))
            us.append(p.X * R.X + p.Y * R.Y)
            zs.append(p.Z)
    return min(us), max(us), min(zs), max(zs)
def tipo_mais_usado(v):
    cont = {}
    for t in textos(v):
        k = iv(t.TextNoteType.Id)
        cont[k] = cont.get(k, 0) + 1
    if cont:
        return doc.GetElement(ElementId(max(cont, key=lambda k: cont[k])))
    return doc.GetElement(doc.GetDefaultElementTypeId(ElementTypeGroup.TextNoteType))
def inclinacao_txt(r):
    p = r.get_Parameter(BuiltInParameter.ROOF_SLOPE)
    try:
        x = p.AsDouble() if p else 0
    except Exception:
        x = 0
    if not x:
        return None
    s = (u"%.1f" % (x * 100)).replace(u".", u",")
    if s.endswith(u",0"):
        s = s[:-2]
    return u"INCLINAÇÃO %s%%" % s
def escrever(v, u, tipo, texto, xs, ztops, ocup, lim):
    # tenta cada altura (topo do texto) e cada posição x (começo); devolve True se coube sem encostar em nada
    h = tipo.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble() * v.Scale
    linhas = texto.split(u"\r")
    w, alto = max(len(t) for t in linhas) * h * 0.78, len(linhas) * h * 1.3
    u0, u1, z0, z1 = lim
    for ztop, x in [(zz, xx) for zz in (ztops if isinstance(ztops, (list, tuple)) else [ztops]) for xx in xs]:
        r = (x - 0.05 * M, ztop - alto - 0.04 * M, x + w + 0.05 * M, ztop + 0.04 * M)
        if r[0] < u0 or r[2] > u1 or r[1] < z0 or r[3] > z1:
            continue
        if any(r[0] < o[2] and o[0] < r[2] and r[1] < o[3] and o[1] < r[3] for o in ocup):
            continue
        tn = TextNote.Create(doc, v.Id, ponto(v, x, ztop), texto, tipo.Id)
        try:
            tn.HorizontalAlignment = HorizontalTextAlignment.Left
        except Exception:
            pass
        ocup.append(r)
        return tn
    return None
def perto(v, u, chave, a, c, zb, zt):
    for t in textos(v):
        if chave in N(t.Text) and a <= u(t.Coord) <= c and zb <= t.Coord.Z <= zt:
            return t
    return None
def elementos():
    for v in [vv for vv in vistas_na_folha() if vv.ViewType == ViewType.Section]:
        R = v.RightDirection
        def u(p):
            return None if p is None else p.X * R.X + p.Y * R.Y
        lim = faixa_crop(v)
        tipo = tipo_mais_usado(v)
        h = tipo.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble() * v.Scale
        ocup = ocupados(v, u)
        passo = 0.15 * M
        tel = []
        for r in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Roofs).WhereElementIsNotElementType().ToElements():
            t = telha_do_nome(r.Name)
            b = r.get_BoundingBox(None)
            if not t or b is None or "TELHADO" not in N(r.Name):
                continue
            try:
                if r.IsHidden(v):
                    continue
            except Exception:
                pass
            a, c = sorted([u(b.Min), u(b.Max)])
            if c < lim[0] or a > lim[1]:
                continue
            Dv, o = v.ViewDirection, v.Origin
            pr = sorted([b.Min.X * Dv.X + b.Min.Y * Dv.Y, b.Max.X * Dv.X + b.Max.Y * Dv.Y])
            if not (pr[0] - 0.05 * M <= o.X * Dv.X + o.Y * Dv.Y <= pr[1] + 0.05 * M):
                continue                                    # telhado visto ao fundo, não cortado
            if any(abs(a - q[0]) < 0.3 * M and abs(c - q[1]) < 0.3 * M and q[4] == t for q in tel):
                continue                                    # a outra casa, igual, atrás no corte
            tel.append((a, c, b.Min.Z, b.Max.Z, t, inclinacao_txt(r)))
        mexeu = False
        for a, c, zb, zt, t, incl in tel:
            dizer = t + ((u"\r" + incl) if incl else u"")
            achado = perto(v, u, u"TELHA", a - 0.2 * M, c + 0.2 * M, zb - 1.0 * M, zt + 1.5 * M)
            if achado is not None:
                if incl and u"%" not in achado.Text:
                    velho = achado.Text.strip()
                    achado.Text = velho + u" - " + incl
                    RES["feito"].append(u"%s: '%s' → '%s'" % (v.Name, velho, achado.Text.strip()))
                    mexeu = True
                continue
            meio = (a + c) / 2
            larg = max(len(x) for x in dizer.split(u"\r")) * h * 0.78
            xs = sorted([a - 0.8 * M + i * passo for i in range(int(max(0, (c - a + 1.6 * M) / passo)) + 1)],
                        key=lambda x: abs(x + larg / 2 - meio))
            alto = len(dizer.split(u"\r")) * h * 1.3
            niveis = [zt + 0.10 * M + alto + i * 0.2 * M for i in range(8)] + [zb - 0.15 * M - i * 0.2 * M for i in range(6)]
            if escrever(v, u, tipo, dizer, xs, niveis, ocup, lim) is not None:
                RES["feito"].append(u"%s: '%s' no telhado" % (v.Name, dizer.replace(u"\r", u" - ")))
                mexeu = True
            else:
                RES["avisos"].append(u"%s: não achei lugar livre para escrever '%s' — incluir à mão" % (v.Name, dizer.replace(u"\r", u" - ")))
        # 20/12: CALHA e RUFO só onde o corte pega a peça do modelo (cortada pelo plano), com seta apontando para ela.
        # Peça vista ao fundo ou que não existe no modelo não ganha texto solto — vira aviso para a equipe.
        Dv, o = v.ViewDirection, v.Origin
        plano = o.X * Dv.X + o.Y * Dv.Y
        def cortada(b):
            pr = sorted([b.Min.X * Dv.X + b.Min.Y * Dv.Y, b.Max.X * Dv.X + b.Max.Y * Dv.Y])
            return pr[0] - 0.02 * M <= plano <= pr[1] + 0.02 * M
        def pecas(eh):
            out = []
            for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
                if e.Category is None or not eh(e):
                    continue
                b = e.get_BoundingBox(None)
                if b is None or not cortada(b):
                    continue
                try:
                    if e.IsHidden(v):
                        continue
                except Exception:
                    pass
                a, c = sorted([u(b.Min), u(b.Max)])
                if c < lim[0] or a > lim[1] or any(abs((a + c) / 2 - q[0]) < 0.4 * M for q in out):
                    continue
                out.append(((a + c) / 2, (b.Min.Z + b.Max.Z) / 2, b.Max.Z))
            return out
        def nome_de(e):
            try:
                n = N(e.Name)
            except Exception:
                n = u""
            try:
                n += u" " + N(e.Symbol.FamilyName)
            except Exception:
                pass
            return n
        cat_calha = int(BuiltInCategory.OST_Gutter)
        calhas = pecas(lambda e: iv(e.Category.Id) == cat_calha or u"CALHA" in nome_de(e))
        rufos = pecas(lambda e: u"RUFO" in nome_de(e))
        def rotular(nome, lista, perto_de):
            if not lista:
                if perto_de:
                    RES["avisos"].append(u"%s: o corte não pega nenhuma peça de %s do modelo (cortada) — se a prefeitura pede, "
                                         u"desenhar e indicar à mão" % (v.Name, nome))
                return False
            fez = False
            for uc, zc, zt in lista:
                ja = perto(v, u, N(nome), uc - 1.2 * M, uc + 1.2 * M, zc - 1.2 * M, zt + 1.5 * M)
                if ja is not None:
                    continue
                w = len(nome) * h * 0.78
                xs = [uc + 0.3 * M + d * passo for d in range(6)] + [uc - 0.3 * M - w - d * passo for d in range(6)]
                novo = escrever(v, u, tipo, nome, xs, [zt + 0.30 * M + h * 1.3 + i * 0.2 * M for i in range(5)], ocup, lim)
                if novo is not None:
                    try:
                        ld = novo.AddLeader(TextNoteLeaderTypes.TNLT_STRAIGHT_L)
                        ld.End = ponto(v, uc, zc)
                    except Exception:
                        RES["avisos"].append(u"%s: escrevi %s mas não consegui pôr a seta — conferir" % (v.Name, nome))
                    RES["feito"].append(u"%s: %s com seta na peça cortada" % (v.Name, nome))
                    fez = True
                else:
                    RES["avisos"].append(u"%s: não achei lugar livre para escrever %s — incluir à mão" % (v.Name, nome))
            return fez
        if rotular(u"CALHA", calhas, True):
            mexeu = True
        if rotular(u"RUFO", rufos, not perto(v, u, u"RUFO", lim[0], lim[1], lim[2], lim[3])):
            mexeu = True
        if mexeu:
            RES["mudou"] = True
            if eid(v) not in RES["vistas"]:
                RES["vistas"].append(eid(v))
    return True
def tudo():
    fazer()
    elementos()
    return True
try:
    transacao(u"Correção prefeitura - elementos de cobertura nos cortes", tudo)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


# ---- 14. cota de altura total nos cortes (20/12) -----------------------------------------------------------------
# "Apresentar cota de altura total da edificação nos cortes". Em cada corte: a corrente de cotas verticais que vai
# do chão até o ponto mais alto da casa (parede/telhado) vira uma cota só, nova, do primeiro ao último ponto dela,
# num lugar livre ao lado da casa. Se nenhuma corrente chega ao topo, o corte fica para a equipe.
ALTURA = r"""
def faixa_crop(v):
    cb = v.CropBox
    T = cb.Transform
    R = v.RightDirection
    us, zs = [], []
    for x in (cb.Min.X, cb.Max.X):
        for y in (cb.Min.Y, cb.Max.Y):
            p = T.OfPoint(XYZ(x, y, cb.Min.Z))
            us.append(p.X * R.X + p.Y * R.Y)
            zs.append(p.Z)
    return min(us), max(us), min(zs), max(zs)
def ponto(v, uu, z):
    R, o = v.RightDirection, v.Origin
    u0 = o.X * R.X + o.Y * R.Y
    return XYZ(o.X + R.X * (uu - u0), o.Y + R.Y * (uu - u0), z)
def br(x):
    return (u"%.2f" % x).replace(u".", u",")
def segs(d):
    # [(z_baixo, z_cima)] de cada trecho da cota vertical, do jeito que aparece
    if d.NumberOfSegments > 1:
        return [(s.Origin.Z - s.Value / 2, s.Origin.Z + s.Value / 2) for s in d.Segments]
    return [(d.Origin.Z - (d.Value or 0) / 2, d.Origin.Z + (d.Value or 0) / 2)]
def vertical(d):
    try:
        return abs(d.Curve.Direction.Z) > 0.99
    except Exception:
        return False
def fazer():
    cortes = [vv for vv in vistas_na_folha() if vv.ViewType == ViewType.Section]
    if not cortes:
        raise Falha(u"não achei corte na prancha")
    for v in cortes:
        R = v.RightDirection
        def u(p):
            return p.X * R.X + p.Y * R.Y
        lim = faixa_crop(v)
        topo, base, ua, uc = None, None, None, None
        for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
            if e.Category is None or iv(e.Category.Id) not in (int(BuiltInCategory.OST_Walls), int(BuiltInCategory.OST_Roofs)):
                continue
            if iv(e.Category.Id) == int(BuiltInCategory.OST_Walls) and u"MURO" in N(e.Name):
                continue
            b = e.get_BoundingBox(None)
            if b is None:
                continue
            a, c = sorted([u(b.Min), u(b.Max)])
            if c < lim[0] or a > lim[1]:
                continue
            if b.Max.Z > 2.6 * M:                         # parte da casa (muro e mureta ficam fora)
                topo = b.Max.Z if topo is None else max(topo, b.Max.Z)
                ua = a if ua is None else min(ua, a)
                uc = c if uc is None else max(uc, c)
        if topo is None:
            RES["avisos"].append(u"%s: não achei parede nem telhado da casa — cotar a altura à mão" % v.Name)
            continue
        chao = [f.get_BoundingBox(None).Min.Z for f in FilteredElementCollector(doc, v.Id).OfCategory(BuiltInCategory.OST_Floors)
                .WhereElementIsNotElementType().ToElements() if f.get_BoundingBox(None) is not None]
        chao = min(chao) if chao else None
        dims = [d for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements() if vertical(d)]
        ja = None
        melhor = None
        for d in dims:
            ss = segs(d)
            zb, zt = min(s[0] for s in ss), max(s[1] for s in ss)
            if abs(zt - topo) > 0.03 * M or (chao is not None and zb > chao + 0.05 * M):
                continue
            if len(ss) == 1:
                ja = d
                break
            if melhor is None or zb < segs(melhor)[0][0] - 0.001:
                melhor = d
        if ja is not None:
            RES["feito"].append(u"%s: já tinha a cota da altura total (%s m)" % (v.Name, br((ja.Value or 0) * FT)))
            continue
        if melhor is None:
            RES["avisos"].append(u"%s: nenhuma corrente de cotas vai do chão ao topo da casa — cotar a altura total à mão" % v.Name)
            continue
        refs = melhor.References
        ra = ReferenceArray()
        ra.Append(refs.get_Item(0))
        ra.Append(refs.get_Item(refs.Size - 1))
        ss = segs(melhor)
        zb, zt = min(s[0] for s in ss), max(s[1] for s in ss)
        ocup = []
        for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
            if e.Category is None:
                continue
            if not (isinstance(e, (TextNote, Dimension, IndependentTag, SpatialElementTag)) or iv(e.Category.Id) in (
                    int(BuiltInCategory.OST_Walls), int(BuiltInCategory.OST_GenericAnnotation), int(BuiltInCategory.OST_RoomTags))):
                continue
            b = e.get_BoundingBox(v)
            if b is None:
                continue
            a, c = sorted([u(b.Min), u(b.Max)])
            if b.Max.Z < zb or b.Min.Z > zt:
                continue
            ocup.append((a, c))
        largura = 0.45 * M                                 # faixa que a cota com o número ocupa
        cands = []
        for i in range(1, 16):
            cands.append(uc + 0.35 * M + (i - 1) * 0.2 * M)
            cands.append(ua - 0.35 * M - (i - 1) * 0.2 * M)
        lugar, menos = None, None
        for x in cands:
            if x - largura / 2 < lim[0] or x + largura / 2 > lim[1]:
                continue
            n = sum(1 for a, c in ocup if x - largura / 2 < c and a < x + largura / 2)
            if n == 0:
                lugar = x
                break
            if menos is None or n < menos[0]:
                menos = (n, x)
        aviso = None
        if lugar is None:
            lugar = menos[1] if menos else (uc + 0.35 * M if uc + 0.6 * M < lim[1] else ua - 0.35 * M)
            aviso = u"%s: não achei faixa livre ao lado da casa; a cota da altura total pode encostar em outra — conferir" % v.Name
        linha = Line.CreateBound(ponto(v, lugar, zb), ponto(v, lugar, zt))
        nd = doc.Create.NewDimension(v, linha, ra, melhor.DimensionType)
        if nd is None:
            RES["avisos"].append(u"%s: o Revit não criou a cota da altura total — cotar à mão" % v.Name)
            continue
        try:
            nd.Below = u"ALTURA TOTAL"
        except Exception:
            pass
        if aviso:
            RES["avisos"].append(aviso)
        RES["feito"].append(u"%s: cota da altura total %s m (do chão ao topo da casa)" % (v.Name, br((nd.Value or 0) * FT)))
        RES["vistas"].append(eid(v))
        RES["mudou"] = True
    return True
try:
    transacao(u"Correção prefeitura - altura total nos cortes", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


# ---- 15. cota do recuo frontal na planta (20/12) -----------------------------------------------------------------
# "Apresentar cota de recuo frontal na planta baixa". A frente é o lado de onde a FACHADA FRONTAL é vista. A divisa
# da frente é a face de fora do muro da frente (paredes com MURO no tipo). Em cada casa: a fachada mais perto da
# rua (sem muro, mais alta que 2,60 m, com 0,80 m ou mais) e a
# cota dela até a divisa, com "RECUO FRONTAL" embaixo do número. Se uma cota igual já existe, ganha o rótulo.
# Casa = as fachadas (paredes de frente para a rua) que se encostam; área descoberta na frente não conta.
RECUO = r"""
def br(x):
    return (u"%.2f" % x).replace(u".", u",")
def eh_muro(w):
    return u"MURO" in N(w.Name)
def fazer():
    v = None
    for vv in vistas_na_folha():
        if vv.ViewType == ViewType.FloorPlan and u"PLANTA BAIXA" in N(vv.Name):
            v = vv
    if v is None:
        raise Falha(u"não achei a PLANTA BAIXA na prancha")
    fach = None
    for vv in list(vistas_na_folha()) + list(FilteredElementCollector(doc).OfClass(View).ToElements()):
        try:
            if vv.ViewType == ViewType.Elevation and u"FRONTAL" in N(vv.Name) and not vv.IsTemplate:
                fach = vv
                break
        except Exception:
            pass
    if fach is None:
        raise Falha(u"não achei a FACHADA FRONTAL para saber qual é a frente do lote")
    F = XYZ(fach.ViewDirection.X, fach.ViewDirection.Y, 0).Normalize()   # aponta para a rua
    L = XYZ(-F.Y, F.X, 0)
    def s(p):
        return p.X * F.X + p.Y * F.Y
    def l(p):
        return p.X * L.X + p.Y * L.Y
    paredes = list(FilteredElementCollector(doc, v.Id).OfClass(Wall).ToElements())
    muros = [w for w in paredes if eh_muro(w)]
    if not muros:
        raise Falha(u"não achei os muros na planta para saber onde fica a divisa da frente")
    def caixa_sl(w):
        b = w.get_BoundingBox(None)
        pts = [XYZ(x, y, 0) for x in (b.Min.X, b.Max.X) for y in (b.Min.Y, b.Max.Y)]
        ss, ll = [s(p) for p in pts], [l(p) for p in pts]
        return min(ss), max(ss), min(ll), max(ll)
    smax = max(caixa_sl(w)[1] for w in muros)
    frente = [w for w in muros if caixa_sl(w)[1] > smax - 0.3 * M]
    divisa = max(caixa_sl(w)[1] for w in frente)            # face de fora do muro da frente
    casa = []
    for w in paredes:
        if eh_muro(w):
            continue
        b = w.get_BoundingBox(None)
        if b is None or b.Max.Z < 2.6 * M:
            continue
        c = getattr(w.Location, "Curve", None)
        if not isinstance(c, Line) or c.Length < 0.8 * M:
            continue
        if abs(c.Direction.X * F.X + c.Direction.Y * F.Y) > 0.1:
            continue                                        # só fachada (parede de frente para a rua)
        s0, s1, ll0, ll1 = caixa_sl(w)
        casa.append((s1, ll0, ll1, w))
    if not casa:
        raise Falha(u"não achei as paredes da casa na planta")
    faixas = []                                             # uma faixa lateral por casa (paredes que se encostam)
    for q in sorted(casa, key=lambda q: q[1]):
        if faixas and q[1] < faixas[-1][1] + 0.5 * M:
            faixas[-1] = (faixas[-1][0], max(faixas[-1][1], q[2]))
        else:
            faixas.append((q[1], q[2]))
    opt = Options()
    opt.ComputeReferences = True
    opt.View = v
    def face_frente(w, s_alvo):
        # face plana da parede virada para a rua, na posição s_alvo
        for g in w.get_Geometry(opt):
            sol = g if isinstance(g, Solid) else None
            itens = [sol] if sol else []
            if isinstance(g, GeometryInstance):
                itens = [x for x in g.GetInstanceGeometry() if isinstance(x, Solid)]
            for so in itens:
                for f in so.Faces:
                    if isinstance(f, PlanarFace) and f.Reference is not None:
                        n = f.FaceNormal
                        if n.X * F.X + n.Y * F.Y > 0.99 and abs(s(f.Origin) - s_alvo) < 0.01 * M:
                            return f.Reference
        return None
    def refs_com_posicao():
        # (referência, s) de cada ponta das correntes de cota paralelas à frente — para reaproveitar a face do muro
        out = []
        for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
            try:
                D = d.Curve.Direction
            except Exception:
                continue
            if abs(D.X * F.X + D.Y * F.Y) < 0.99 or d.NumberOfSegments < 2:
                continue
            sg = list(d.Segments)
            sentido = 1 if (s(sg[1].Origin) - s(sg[0].Origin)) > 0 else -1
            pos = s(sg[0].Origin) - sentido * sg[0].Value / 2
            refs = d.References
            out.append((refs.get_Item(0), pos))
            for i, x in enumerate(sg):
                pos += sentido * x.Value
                out.append((refs.get_Item(i + 1), pos))
        return out
    pontas = refs_com_posicao()
    rd = None
    for r0, p in pontas:
        if abs(p - divisa) < 0.01 * M:
            rd = r0
            break
    if rd is None:
        for w in frente:
            rd = face_frente(w, divisa)
            if rd:
                break
    if rd is None:
        raise Falha(u"não consegui pegar a face do muro da frente para cotar — cotar o recuo à mão")
    tipo_cota = None
    for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
        try:
            if abs(d.Curve.Direction.Z) < 0.01 and d.NumberOfSegments >= 2:
                tipo_cota = d.DimensionType
                break
        except Exception:
            pass
    z = v.GenLevel.Elevation if v.GenLevel else 0.0
    ocup = []
    for e in FilteredElementCollector(doc, v.Id).OwnedByView(v.Id).ToElements():
        if isinstance(e, (TextNote, Dimension, IndependentTag, SpatialElementTag)) or (e.Category is not None and iv(e.Category.Id) in (
                int(BuiltInCategory.OST_RoomTags), int(BuiltInCategory.OST_GenericAnnotation))):
            b = e.get_BoundingBox(v)
            if b is not None:
                pts = [XYZ(x, y, 0) for x in (b.Min.X, b.Max.X) for y in (b.Min.Y, b.Max.Y)]
                if isinstance(e, Dimension):
                    try:
                        if abs(e.Curve.Direction.X * F.X + e.Curve.Direction.Y * F.Y) > 0.99:
                            # 20/12: cota no mesmo sentido ocupa a faixa da linha e do número (não a caixa inteira,
                            # que vai até as paredes cotadas) — antes era ignorada e o 5,21 encostou no 3,06
                            for sg in (list(e.Segments) if e.NumberOfSegments > 1 else [e]):
                                o, meia = sg.Origin, (sg.Value or 0) / 2
                                ocup.append((s(o) - meia, s(o) + meia, l(o) - 0.05 * M, l(o) + 0.05 * M))   # a linha
                                try:
                                    t = sg.TextPosition                                                    # o número
                                    ocup.append((s(t) - 0.35 * M, s(t) + 0.35 * M, l(t) - 0.17 * M, l(t) + 0.17 * M))
                                except Exception:
                                    pass
                            continue
                        # cota atravessada: só o número de cada trecho ocupa (a caixa vai de uma ponta à outra do lote)
                        for sg in (list(e.Segments) if e.NumberOfSegments > 1 else [e]):
                            try:
                                o = sg.TextPosition
                            except Exception:
                                o = sg.Origin
                            ocup.append((s(o) - 0.2 * M, s(o) + 0.2 * M, l(o) - 0.4 * M, l(o) + 0.4 * M))
                        continue
                    except Exception:
                        pass
                ocup.append((min(s(p) for p in pts), max(s(p) for p in pts), min(l(p) for p in pts), max(l(p) for p in pts)))
    paredes_ocup = []
    for w in paredes:
        c = getattr(w.Location, "Curve", None)
        b = w.get_BoundingBox(None)
        if b is not None and isinstance(c, Line) and abs(c.Direction.X * F.X + c.Direction.Y * F.Y) > 0.9:
            s0, s1, ll0, ll1 = caixa_sl(w)
            paredes_ocup.append((s0, s1, ll0, ll1))
            ocup.append((s0, s1, ll0, ll1))                 # parede ao longo da cota: a linha não pode correr por cima
    for fa, fb in faixas:
        da_casa = [q for q in casa if q[1] < fb - 0.1 * M and q[2] > fa + 0.1 * M]
        if not da_casa:
            RES["avisos"].append(u"não achei a casa entre %s e %s m da lateral — cotar o recuo à mão" % (br(fa * FT), br(fb * FT)))
            continue
        sf, la, lb, w = max(da_casa, key=lambda q: q[0])
        recuo = (divisa - sf) * FT
        ja = None
        for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
            try:
                D = d.Curve.Direction
            except Exception:
                continue
            if abs(D.X * F.X + D.Y * F.Y) < 0.99:
                continue
            for sgm in (list(d.Segments) if d.NumberOfSegments > 1 else [d]):
                lo = l(sgm.Origin)
                # 21/12 (LT 15): a cota pode ter ficado por fora do muro (rodada anterior) — vale a da casa mais perto
                dist = lambda f: 0 if f[0] <= lo <= f[1] else min(abs(lo - f[0]), abs(lo - f[1]))
                if abs(sgm.Value * FT - recuo) < 0.01 and min(faixas, key=dist) == (fa, fb) and dist((fa, fb)) < 4.0 * M and \
                   abs(s(sgm.Origin) - (divisa + sf) / 2) < 0.05 * M:
                    ja = sgm
        if ja is not None:                                  # 20/12: sem rótulo "RECUO" (o dono não quer)
            RES["feito"].append(u"a cota do recuo frontal %s m já estava na planta" % br(recuo))
            continue
        rc = None
        for r0, p in pontas:
            if abs(p - sf) < 0.01 * M:
                rc = r0
                break
        rc = rc or face_frente(w, sf)
        if rc is None:
            RES["avisos"].append(u"não consegui pegar a face da parede da casa — cotar o recuo de %s m à mão" % br(recuo))
            continue
        lugar = None
        meio = (max(fa, la) + min(fb, lb)) / 2
        lote0 = min(caixa_sl(w)[2] for w in frente) + 0.3 * M      # a cota fica dentro do lote
        lote1 = max(caixa_sl(w)[3] for w in frente) - 0.3 * M
        cands = sorted([x for x in [fa - 1.5 * M + i * 0.1 * M for i in range(int((fb - fa + 3.0 * M) / (0.1 * M)) + 1)]
                        if lote0 <= x <= lote1], key=lambda x: abs(x - meio))
        # sem lugar limpo dentro do lote: ao lado do lote, por fora do muro, do lado desta casa
        fora = [lote0 - 0.3 * M - i * 0.05 * M for i in range(60)] if meio - lote0 < lote1 - meio else \
               [lote1 + 0.3 * M + i * 0.05 * M for i in range(60)]
        cands += fora
        menos = None
        # 20/12 (LT 15): o número da cota não pode tapar texto ("FOSSA SÉPTICA" ficou embaixo do 5,21). Para cada
        # posição da linha, procura um trecho livre ao longo dela para o número (que depois é arrastado para lá).
        textos_ocup = [o for o in ocup if o not in paredes_ocup]
        # lado do número: o Revit escreve a cota vertical (na vista) à esquerda da linha e a horizontal por cima
        Rv, Uv = v.RightDirection, v.UpDirection
        if abs(F.X * Uv.X + F.Y * Uv.Y) > abs(F.X * Rv.X + F.Y * Rv.Y):
            lado_txt = -1 if -(Rv.X * L.X + Rv.Y * L.Y) < 0 else 1
        else:
            lado_txt = -1 if (Uv.X * L.X + Uv.Y * L.Y) < 0 else 1
        def trecho_livre(x):
            larg = 0.8 * M
            sm0 = (divisa + sf) / 2
            pos = sorted([sf + 0.1 * M + larg / 2 + i * 0.1 * M for i in range(int(max(0, divisa - sf - 0.2 * M - larg) / (0.1 * M)) + 1)],
                         key=lambda q: abs(q - sm0))
            for q in pos:
                t0, t1 = sorted([x + lado_txt * 0.06 * M, x + lado_txt * 0.45 * M])
                if not any(o[0] < q + larg / 2 and q - larg / 2 < o[1] and o[2] < t1 and t0 < o[3]
                           for o in textos_ocup):
                    return q
            return None
        for x in cands:
            n = sum(1 for o in ocup if o[0] < divisa and sf < o[1] and o[2] < x + 0.08 * M and x - 0.08 * M < o[3])
            q = trecho_livre(x)
            if n == 0 and q is not None:
                lugar, sm = x, q
                break
            n += 0 if q is not None else 3
            if menos is None or n < menos[0]:
                menos = (n, x, q)
        aviso = None
        if lugar is None:
            lugar, sm = (menos[1], menos[2]) if menos else (meio, None)
            aviso = u"a cota do recuo frontal pode encostar em outro texto — conferir"
        p0 = XYZ(F.X * divisa + L.X * lugar, F.Y * divisa + L.Y * lugar, z)
        p1 = XYZ(F.X * sf + L.X * lugar, F.Y * sf + L.Y * lugar, z)
        ra = ReferenceArray()
        ra.Append(rd)
        ra.Append(rc)
        nd = doc.Create.NewDimension(v, Line.CreateBound(p0, p1), ra, tipo_cota) if tipo_cota else \
            doc.Create.NewDimension(v, Line.CreateBound(p0, p1), ra)
        if nd is None:
            RES["avisos"].append(u"o Revit não criou a cota do recuo de %s m — cotar à mão" % br(recuo))
            continue
        if sm is not None:
            try:
                tp = nd.TextPosition
                d_ = sm - s(tp)
                nd.TextPosition = XYZ(tp.X + F.X * d_, tp.Y + F.Y * d_, tp.Z)
            except Exception:
                pass
        ocup.append((sf, divisa, lugar - 0.25 * M, lugar + 0.25 * M))
        if aviso:
            RES["avisos"].append(aviso)
        RES["feito"].append(u"cota do recuo frontal %s m (face de fora do muro da frente até a casa)" % br((nd.Value or 0) * FT))
        RES["mudou"] = True
    if RES["mudou"] and eid(v) not in RES["vistas"]:
        RES["vistas"].append(eid(v))
    return True
try:
    transacao(u"Correção prefeitura - cota do recuo frontal", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


VAGA = r"""
LARG = float(PARAMS.get("largura") or 2.50) * M
COMP = float(PARAMS.get("comprimento") or 5.00) * M
TOL = 0.004 * M
def retangulos(v):
    lin = []
    for e in FilteredElementCollector(doc, v.Id).OfClass(CurveElement).ToElements():
        try:
            if "PROJE" not in N(e.LineStyle.Name) or not isinstance(e.GeometryCurve, Line):
                continue
        except Exception:
            continue
        c = e.GeometryCurve
        a, b = c.GetEndPoint(0), c.GetEndPoint(1)
        if abs(a.Y - b.Y) < TOL:
            lin.append(("h", e, min(a.X, b.X), max(a.X, b.X), a.Y))
        elif abs(a.X - b.X) < TOL:
            lin.append(("v", e, min(a.Y, b.Y), max(a.Y, b.Y), a.X))
    hs = [l for l in lin if l[0] == "h"]
    vs = [l for l in lin if l[0] == "v"]
    out = []
    for i, h1 in enumerate(hs):
        for h2 in hs[i + 1:]:
            if abs(h1[2] - h2[2]) > TOL or abs(h1[3] - h2[3]) > TOL or abs(h1[4] - h2[4]) < TOL:
                continue
            y0, y1 = sorted([h1[4], h2[4]])
            lados = [l for l in vs if abs(l[2] - y0) < TOL and abs(l[3] - y1) < TOL and
                     (abs(l[4] - h1[2]) < TOL or abs(l[4] - h1[3]) < TOL)]
            if len(lados) == 2:
                baixo, cima = (h1, h2) if h1[4] < h2[4] else (h2, h1)
                esq, dir_ = sorted(lados, key=lambda l: l[4])
                out.append({"x0": h1[2], "x1": h1[3], "y0": y0, "y1": y1, "baixo": baixo[1], "cima": cima[1],
                            "esq": esq[1], "dir": dir_[1]})
    return out
def texto_vaga(v, r):
    for tn in textos(v):
        p = tn.Coord
        if "VAGA" in N(tn.Text) and r["x0"] - 0.3 * M <= p.X <= r["x1"] + 0.3 * M and r["y0"] - 0.3 * M <= p.Y <= r["y1"] + 0.3 * M:
            return tn
    return None
def pos(e, a, b):
    e.SetGeometryCurve(Line.CreateBound(a, b), True)
def acertar(v, r, tn, alvo_fundo):
    z = r["baixo"].GeometryCurve.GetEndPoint(0).Z
    w, h = r["x1"] - r["x0"], r["y1"] - r["y0"]
    vertical = h >= w                 # o comprimento corre em Y
    lc, ll = (h, w) if vertical else (w, h)
    if abs(lc - COMP) < TOL and abs(ll - LARG) < TOL:
        return None
    if abs(ll - LARG) > 0.05 * M:
        raise Falha(u"a projeção da vaga tem %s de largura (pedido %s) — conferir à mão" % (br(ll / M), br(LARG / M)))
    if vertical:
        c = tn.Coord.Y if tn else r["y0"]
        rua_em_baixo = abs(c - r["y0"]) <= abs(c - r["y1"])
        fundo = r["y1"] if rua_em_baixo else r["y0"]
        if alvo_fundo is not None:
            fundo = alvo_fundo
        y0, y1 = (fundo - COMP, fundo) if rua_em_baixo else (fundo, fundo + COMP)
        x0, x1 = r["x0"], r["x1"]
        d = (y0 - r["y0"]) if rua_em_baixo else (y1 - r["y1"])
        mov = XYZ(0, d, 0)
    else:
        c = tn.Coord.X if tn else r["x0"]
        rua_na_esq = abs(c - r["x0"]) <= abs(c - r["x1"])
        fundo = r["x1"] if rua_na_esq else r["x0"]
        if alvo_fundo is not None:
            fundo = alvo_fundo
        x0, x1 = (fundo - COMP, fundo) if rua_na_esq else (fundo, fundo + COMP)
        y0, y1 = r["y0"], r["y1"]
        d = (x0 - r["x0"]) if rua_na_esq else (x1 - r["x1"])
        mov = XYZ(d, 0, 0)
    pos(r["baixo"], XYZ(x0, y0, z), XYZ(x1, y0, z))
    pos(r["cima"], XYZ(x0, y1, z), XYZ(x1, y1, z))
    pos(r["esq"], XYZ(x0, y0, z), XYZ(x0, y1, z))
    pos(r["dir"], XYZ(x1, y0, z), XYZ(x1, y1, z))
    if tn is not None and abs(d) > TOL:
        ElementTransformUtils.MoveElement(doc, tn.Id, mov)
    return u"%s x %s → %s x %s" % (br(ll / M), br(lc / M), br(LARG / M), br(COMP / M))
def br(x):
    return (u"%.2f" % x).replace(u".", u",")
def fazer():
    achou = 0
    for v in vistas_na_folha():
        if v.ViewType != ViewType.FloorPlan:
            continue
        rs = [(r, texto_vaga(v, r)) for r in retangulos(v)]
        rs = [(r, t) for r, t in rs if t is not None]
        if not rs:
            continue
        achou += len(rs)
        # fundo de uma vaga que já está certa (para alinhar as outras com ela)
        certa = None
        for r, t in rs:
            w, h = r["x1"] - r["x0"], r["y1"] - r["y0"]
            if abs(max(w, h) - COMP) < TOL and abs(min(w, h) - LARG) < TOL and h >= w:
                c = t.Coord.Y
                certa = r["y1"] if abs(c - r["y0"]) <= abs(c - r["y1"]) else r["y0"]
        for r, t in rs:
            feito = acertar(v, r, t, certa)
            if feito:
                RES["feito"].append(u"%s: projeção da vaga %s" % (v.Name, feito))
                RES["mudou"] = True
            else:
                RES["feito"].append(u"%s: vaga já tinha %s x %s" % (v.Name, br(LARG / M), br(COMP / M)))
            if eid(v) not in RES["vistas"]:
                RES["vistas"].append(eid(v))
    if not achou:
        raise Falha(u"não achei a projeção da vaga (retângulo de linhas PROJEÇÃO com o texto VAGA) na planta")
    return True
try:
    transacao(u"Correção prefeitura - projeção da vaga", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


# ---- conferência de sobreposição (15/12) ------------------------------------------------------------------------
# Regra do dono: nada pode ficar por cima de nada na prancha — vista sobre vista, texto sobre texto, cota sobre texto.
# Roda antes e depois de cada rotina; só o que APARECEU depois conta (o que já estava não é culpa do robô). A vista
# que a rotina mexeu e passou a sobrepor outra é levada para o lugar livre mais perto; sem lugar, o item sai CONFERIR.
CONFERE = r"""
PULA = set([int(BuiltInCategory.OST_Levels), int(BuiltInCategory.OST_Grids), int(BuiltInCategory.OST_CLines),
            int(BuiltInCategory.OST_Viewers), int(BuiltInCategory.OST_SectionBox), int(BuiltInCategory.OST_VolumeOfInterest),
            int(BuiltInCategory.OST_Cameras), int(BuiltInCategory.OST_Topography), int(BuiltInCategory.OST_IOSModelGroups)])
FOLGA = 0.002 * M                    # 2 mm de papel: encostar não é sobrepor
def ret(pts):
    return (min(p.X for p in pts), min(p.Y for p in pts), max(p.X for p in pts), max(p.Y for p in pts))
def junta(a, b):
    if a is None:
        return b
    return (min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3]))
def sobre(a, b, f):
    return a[0] + f < b[2] and b[0] + f < a[2] and a[1] + f < b[3] and b[1] + f < a[3]
def ocupacao(vp):
    # o que aparece de verdade na prancha: retângulo total + retângulo de cada elemento (a caixa do Revit costuma
    # ser bem maior que o desenho e uma vista em L "invade" o retângulo da outra sem encostar em nada)
    v = doc.GetElement(vp.ViewId)
    o = vp.GetBoxOutline()
    caixa_vp = (o.MinimumPoint.X, o.MinimumPoint.Y, o.MaximumPoint.X, o.MaximumPoint.Y)
    try:
        tr = v.GetModelToProjectionTransforms()[0].GetModelToProjectionTransform()
        sh = vp.GetProjectionToSheetTransform()
        para = lambda p: sh.OfPoint(tr.OfPoint(p))
        cortar = v.CropBoxActive
    except Exception:                    # legenda / vista de desenho: centro do desenho = centro da caixa
        para, cortar = None, False
    els = []
    for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
        if e.Category is None or iv(e.Category.Id) in PULA:
            continue
        b = e.get_BoundingBox(v)
        if b is not None:
            els.append((e, b))
    if para is None:
        R, U = v.RightDirection, v.UpDirection
        pu = lambda p: (p.X * R.X + p.Y * R.Y + p.Z * R.Z, p.X * U.X + p.Y * U.Y + p.Z * U.Z)
        uu, vv = [], []
        for e, b in els:
            for q in (b.Min, b.Max):
                a_, b_ = pu(q)
                uu.append(a_); vv.append(b_)
        if not uu:
            return caixa_vp, [], [], None
        cu, cv = (min(uu) + max(uu)) / 2, (min(vv) + max(vv)) / 2
        cx, cy = (caixa_vp[0] + caixa_vp[2]) / 2, (caixa_vp[1] + caixa_vp[3]) / 2
        esc = float(v.Scale or 1)
        def para(p):
            a_, b_ = pu(p)
            return XYZ(cx + (a_ - cu) / esc, cy + (b_ - cv) / esc, 0)
    tot, anot, todos = None, [], []
    for e, b in els:
        a = ret([para(XYZ(x, y, z)) for x in (b.Min.X, b.Max.X) for y in (b.Min.Y, b.Max.Y) for z in (b.Min.Z, b.Max.Z)])
        if cortar and not e.ViewSpecific:
            a = (max(a[0], caixa_vp[0]), max(a[1], caixa_vp[1]), min(a[2], caixa_vp[2]), min(a[3], caixa_vp[3]))
            if a[0] >= a[2] or a[1] >= a[3]:
                continue
        if a[2] - a[0] > 2.0 or a[3] - a[1] > 2.0:
            continue
        if isinstance(e, TextNote):
            a = texto_justo(e, a, v)
        tot = junta(tot, a)
        todos.append(a)
        if isinstance(e, TextNote):
            anot.append((u"t%d" % eid(e), a))
        elif isinstance(e, Dimension):
            try:
                h = e.DimensionType.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble()
            except Exception:
                h = 0.0
            segs = [e] if e.NumberOfSegments == 0 else list(e.Segments)
            for k, sg in enumerate(segs):
                try:
                    c, vs = para(sg.TextPosition), sg.ValueString or u""
                except Exception:
                    continue
                w = max(1, len(vs)) * h * 0.45      # meia largura do número no papel
                anot.append((u"c%d.%d" % (eid(e), k), (c.X - w, c.Y - h * 0.5, c.X + w, c.Y + h * 0.5)))
    try:
        l = vp.GetLabelOutline()
        rot = (l.MinimumPoint.X, l.MinimumPoint.Y, l.MaximumPoint.X, l.MaximumPoint.Y)
        if rot[2] - rot[0] <= 0:
            rot = None
    except Exception:
        rot = None
    if rot:
        todos.append(rot)
    return (tot or caixa_vp), anot, todos, rot
def texto_justo(tn, a, v):
    # a caixa do texto costuma ser bem mais larga que as letras (texto centralizado numa caixa larga): estima a
    # largura escrita (letras x altura x fator de largura) e encosta pelo alinhamento do texto
    try:
        tt = tn.TextNoteType
        h = tt.get_Parameter(BuiltInParameter.TEXT_SIZE).AsDouble()
        fw = tt.get_Parameter(BuiltInParameter.TEXT_WIDTH_SCALE).AsDouble() or 1.0
        ls = (tn.Text or u" ").replace(u"\x0b", u"\r").rstrip(u"\r ").split(u"\r") or [u" "]
        n = max(len(x) for x in ls)
        w, hh = n * h * 0.75 * fw, len(ls) * h * 1.45
        bd, R = tn.BaseDirection, v.RightDirection
        if bd.X * R.X + bd.Y * R.Y + bd.Z * R.Z < 0.99:
            return a                     # texto girado: fica a caixa
        if hh < a[3] - a[1]:             # caixa mais alta que as linhas: encosta pelo alinhamento vertical
            va = tn.VerticalAlignment
            if va == VerticalTextAlignment.Bottom:
                a = (a[0], a[1], a[2], a[1] + hh)
            elif va == VerticalTextAlignment.Middle:
                m = (a[1] + a[3]) / 2
                a = (a[0], m - hh / 2, a[2], m + hh / 2)
            else:
                a = (a[0], a[3] - hh, a[2], a[3])
        if w >= a[2] - a[0]:
            return a
        al = tn.HorizontalAlignment
        if al == HorizontalTextAlignment.Left:
            return (a[0], a[1], a[0] + w, a[3])
        if al == HorizontalTextAlignment.Right:
            return (a[2] - w, a[1], a[2], a[3])
        c = (a[0] + a[2]) / 2
        return (c - w / 2, a[1], c + w / 2, a[3])
    except Exception:
        return a
def encosta(A, B):
    # alguma peça de A em cima de alguma peça de B (só olha as que estão na área comum)
    if not sobre(junta(A["box"], A["rot"]) if A["rot"] else A["box"], junta(B["box"], B["rot"]) if B["rot"] else B["box"], FOLGA):
        return False
    for a in A["pecas"]:
        for b in B["pecas"]:
            if sobre(a, b, FOLGA):
                return True
    return False
def obstaculos_carimbo():
    # pontos das linhas do carimbo/moldura (o lugar livre não pode ter nenhum dentro). A folha não devolve a
    # geometria do carimbo; abre a família em memória (sem salvar) e leva as linhas para a folha.
    pts = []
    for tb in FilteredElementCollector(doc, FOLHA.Id).OfCategory(BuiltInCategory.OST_TitleBlocks).ToElements():
        T = tb.GetTransform()
        fd = doc.EditFamily(tb.Symbol.Family)
        try:
            for e in FilteredElementCollector(fd).WhereElementIsNotElementType().ToElements():
                if isinstance(e, CurveElement):
                    c = e.GeometryCurve
                    for q in (c.GetEndPoint(0), c.GetEndPoint(1), c.Evaluate(0.5, True)):
                        pts.append(T.OfPoint(q))
                elif isinstance(e, (TextNote, FilledRegion, FamilyInstance)) or (e.Category is not None and
                        iv(e.Category.Id) == int(BuiltInCategory.OST_GenericAnnotation)):
                    b = e.get_BoundingBox(None)
                    if b is not None:
                        for x in (b.Min.X, (b.Min.X + b.Max.X) / 2, b.Max.X):
                            for y in (b.Min.Y, (b.Min.Y + b.Max.Y) / 2, b.Max.Y):
                                pts.append(T.OfPoint(XYZ(x, y, 0)))
        finally:
            fd.Close(False)
    return pts
def conferir():
    vps, tabelas, anot = {}, [], []
    for vpid in FOLHA.GetAllViewports():
        vp = doc.GetElement(vpid)
        tot, an, pecas, rot = ocupacao(vp)
        vps[eid(vp)] = {"vista": iv(vp.ViewId), "nome": doc.GetElement(vp.ViewId).Name, "box": tot, "rot": rot,
                        "pecas": pecas}
        anot.extend(an)
    for t in FilteredElementCollector(doc, FOLHA.Id).OfClass(ScheduleSheetInstance).ToElements():
        b = t.get_BoundingBox(FOLHA)
        if b is not None and not t.IsTitleblockRevisionSchedule:
            tabelas.append((u"tabela %s" % t.Name, (b.Min.X, b.Min.Y, b.Max.X, b.Max.Y)))
    pares = []
    ks = sorted(vps.keys())
    for i, a in enumerate(ks):
        A = vps[a]
        for b in ks[i + 1:]:
            B = vps[b]
            if encosta(A, B):
                pares.append(u"vista '%s' x vista '%s'" % (A["nome"], B["nome"]))
        for nm, bx in tabelas:
            if any(sobre(pc, bx, FOLGA) for pc in A["pecas"]):
                pares.append(u"vista '%s' x %s" % (A["nome"], nm))
    txt = []
    for i in range(len(anot)):
        for j in range(i + 1, len(anot)):
            ia, a = anot[i]
            ib, b = anot[j]
            if ia[0] == "c" and ib[0] == "c" and ia.split(".")[0] == ib.split(".")[0]:
                continue                         # números da mesma cota corrida
            if sobre(a, b, 0.0003 * M):
                txt.append(u"%s x %s" % (ia, ib) if ia < ib else u"%s x %s" % (ib, ia))
    return vps, sorted(pares), sorted(txt)
def mover(vpid, vps, pts):
    # leva a vista para o lugar livre mais perto (sem outras vistas, tabelas, títulos nem o carimbo)
    vp = doc.GetElement(ElementId(int(vpid)))
    me = vps[vpid]["box"]
    outros = [x["box"] for k, x in vps.items() if k != vpid] + [x["rot"] for k, x in vps.items() if k != vpid and x["rot"]]
    for t in FilteredElementCollector(doc, FOLHA.Id).OfClass(ScheduleSheetInstance).ToElements():
        b = t.get_BoundingBox(FOLHA)
        if b is not None and not t.IsTitleblockRevisionSchedule:
            outros.append((b.Min.X, b.Min.Y, b.Max.X, b.Max.Y))
    if not pts:
        return None
    borda = None                     # a folha (o carimbo), não a família inteira (ela tem coisa fora da folha)
    for tb in FilteredElementCollector(doc, FOLHA.Id).OfCategory(BuiltInCategory.OST_TitleBlocks).ToElements():
        b = tb.get_BoundingBox(FOLHA)
        if b is not None:
            borda = junta(borda, (b.Min.X, b.Min.Y, b.Max.X, b.Max.Y))
    if borda is None:
        return None
    pts = [p for p in pts if borda[0] <= p.X <= borda[2] and borda[1] <= p.Y <= borda[3]]
    w, h = me[2] - me[0], me[3] - me[1]
    l = vps[vpid]["rot"]
    ex = (me[0] - min(me[0], l[0]), me[1] - min(me[1], l[1]), max(me[2], l[2]) - me[2], max(me[3], l[3]) - me[3]) if l else (0, 0, 0, 0)
    passo, mg = 0.005 * M, 0.012 * M
    cands = []
    x = borda[0] + mg + ex[0]
    while x + w + ex[2] < borda[2] - mg:
        y = borda[1] + mg + ex[1]
        while y + h + ex[3] < borda[3] - mg:
            cands.append(((x - me[0]) ** 2 + (y - me[1]) ** 2, x, y))
            y += passo
        x += passo
    cands.sort()
    melhor = None
    for d, x, y in cands:                # do mais perto para o mais longe; o primeiro livre serve
        r = (x - ex[0] - FOLGA, y - ex[1] - FOLGA, x + w + ex[2] + FOLGA, y + h + ex[3] + FOLGA)
        if any(sobre(r, o, 0) for o in outros):
            continue
        if any(r[0] < p.X < r[2] and r[1] < p.Y < r[3] for p in pts):
            continue
        melhor = (d, x - me[0], y - me[1])
        break
    if melhor is None:
        return None
    c = vp.GetBoxCenter()
    vp.SetBoxCenter(XYZ(c.X + melhor[1], c.Y + melhor[2], c.Z))
    return (melhor[1] / M * 1000, melhor[2] / M * 1000)
def rodar_conferencia():
    vps, pares, txt = conferir()
    antes = PARAMS.get("antes")
    if antes is None:
        RES.update(status="FEITO", pares=pares, txt=txt)
        return
    novos = [p for p in pares if p not in antes["pares"]]
    movidas = []
    if novos:
        mexidas = [k for k, x in vps.items() if x["vista"] in PARAMS.get("vistas", []) and
                   any((u"'%s'" % x["nome"]) in p for p in novos)]
        pts = obstaculos_carimbo() if mexidas else []
        def fz():
            for k in mexidas:
                r = mover(k, vps, pts)
                if r:
                    movidas.append(u"vista '%s' estava por cima de outra: levei %.0f mm para o lado e %.0f mm para cima/baixo, para um lugar livre" % (vps[k]["nome"], r[0], r[1]))
        if mexidas:
            transacao(u"Correção prefeitura - tirar sobreposição", fz)
            vps, pares, txt = conferir()
            novos = [p for p in pares if p not in antes["pares"]]
    novos_txt = [t for t in txt if t not in antes["txt"]]
    RES["feito"] = movidas
    RES["mudou"] = bool(movidas)
    RES["avisos"] = [u"ficou sobreposto na prancha: " + p for p in novos] + \
                    ([u"%d texto(s)/cota(s) ficaram um por cima do outro (%s)" % (len(novos_txt), u", ".join(novos_txt[:6]))] if novos_txt else [])
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
try:
    rodar_conferencia()
except Exception as e:
    RES["status"] = "FALHOU"
    RES["motivo"] = u"conferência de sobreposição parou: %s" % e
fim()
"""


SITUACAO = r"""
# 20/12 (LT 15): área e medidas do lote na planta de SITUAÇÃO conforme a CERTIDÃO/ESCRITURA anexada. As cotas do lote
# são cotas com texto trocado (o desenho é esquemático): troca-se só o texto (ValueOverride), nunca a geometria. A mesma
# medida errada que aparece trocada à mão em outras vistas da prancha (planta, cobertura, implantação) também é acertada.
import re as _re
VAL = PARAMS.get("valores") or {}
LOTE = u"%s" % (PARAMS.get("lote") or u"")
def visivel(s):
    return u"".join(ch for ch in (s or u"") if unicodedata.category(ch) != "Cf").strip()
def mostra(sg):
    return visivel(sg.ValueOverride) if sg.ValueOverride else visivel(sg.ValueString)
def numero(s):
    m = _re.search(r"\d+(?:[.,]\d+)?", s or u"")
    return float(m.group(0).replace(u",", u".")) if m else None
def segs(d):
    return list(d.Segments) if d.NumberOfSegments > 1 else [d]
def trocar_cota(sg, novo):
    velho = sg.ValueOverride or u""
    resto = u"".join(ch for ch in velho if unicodedata.category(ch) == "Cf")   # a marca invisível que a equipe usa
    sg.ValueOverride = novo + resto
def fazer():
    sit = [v for v in vistas_na_folha() if u"SITUA" in N(v.Name)]
    if not sit:
        raise Falha(u"não achei a planta de SITUAÇÃO na prancha")
    v = sit[0]
    alvo = None
    for t in FilteredElementCollector(doc, v.Id).OfClass(TextNote).ToElements():
        if LOTE and _re.search(u"\\bLT\\.?\\s*0*%s\\b" % _re.escape(LOTE), N(t.Text)):
            alvo = t
    if alvo is None:
        raise Falha(u"não achei o texto do LT %s na situação" % LOTE)
    # 1. área no texto do lote
    if VAL.get("area"):
        txt = alvo.Text
        m = _re.search(u"(\\d+(?:[.,]\\d+)?)(\\s*)(m²|m2|M²|M2)", txt)
        if m is None:
            RES["avisos"].append(u"o texto do LT %s não tem a área em m² — escrever %s m² à mão" % (LOTE, VAL["area"]))
        elif abs((numero(m.group(1)) or 0) - numero(VAL["area"])) < 0.005:
            RES["feito"].append(u"a área do lote na situação já estava certa (%s m²)" % VAL["area"])
        else:
            alvo.Text = txt[:m.start(1)] + VAL["area"] + txt[m.end(1):]
            RES["feito"].append(u"situação: área do lote %s m² -> %s m² (certidão)" % (m.group(1), VAL["area"]))
            RES["mudou"] = True
    # 2. cotas do lote: as que ficam junto do lote (região em volta do texto)
    lados = [(k, numero(VAL[k])) for k in ("frente", "fundos", "direito", "esquerdo") if VAL.get(k)]
    if not lados:
        return True
    maior = max(x[1] for x in lados)
    p = alvo.Coord
    curtos_c = [x for x in lados if x[0] in ("frente", "fundos")]
    longos_c = [x for x in lados if x[0] in ("direito", "esquerdo")]
    grupos, pares = [[], []], [curtos_c, longos_c]
    for d in FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements():
        try:
            if d.NumberOfSegments > 1 or not d.Value:
                continue
            o = d.Origin
        except Exception:
            continue
        if ((o.X - p.X) ** 2 + (o.Y - p.Y) ** 2) ** 0.5 > (0.75 * maior + 5.0) * M:
            continue                                      # longe do lote (cota de rua, de outro lote)
        med = d.Value * FT
        perto_de = min(lados, key=lambda x: abs(x[1] - med))
        if abs(perto_de[1] - med) > 0.25 * perto_de[1]:
            continue                                      # não é medida do lote (largura de rua, calçada)
        grupos[0 if perto_de in curtos_c else 1].append((d, med))
    if not grupos[0] and not grupos[1]:
        RES["avisos"].append(u"não achei as cotas do lote na situação — conferir as medidas à mão")
    trocas = {}
    for cotas, certos in zip(grupos, pares):
        if not cotas or not certos:
            continue
        livres = list(certos)
        sem = []
        for d, med in cotas:
            igual = [x for x in livres if abs((numero(mostra(d)) or -1) - x[1]) < 0.0005]
            if igual:
                livres.remove(igual[0])
                RES["feito"].append(u"situação: %s %s m já estava certo" % (igual[0][0], VAL[igual[0][0]]))
            else:
                sem.append(d)
        valores = set(VAL[x[0]] for x in livres)
        if sem and len(valores) == 1 and len(livres) >= len(sem):
            novo = valores.pop()
            for d in sem:
                velho = mostra(d)
                trocar_cota(d, novo)
                trocas[velho] = novo
                RES["feito"].append(u"situação: cota %s -> %s m (%s, certidão)" % (velho, novo, livres[0][0]))
                RES["mudou"] = True
        elif sem:
            RES["avisos"].append(u"situação: não sei qual cota é %s — trocar à mão para %s" % (
                u" / ".join(x[0] for x in livres), u" / ".join(VAL[x[0]] for x in livres)))
    # 3. a mesma medida errada, trocada à mão em outras vistas da prancha
    for vv in vistas_na_folha():
        if vv.Id == v.Id or not trocas:
            continue
        for d in FilteredElementCollector(doc, vv.Id).OfClass(Dimension).ToElements():
            if d.OwnerViewId != vv.Id:
                continue
            for sg in segs(d):
                velho = mostra(sg)
                if velho in trocas:
                    if sg.ValueOverride:
                        trocar_cota(sg, trocas[velho])
                        RES["feito"].append(u"%s: cota %s -> %s m" % (vv.Name, velho, trocas[velho]))
                        RES["mudou"] = True
                        if eid(vv) not in RES["vistas"]:
                            RES["vistas"].append(eid(vv))
                    else:
                        RES["avisos"].append(u"%s: a cota %s é do desenho (não é texto trocado) — conferir a geometria do lote" % (vv.Name, velho))
    if RES["mudou"] and eid(v) not in RES["vistas"]:
        RES["vistas"].insert(0, eid(v))
    return True
try:
    transacao(u"Correção prefeitura - área e medidas do lote (certidão)", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""

VOLUME = r"""
# 21/12 (LT 15): "volume representado na fachada frontal que não foi demonstrado nas plantas (volume na lateral do
# recuo)" é sempre a parede alta por cima da garagem, ao lado do volume mais alto da casa: some da FACHADA FRONTAL
# (ocultar só nesta vista), junto com o que está em cima dela (borda, telhado), e a linha do canto do volume alto,
# que era desenhada junto com ela, é fechada com linha de detalhe.
from System.Collections.Generic import List
def fazer():
    v = None
    for vv in vistas_na_folha():
        if vv.ViewType == ViewType.Elevation and u"FRONTAL" in N(vv.Name):
            v = vv
    if v is None:
        raise Falha(u"não achei a FACHADA FRONTAL na prancha")
    R, D, O = v.RightDirection, v.ViewDirection, v.Origin
    def u_(p):
        return p.X * R.X + p.Y * R.Y
    def pr(p):
        return -(p.X * D.X + p.Y * D.Y)
    def caixa(e):
        b = e.get_BoundingBox(None)
        if b is None:
            return None
        us, ps = sorted([u_(b.Min), u_(b.Max)]), sorted([pr(b.Min), pr(b.Max)])
        return us[0], us[1], ps[0], ps[1], b.Min.Z, b.Max.Z
    paredes = []
    na_vista = set(x.IntegerValue for x in FilteredElementCollector(doc, v.Id).OfClass(Wall).ToElementIds())
    for w in FilteredElementCollector(doc).OfClass(Wall).ToElements():
        # c34 (29/12, LT 16): a parede já oculta (rodada anterior) também entra, para reconhecer o que já foi feito
        if u"MURO" in N(w.Name) or not (w.Id.IntegerValue in na_vista or w.IsHidden(v)):
            continue
        c = getattr(w.Location, "Curve", None)
        cx = caixa(w)
        if cx is None or not isinstance(c, Line):
            continue
        paredes.append((w, cx, abs(c.Direction.X * D.X + c.Direction.Y * D.Y) < 0.1))
    ocultar, linhas, ja_ocultas = [], [], []
    for w, (a, b_, p0, p1, z0, z1), de_frente in paredes:
        if not de_frente or z0 < 2.4 * M or b_ - a < 0.8 * M:
            continue                                            # só parede de cima, virada para a rua
        embaixo = [x for x in paredes if x[1][4] < 1.0 * M and x[1][5] <= z0 + 0.3 * M and
                   min(b_, x[1][1]) - max(a, x[1][0]) > 0.5 * (b_ - a) and abs(x[1][2] - p0) < 1.0 * M]
        if embaixo:
            continue                                            # tem casa embaixo: não é o volume solto
        bordas = []
        for x in paredes:
            xa, xb, xp0, xp1, xz0, xz1 = x[1]
            if x[0].Id == w.Id or xz1 < z1 + 0.5 * M or abs(xp0 - p0) > 0.3 * M:
                continue                                        # vizinho mais alto, no mesmo plano da fachada
            if abs(xa - b_) < 0.15 * M:
                bordas.append((1, xa))                          # canto do volume alto à direita: a face dele
            elif abs(xb - a) < 0.15 * M:
                bordas.append((-1, xb))
        if not bordas:
            continue
        if w.IsHidden(v):
            ja_ocultas.append(w)                                # já oculto numa rodada anterior
            continue
        ocultar.append(w)
        for lado in (1, -1):
            us_ = [x[1] for x in bordas if x[0] == lado]
            if us_:
                ub = min(us_) if lado == 1 else max(us_)        # a face mais de fora do volume alto
                if not any(abs(ub - q[0]) < 0.02 * M for q in linhas):
                    linhas.append((ub, z0, z1))
        for e in FilteredElementCollector(doc, v.Id).WhereElementIsNotElementType().ToElements():
            if e.Category is None or e.ViewSpecific or isinstance(e, (View, Wall)) or e.Id == w.Id:
                continue
            cx = caixa(e)
            if cx is None:
                continue
            if cx[0] >= a - 0.2 * M and cx[1] <= b_ + 0.2 * M and cx[4] >= z0 - 0.1 * M and \
               cx[2] < p0 + 0.6 * M and cx[3] > p0 - 1.0 * M and cx[3] - cx[2] < 3.0 * M:
                ocultar.append(e)                               # borda / telhado em cima do volume
    if not ocultar and ja_ocultas:
        RES["feito"].append(u"fachada frontal: o volume por cima da garagem já estava oculto (%d)" % len(ja_ocultas))
        RES["vistas"].append(eid(v))
        return True
    if not ocultar:
        raise Falha(u"não achei, na fachada frontal, volume por cima da garagem ao lado do volume mais alto — conferir à mão")
    ids = List[ElementId]()
    for e in ocultar:
        if e.CanBeHidden(v) and not e.IsHidden(v) and e.Id not in ids:
            ids.Add(e.Id)
    v.HideElements(ids)
    paredes_ocultas = [e for e in ocultar if isinstance(e, Wall)]
    RES["feito"].append(u"fachada frontal: ocultei %d volume(s) por cima da garagem (%d peça(s), só nesta vista)" % (
        len(paredes_ocultas), ids.Count))
    ou = u_(O)
    for ub, z0, z1 in linhas:
        p = XYZ(O.X + R.X * (ub - ou), O.Y + R.Y * (ub - ou), 0)
        try:
            doc.Create.NewDetailCurve(v, Line.CreateBound(XYZ(p.X, p.Y, z0), XYZ(p.X, p.Y, z1)))
        except Exception as ex:
            RES["avisos"].append(u"não consegui fechar a linha do canto do volume alto (%s) — conferir" % ex)
    if linhas:
        RES["feito"].append(u"fechei com linha de detalhe o canto do volume alto (%d)" % len(linhas))
    RES["mudou"] = True
    RES["vistas"].append(eid(v))
    return True
try:
    transacao(u"Correção prefeitura - volume da fachada frontal", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else ("FEITO" if RES["feito"] else "FALHOU")
    RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["status"] = "CONFERIR"
    RES["motivo"] = u"%s" % e
fim()
"""

VISTAS = r"""
# 29/12 (LT 14): "identificar na planta baixa a localização e o sentido das fachadas" (C-PB-6, também cortes).
# As marcas já existem no modelo, só estavam ocultas na planta: mostra a marca e a seta de cada fachada e corte da prancha.
def pecas(a, viewers, marcadores):
    ids = []
    cand = [w for w in viewers if w.Name == a.Name]
    if cand:
        ids.append(min(cand, key=lambda w: abs(eid(a) - eid(w))).Id)
    if a.ViewType == ViewType.Elevation:
        for m in marcadores:
            for i in range(m.MaximumViewCount):
                if m.GetViewId(i) == a.Id:
                    ids.append(m.Id)
    return ids
def fazer():
    vs = vistas_na_folha()
    planos = [v for v in vs if v.ViewType == ViewType.FloorPlan and not any(k in N(v.Name) for k in (u"IMPLANT", u"SITUA", u"LOCA"))]
    so = PARAMS.get("so_planta_baixa")
    if so:
        planos = [v for v in planos if u"COBERT" not in N(v.Name)] or planos
    alvos = [v for v in vs if v.ViewType in (ViewType.Elevation, ViewType.Section)]
    if not planos:
        raise Falha(u"não achei a planta baixa na prancha")
    if not alvos:
        raise Falha(u"a prancha não tem fachada nem corte para indicar na planta")
    viewers = list(FilteredElementCollector(doc).OfCategory(BuiltInCategory.OST_Viewers).WhereElementIsNotElementType().ToElements())
    marcadores = list(FilteredElementCollector(doc).OfClass(ElevationMarker).ToElements())
    for pl in planos:
        for bic in (BuiltInCategory.OST_Viewers, BuiltInCategory.OST_Elev, BuiltInCategory.OST_Sections):
            cat = Category.GetCategory(doc, bic)
            if cat is not None and pl.GetCategoryHidden(cat.Id):
                if pl.ViewTemplateId != ElementId.InvalidElementId:
                    RES["avisos"].append(u"%s: o modelo de vista esconde %s — liberar à mão" % (pl.Name, cat.Name))
                else:
                    pl.SetCategoryHidden(cat.Id, False)
        mostrou = []
        for a in alvos:
            esc = [i for i in pecas(a, viewers, marcadores) if doc.GetElement(i).IsHidden(pl)]
            if esc:
                pl.UnhideElements(List[ElementId](esc))
                mostrou.append(a.Name)
        doc.Regenerate()
        vis = set(eid(e) for e in FilteredElementCollector(doc, pl.Id).OfCategory(BuiltInCategory.OST_Viewers).ToElements())
        fora = [a.Name for a in alvos if pecas(a, viewers, marcadores) and iv(pecas(a, viewers, marcadores)[0]) not in vis]
        if mostrou:
            RES["feito"].append(u"%s: mostrei a indicação de %s" % (pl.Name, u", ".join(mostrou)))
            RES["mudou"] = True
        ja = [a.Name for a in alvos if a.Name not in mostrou and a.Name not in fora]
        if ja:
            RES["feito"].append(u"%s: %s já estava(m) indicada(s)" % (pl.Name, u", ".join(ja)))
        if fora:
            RES["avisos"].append(u"%s: a marca de %s fica fora do recorte da planta — trazer para dentro à mão" % (pl.Name, u", ".join(fora)))
        RES["vistas"].append(eid(pl))
try:
    transacao(u"Correção prefeitura - indicar fachadas e cortes na planta", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] or not RES["mudou"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
    elif not RES["mudou"]:
        RES["motivo"] = u"as fachadas e cortes já apareciam na planta — conferir o que a prefeitura quer"
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""

CALCADA = r"""
# 29/12 (LT 14): "indicar, por cota dimensional, a largura da calçada" na planta de SITUAÇÃO (C-SIT-3). A situação é
# desenho de linhas (retas ou arcos concêntricos): a frente do lote é a linha longa mais perto do texto do lote que tem,
# para fora, outra paralela/concêntrica a 1–8 m (o meio-fio). Cota entre as duas, no trecho livre em frente ao lote.
import re as _re
LOTE = u"%s" % (PARAMS.get("lote") or u"")
RUA = bool(PARAMS.get("caixa_rua"))
def pe(c, p):
    r = c.Project(p)
    return (r.XYZPoint, r.Distance) if r is not None else (None, 1e9)
def familia(a, b):
    ga, gb = a.GeometryCurve, b.GeometryCurve
    if isinstance(ga, Line) and isinstance(gb, Line):
        if abs(ga.Direction.CrossProduct(gb.Direction).Z) > 0.01:
            return None
        q = gb.GetEndPoint(0); o = ga.GetEndPoint(0); d = ga.Direction
        w = q - o
        return abs(w.X * d.Y - w.Y * d.X)
    if isinstance(ga, Arc) and isinstance(gb, Arc):
        if ga.Center.DistanceTo(gb.Center) > 0.3 * M:
            return None
        return abs(ga.Radius - gb.Radius)
    return None
def fazer():
    sit = [v for v in vistas_na_folha() if u"SITUA" in N(v.Name)]
    if not sit:
        raise Falha(u"não achei a planta de SITUAÇÃO na prancha")
    v = sit[0]
    alvo = None
    for t in FilteredElementCollector(doc, v.Id).OfClass(TextNote).ToElements():
        if LOTE and _re.search(u"\\bLT\\.?\\s*0*%s\\b" % _re.escape(LOTE), N(t.Text)):
            alvo = t
    if alvo is None:
        raise Falha(u"não achei o texto do LT %s na situação" % LOTE)
    c = alvo.Coord
    cs = [e for e in FilteredElementCollector(doc, v.Id).OfClass(CurveElement).ToElements()
          if isinstance(e.GeometryCurve, (Line, Arc)) and e.GeometryCurve.Length > 15 * M]
    melhor = None
    for a in cs:
        pa, da = pe(a.GeometryCurve, c)
        if pa is None or not (1.0 * M < da < 40 * M):
            continue
        for b in cs:
            if b.Id == a.Id:
                continue
            off = familia(a, b)
            if off is None or not (1.0 * M <= off <= 8.0 * M):
                continue
            pb, db = pe(b.GeometryCurve, c)
            if db < da + 0.5 * M:
                continue                                  # do lado de dentro do lote
            if melhor is None or (da, off) < (melhor[1], melhor[3]):
                melhor = (a, da, b, off)
    if melhor is None:
        raise Falha(u"não reconheci na situação a linha da frente do lote e a do meio-fio — cotar a calçada à mão")
    a, da, b, off = melhor
    rua = None
    if RUA:
        for x in cs:
            o2 = familia(b, x)
            if o2 is not None and 4 * M <= o2 <= 25 * M and pe(x.GeometryCurve, c)[1] > pe(b.GeometryCurve, c)[1] + 0.5 * M:
                if rua is None or o2 < rua[1]:
                    rua = (x, o2)
    pa0, _ = pe(a.GeometryCurve, c)
    nrm = (pa0 - c).Normalize()
    tg = XYZ(-nrm.Y, nrm.X, 0)
    dims = list(FilteredElementCollector(doc, v.Id).OfClass(Dimension).ToElements())
    tipo = None
    for d in dims:
        tipo = tipo or d.DimensionType
    def ja_tem(valor, perto):
        for d in dims:
            for sg in (list(d.Segments) if d.NumberOfSegments > 1 else [d]):
                if sg.Value is not None and abs(sg.Value - valor) < 0.02 * M and sg.Origin.DistanceTo(perto) < 15 * M:
                    return True
        return False
    def cotar(c1, c2, valor, nome):
        if ja_tem(valor, pa0 + nrm * valor / 2):
            RES["feito"].append(u"a cota da %s (%s m) já estava na situação" % (nome, (u"%.2f" % (valor * FT)).replace(u".", u",")))
            return
        feito = None
        for s in (0.0, 3.0, -3.0, 6.0, -6.0):
            p0 = c1.GeometryCurve.Project(pa0 + tg * (s * M)).XYZPoint
            p1 = c2.GeometryCurve.Project(p0 + nrm * valor).XYZPoint
            ra = ReferenceArray()
            extras = []
            for ce, pt in ((c1, p0), (c2, p1)):
                if isinstance(ce.GeometryCurve, Line):
                    ra.Append(ce.GeometryCurve.Reference)
                else:
                    # arco: a cota linear entre arcos sai em lugar errado; uma reta curta tangente, por cima do arco,
                    # serve de referência e não aparece (coincide com o desenho)
                    mini = doc.Create.NewDetailCurve(v, Line.CreateBound(pt - tg * (0.5 * M), pt + tg * (0.5 * M)))
                    try:
                        mini.LineStyle = ce.LineStyle
                    except Exception:
                        pass
                    extras.append(mini.Id)
                    ra.Append(mini.GeometryCurve.Reference)
            try:
                d = doc.Create.NewDimension(v, Line.CreateBound(p0, p1), ra) if tipo is None else doc.Create.NewDimension(v, Line.CreateBound(p0, p1), ra, tipo)
            except Exception as e:
                RES["diag"].append(u"%s" % e)
                for x in extras:
                    doc.Delete(x)
                continue
            doc.Regenerate()
            if colisoes(v, caixa(d, v), [eid(d), eid(alvo)] + [iv(x) for x in extras]) and s != 6.0 and s != -6.0:
                doc.Delete(d.Id)
                for x in extras:
                    doc.Delete(x)
                continue
            feito = d
            break
        if feito is None:
            RES["avisos"].append(u"não consegui pôr a cota da %s na situação — cotar à mão (%s m)" % (nome, (u"%.2f" % (valor * FT)).replace(u".", u",")))
            return
        RES["feito"].append(u"cota da %s na situação: %s m" % (nome, (u"%.2f" % (valor * FT)).replace(u".", u",")))
        RES["mudou"] = True
    cotar(a, b, off, u"largura da calçada")
    if RUA:
        if rua is None:
            RES["avisos"].append(u"não achei o outro meio-fio da rua para cotar a caixa de rua")
        else:
            cotar(b, rua[0], rua[1], u"caixa de rua")
    RES["vistas"].append(eid(v))
try:
    transacao(u"Correção prefeitura - largura da calçada na situação", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""

PRANCHA = r"""
# 29/12 (LT 14): "informar a numeração da prancha, indicando a respectiva página do projeto" (C-CAR-3).
# Regra do Morais (29/12, LT 16): projeto de UMA folha só -> "ÚNICA" (FOLHA ÚNICA no carimbo); várias -> NN/TT.
def fazer():
    p = FOLHA.get_Parameter(BuiltInParameter.SHEET_NUMBER)
    antes = (p.AsString() or u"").strip()
    # o modelo tem outras folhas (executivo, bancadas, madeiramento...): conta só as do MESMO conjunto (mesmo nome)
    total = 0
    for f in FilteredElementCollector(doc).OfClass(ViewSheet):
        try:
            if (not f.IsPlaceholder) and N(f.Name) == N(FOLHA.Name):
                total += 1
        except Exception:
            pass
    m = re.match(r"^\s*0*(\d+)\s*/\s*0*(\d+)\s*$", antes)
    if N(antes) == u"UNICA":
        novo = antes
    elif m and int(m.group(2)) > 1 and int(m.group(1)) <= int(m.group(2)):
        novo = u"%02d/%02d" % (int(m.group(1)), int(m.group(2)))
    elif (m and int(m.group(2)) == 1) or total <= 1:
        novo = u"ÚNICA"
    else:
        novo = u"01/%02d" % total
    if novo == antes:
        RES["feito"].append(u"o carimbo já mostra a folha %s" % antes)
        RES["avisos"].append(u"o carimbo já mostra FOLHA %s — conferir se é o que a prefeitura pediu" % antes)
        return
    try:
        p.Set(novo)
    except Exception as e:
        raise Falha(u"não consegui trocar o número da folha '%s' para '%s' (%s) — talvez outra folha já use esse número" % (antes, novo, e))
    RES["feito"].append(u"número da folha: '%s' -> '%s'" % (antes, novo))
    RES["mudou"] = True
try:
    transacao(u"Correção prefeitura - numeração da prancha", fazer)
    RES["status"] = "CONFERIR" if RES["avisos"] else "FEITO"
    if RES["avisos"]:
        RES["motivo"] = u" · ".join(RES["avisos"])
except Falha as e:
    RES["motivo"] = u"%s" % e
fim()
"""


CODIGO = {"indicar_fachadas_cortes": VISTAS, "largura_calcada_situacao": CALCADA, "numero_prancha": PRANCHA, "volume_fachada_frontal": VOLUME, "medidas_terreno_certidao": SITUACAO, "caixa_recarga_volume": CAIXA, "quarto_empregada": QUARTO, "trocar_texto": TEXTO, "data_prancha": DATA, "seta_inclinacao_calcada": SETA,
          "corte_area_descoberta": CORTE, "area_privativa_fracao": AREA, "representante_legal_carimbo": CARIMBO,
          "piso_tatil_centro": PISO, "fachada_lateral_aprovacao": FACHADA,
          "texto_corte_cobertura": COBERTURA, "vaga_projecao": VAGA, "_conferir_folha": CONFERE,
          "elementos_cobertura_cortes": COB_FUNCS + COBERTURA_EL, "cota_altura_total_cortes": ALTURA,
          "cota_recuo_frontal": RECUO}


def montar(rotina: str, params: dict) -> str:
    """Código IronPython completo para a rota /exec (parâmetros em JSON ASCII, sem problema de acento)."""
    return "import json\nPARAMS = json.loads(%r)\n" % json.dumps(params, ensure_ascii=True) + COMUM + CODIGO[rotina]


def ler_res(resposta: dict) -> dict:
    """A última linha '##RES## {...}' do que o código imprimiu."""
    saida = str(resposta.get("saida") or "")
    for linha in reversed(saida.splitlines()):
        if linha.startswith(MARCA):
            try:
                return json.loads(linha[len(MARCA):])
            except ValueError:
                break
    erro = str(resposta.get("erro") or "").strip().splitlines()
    return {"status": "FALHOU", "feito": [], "avisos": [], "vistas": [], "mudou": False,
            "motivo": "a rotina parou sem resultado (%s)" % (erro[0][:200] if erro else "sem detalhe")}


def _sem_acento_up(t: str) -> str:
    import unicodedata
    return unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode("ascii").upper()


def rodar(revit, rotina: str, params: dict, folha: int, pedido: str = "", saida: pathlib.Path | None = None,
          cfg: dict | None = None, ped: dict | None = None, representante=None) -> dict:
    """Roda UMA rotina e devolve o item do relatório (pedido, status, feito, motivo, rotina, imagens, mudou)."""
    cfg = cfg or {}
    p = limpar_params(rotina, params)
    if rotina == "representante_legal_carimbo":
        try:
            rep = (representante or representante_da_obra)((ped or {}).get("obra_id") or "", cfg)
        except Exception as e:
            rep = {"erro": "não consegui ler o cadastro de proprietários (%s)" % type(e).__name__}
        if not rep.get("nome") or not rep.get("cpf"):
            return {"pedido": pedido, "rotina": rotina, "status": "CONFERIR", "mudou": False, "imagens": [],
                    "motivo": rep.get("erro") or "o cadastro do proprietário não tem REPRESENTANTE NOME e CPF — preencher no portal"}
        p.update(nome=rep["nome"], cpf=rep["cpf"])
    if rotina == "caixa_recarga_volume":
        padrao = cfg.get("caixa_recarga") or {}
        calc = caixa_recarga(float(p.get("diametro") or padrao.get("diametro") or 0.80), p.get("altura"),
                             float(p.get("volume_min") or padrao.get("volume_min") or 1.00))
        if not calc["atende"]:
            return {"pedido": pedido, "rotina": rotina, "status": "FALHOU", "mudou": False, "imagens": [],
                    "motivo": "com Ø%s e H=%s o volume dá %s m³, abaixo do mínimo" % (
                        calc["cotas"]["diametro"], calc["cotas"]["altura"], br(calc["volume"]))}
        p["calc"] = calc
    if rotina == "medidas_terreno_certidao":
        # 20/12 (LT 15): medida e área do terreno só mudam conferidas com a certidão/escritura anexada ao pedido
        if not any(str(a.get("papel") or "") == "escritura" for a in (ped or {}).get("anexos") or []):
            return {"pedido": pedido, "rotina": rotina, "status": "CONFERIR", "mudou": False, "imagens": [],
                    "motivo": "falta a certidão de inteiro teor (ou escritura/matrícula) do imóvel: anexe no pedido, como "
                              "Escritura / matrícula / certidão, e rode de novo — área e medidas do terreno só mudam "
                              "conferidas com ela"}
        if not p.get("area") and not any(p.get(k) for k in ("frente", "fundos", "direito", "esquerdo")):
            return {"pedido": pedido, "rotina": rotina, "status": "CONFERIR", "mudou": False, "imagens": [],
                    "motivo": "não consegui ler a área e as medidas do terreno na certidão anexada — corrigir à mão"}
        def fmt(k, x):
            casas = 2 if k == "area" or round(x * 1000) % 10 == 0 else 3
            return ("%.*f" % (casas, x)).replace(".", ",")
        p = {"valores": {k: fmt(k, p[k]) for k in ("area", "frente", "fundos", "direito", "esquerdo") if p.get(k)}}
        m = re.search(r"\bLT\.?\s*0*(\d+)", str((ped or {}).get("obra") or ""), re.I)
        p["lote"] = m.group(1) if m else ""
    if rotina == "largura_calcada_situacao":
        m = re.search(r"\bLT\.?\s*0*(\d+)", str((ped or {}).get("obra") or ""), re.I)
        p["lote"] = m.group(1) if m else ""
    if rotina == "trocar_texto" and not p.get("trocas"):
        return {"pedido": pedido, "rotina": rotina, "status": "CONFERIR", "mudou": False, "imagens": [],
                "motivo": "o despacho não diz qual é o texto errado — trocar à mão"}
    if rotina == "data_prancha":
        import datetime as _dt
        h = _dt.date.today()
        meses = ["JANEIRO", "FEVEREIRO", "MARÇO", "ABRIL", "MAIO", "JUNHO", "JULHO", "AGOSTO", "SETEMBRO", "OUTUBRO",
                 "NOVEMBRO", "DEZEMBRO"]
        p["hoje"] = {"dmy": h.strftime("%d/%m/%Y"), "dmy2": h.strftime("%d/%m/%y"), "my": h.strftime("%m/%Y"),
                     "mes": "%s/%d" % (meses[h.month - 1], h.year)}
    p["folha"] = int(folha)
    antes = _conferir(revit, folha)
    r = revit.chamar("exec", {"codigo": montar(rotina, p)})
    res = ler_res(r)
    if antes is not None and res.get("mudou") and res.get("status") in ("FEITO", "CONFERIR"):
        dep = _conferir(revit, folha, antes, res.get("vistas") or [])
        if dep is None:
            res.setdefault("avisos", []).append("não consegui conferir se algo ficou sobreposto na prancha — olhar o PDF")
        else:
            res["feito"] = (res.get("feito") or []) + (dep.get("feito") or [])
            res["avisos"] = (res.get("avisos") or []) + (dep.get("avisos") or [])
        if res["avisos"] and res.get("status") == "FEITO":
            res["status"] = "CONFERIR"
    if rotina == "cota_recuo_frontal" and "FACHADA" in _sem_acento_up(pedido) and res.get("status") in ("FEITO", "CONFERIR"):
        # 29/12 (LT 14): a prefeitura pediu o recuo "na fachada frontal" — na fachada de frente não se mede a
        # profundidade; a cota fica na planta baixa e o item sai para a equipe conferir
        res.setdefault("avisos", []).append("a prefeitura pediu o recuo na fachada frontal; na vista de frente não dá para "
                                            "medir a profundidade, então a cota ficou na planta baixa — conferir se basta")
        res["status"] = "CONFERIR"
    item = {"pedido": pedido, "rotina": rotina, "status": res.get("status") or "FALHOU",
            "feito": "; ".join(res.get("feito") or [])[:1500], "motivo": str(res.get("motivo") or "")[:600],
            "avisos": res.get("avisos") or [], "mudou": bool(res.get("mudou")), "imagens": [],
            "diag": res.get("diag") or []}
    extra = [a for a in item["avisos"] if a not in item["motivo"]]
    if extra:
        item["motivo"] = ((item["motivo"] + " · " if item["motivo"] else "") + " · ".join(extra))[:600]
    for vid in res.get("vistas") or []:
        if not saida:
            break
        img = revit.chamar("imagem", {"id": int(vid), "largura": 2400})
        if img.get("ok") and img.get("png"):
            arq = saida / ("%s-%d.png" % (rotina, int(vid)))
            arq.write_bytes(base64.b64decode(img["png"]))
            item["imagens"].append(str(arq))
    return item


def _conferir(revit, folha: int, antes: dict | None = None, vistas: list | None = None) -> dict | None:
    """Conferência de sobreposição na prancha (CONFERE). Sem 'antes': fotografa o que já está sobreposto. Com 'antes':
    devolve {feito, avisos} só do que apareceu depois. None quando não deu para conferir."""
    p = {"folha": int(folha)}
    if antes is not None:
        p.update(antes={"pares": antes.get("pares") or [], "txt": antes.get("txt") or []},
                 vistas=[int(x) for x in vistas or []])
    try:
        r = ler_res(revit.chamar("exec", {"codigo": montar("_conferir_folha", p)}))
    except Exception:
        return None
    if r.get("status") not in ("FEITO", "CONFERIR"):
        return None
    return r


# 23/12/2026 (Felipe: "somente o Supabase"): com a fila do servidor já no banco ("fonte_banco" do robos-portal.json), a obra e
# o cadastro de proprietários vêm do portal (notion_portal.py, o mesmo caminho dos robôs que copiam do Mais Controle).
# Falha FECHADA: portal fora do ar = erro no pedido, nunca cai no Notion calado. Destroca: "_cadastro_banco": false.
BASE_OBRAS = "306c5ab532d3812fa14fe9a281510128"
BASE_PROPRIETARIOS = "3e2c5ab532d38055a241db35f74e7bbc"


def _portal_cadastro():
    import os
    import sys
    raiz = str(pathlib.Path(__file__).resolve().parent.parent)
    if raiz not in sys.path:
        sys.path.insert(0, raiz)
    import notion_portal
    return notion_portal.Portal(env={**os.environ, "ROBOS_SO_LEITURA": "", "ROBOS_BANCO_BASES": BASE_OBRAS + "," + BASE_PROPRIETARIOS})


def representante_da_obra(obra_id: str, cfg: dict, urlopen=None, portal=None) -> dict:
    """{nome, cpf} do representante legal do proprietário da obra: página da obra › PROPRIETÁRIO (CADASTRO) ›
    REPRESENTANTE NOME / REPRESENTANTE CPF (o mesmo cadastro que o portal mostra em Obras). Nunca vai para log."""
    import urllib.request
    no_banco = portal is not None or (urlopen is None and bool(cfg.get("_cadastro_banco")))
    urlopen = urlopen or urllib.request.urlopen
    tok = ""
    if no_banco:
        if not obra_id:
            return {"erro": "sem a obra do pedido"}
        portal = portal or _portal_cadastro()
    else:
        tok_arq = cfg.get("_notion_arq")
        if not obra_id or not tok_arq or not pathlib.Path(tok_arq).exists():
            return {"erro": "sem a obra do pedido ou sem a chave do Notion no servidor"}
        tok = pathlib.Path(tok_arq).read_text(encoding="utf-8").strip()

    def ler(caminho):
        if no_banco:                               # None = página de outra base (não é obra nem proprietário)
            return portal.atender("GET", caminho, sem_arquivos=True) or {}
        req = urllib.request.Request("https://api.notion.com/v1/" + caminho, headers={
            "Authorization": "Bearer " + tok, "Notion-Version": "2022-06-28"})
        with urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))

    def get(pid):
        return ler("pages/" + pid).get("properties") or {}

    def txt(pp):
        if not pp:
            return ""
        v = pp.get(pp.get("type")) or []
        if pp.get("type") in ("title", "rich_text"):
            return "".join(x.get("plain_text", "") for x in v).strip()
        return ""
    def valor(pp):                                 # texto de title/rich_text/select/fórmula/rollup
        if not pp:
            return ""
        t = pp.get("type")
        if t in ("title", "rich_text"):
            return txt(pp)
        if t == "select":
            return ((pp.get("select") or {}).get("name") or "").strip()
        if t == "formula":
            return str((pp.get("formula") or {}).get("string") or "").strip()
        if t == "rollup":
            arr = (pp.get("rollup") or {}).get("array") or []
            return " ".join(valor(x) for x in arr).strip()
        return ""

    def nome_norm(s):                              # o opNome da aba Obras: sem acento, sem LTDA/ME/EPP/EIRELI/SA
        s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().upper()
        s = re.sub(r"[.,]", " ", s)
        return " ".join(w for w in s.split() if w not in ("LTDA", "ME", "EPP", "EIRELI", "SA", "S/A"))

    def post(caminho, corpo):
        req = urllib.request.Request("https://api.notion.com/v1/" + caminho, data=json.dumps(corpo).encode("utf-8"),
                                     method="POST", headers={"Authorization": "Bearer " + tok, "Notion-Version": "2022-06-28",
                                                             "Content-Type": "application/json"})
        with urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode("utf-8"))

    def do_cadastro(cad):
        return {"nome": txt(cad.get("REPRESENTANTE NOME")), "cpf": txt(cad.get("REPRESENTANTE CPF"))}

    pag = ler("pages/" + obra_id)
    obra = pag.get("properties") or {}
    pr = obra.get("PROPRIETÁRIO (CADASTRO)") or {}
    rel = pr.get("relation") or []
    if rel:
        return do_cadastro(get(rel[0]["id"]))
    # 15/12 (como a aba Obras): sem a ligação, procura no cadastro pelo nome do proprietário da obra
    dono = valor(obra.get("Proprietário") or obra.get("PROPRIETÁRIO"))
    db = ""
    if not dono:
        return {"erro": "a obra não está ligada a um proprietário do cadastro e não tem o nome do proprietário"}
    if no_banco:
        db = BASE_PROPRIETARIOS
    else:
        try:                                       # a base do cadastro é a que a coluna da obra aponta
            base_obras = (pag.get("parent") or {}).get("database_id") or ""
            col = (ler("databases/" + base_obras).get("properties") or {}).get("PROPRIETÁRIO (CADASTRO)") or {}
            db = (col.get("relation") or {}).get("database_id") or ""
        except Exception:
            db = ""
    if not db:
        return {"erro": "a obra não está ligada a um proprietário do cadastro (PROPRIETÁRIO (CADASTRO))"}
    alvo = nome_norm(dono)
    palavra = (alvo.split() or [""])[0]
    achados = []
    try:
        res = {"results": portal.ler(db)} if no_banco else post(
            "databases/%s/query" % db, {"page_size": 100, "filter": {"property": "title", "title": {"contains": palavra}}}
            if palavra else {"page_size": 100})
        for pg in res.get("results") or []:
            props = pg.get("properties") or {}
            tit = next((valor(v) for v in props.values() if v.get("type") == "title"), "")
            if nome_norm(tit) == alvo:
                achados.append(props)
    except Exception as e:
        return {"erro": "não consegui procurar o proprietário no cadastro (%s)" % type(e).__name__}
    if len(achados) != 1:
        return {"erro": "proprietário '%s' %s no cadastro" % (dono[:60], "não encontrado" if not achados else "aparece mais de uma vez")}
    return do_cadastro(achados[0])


# --------------------------------------------------------------------------------------------- plano da IA
FERRAMENTA_PLANO = {
    "name": "plano",
    "description": "Devolve, na ordem do despacho, cada item e o que fazer com ele.",
    "input_schema": {"type": "object", "properties": {"itens": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "pedido": {"type": "string", "description": "o item como a prefeitura escreveu (resumido)"},
            "acao": {"type": "string", "enum": ["ROTINA", "NAO_E_PROJETO", "SEM_ROTINA"]},
            "rotina": {"type": "string", "enum": sorted(CATALOGO)},
            "params": {"type": "object"},
        },
        "required": ["pedido", "acao"]}}}, "required": ["itens"]},
}


def instrucoes_plano(obra: str, prefeitura: str) -> str:
    cat = "\n".join("- %s: %s Parâmetros: %s" % (k, v["quando"], ", ".join("%s (%s)" % kv for kv in v["params"].items()) or "nenhum")
                    for k, v in CATALOGO.items())
    return ("Você é o robô de correções de projeto da Morais Engenharia. Obra %s, prefeitura de %s.\n"
            "Leia o despacho/parecer (imagens) e as observações da equipe e devolva, com a ferramenta plano, cada item "
            "do despacho na ordem:\n"
            "- acao ROTINA + rotina + params, quando o item é um destes casos. Compare pelo SENTIDO do pedido, não pelas "
            "palavras: cada prefeitura escreve do seu jeito (\"apresentar\", \"indicar\", \"informar\", \"rever\", "
            "\"compatibilizar\", \"incompatível com a planta\" são o mesmo pedido). Na dúvida entre ROTINA e SEM_ROTINA, "
            "escolha ROTINA: a rotina confere o modelo antes de mexer e devolve CONFERIR quando não couber. Um item que pede "
            "duas coisas com rotinas diferentes vira duas linhas, uma por rotina:\n%s\n"
            "- acao NAO_E_PROJETO para item de documento (ART/RRT, taxa, assinatura, procuração, certidão, "
            "requerimento, observação sobre assinatura no carimbo) — mas indicar NOME e CPF do responsável/"
            "representante legal no carimbo é projeto: rotina representante_legal_carimbo;\n"
            "- acao SEM_ROTINA para item de projeto que não se encaixa em nenhuma rotina (a equipe faz à mão).\n"
            "Um item do despacho que pede duas coisas resolvidas pela MESMA rotina (ex.: altura da caixa no detalhe e "
            "no memorial) vira uma linha por item, as duas com a mesma rotina. Não invente parâmetro: use só o que o "
            "despacho ou a equipe disserem (dimensão da caixa de recarga, só se a equipe informou)." % (obra, prefeitura, cat))


def _usos_plano(r: dict) -> list:
    return [b for b in (r or {}).get("content") or [] if b.get("type") == "tool_use" and b.get("name") == "plano"]


def planejar(chamar_ia, chave: str, modelo: str, primeira: list, obra: str, prefeitura: str) -> list[dict]:
    """UMA chamada à IA, com a ferramenta 'plano' obrigatória. Devolve itens já limpos.
    03/12 (c11): se a API recusar a ferramenta obrigatória (modelo com raciocínio ligado não aceita tool_choice
    forçado) ou a resposta vier sem o plano (cortada pelo tamanho), repete com tool_choice "auto" e mais espaço."""
    corpo = {"model": modelo, "max_tokens": 16000, "system": instrucoes_plano(obra, prefeitura),
             "tools": [FERRAMENTA_PLANO], "tool_choice": {"type": "tool", "name": "plano"},
             "messages": [{"role": "user", "content": primeira}]}
    usos, motivo = [], ""
    try:
        usos = _usos_plano(chamar_ia(chave, corpo))
    except RuntimeError as e:
        if "HTTP 400" not in str(e):
            raise
        motivo = str(e)[:200]
    if not usos:
        corpo2 = dict(corpo, max_tokens=32000, tool_choice={"type": "auto"},
                      messages=[{"role": "user", "content": list(primeira) + [
                          {"type": "text", "text": "Responda chamando a ferramenta plano (uma vez, com todos os itens)."}]}])
        usos = _usos_plano(chamar_ia(chave, corpo2))
    if not usos:
        raise RuntimeError("a IA não devolveu o plano dos itens%s" % ((" (" + motivo + ")") if motivo else ""))
    itens = []
    for i in (usos[0].get("input") or {}).get("itens") or []:
        acao = str(i.get("acao") or "").upper()
        rot = str(i.get("rotina") or "")
        if acao == "ROTINA" and rot not in CATALOGO:
            acao = "SEM_ROTINA"
        itens.append({"pedido": str(i.get("pedido") or "")[:400], "acao": acao if acao in ("ROTINA", "NAO_E_PROJETO", "SEM_ROTINA") else "SEM_ROTINA",
                      "rotina": rot if acao == "ROTINA" else "", "params": limpar_params(rot, i.get("params")) if acao == "ROTINA" else {}})
    return itens
