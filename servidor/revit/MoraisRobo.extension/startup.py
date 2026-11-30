# -*- coding: utf-8 -*-
"""MoraisRobo.extension — rotas do pyRevit para o ROBÔ DE CORREÇÕES do servidor (30/11/2026).

Só existe no SERVIDOR. Quando o Revit abre, o pyRevit carrega este startup.py e publica as rotas
    http://127.0.0.1:<porta das Rotas>/morais-robo/<rota>
que o servidor/correcoes_motor.py chama de fora do Revit. Não usa o MCP do pyRevit (que pede aprovação a cada
chamada): são rotas da nossa própria extensão.

Toda chamada leva {"token": "..."} no corpo; o token é o conteúdo de
C:\\AUTOMAÇÕES MAIS CONTROLE\\_chaves\\revit-robo.txt (o motor cria esse arquivo na primeira vez). Sem token
certo, a rota responde 403 e não faz nada.

Rotas (todas POST):
    /status   versão do Revit e documento aberto
    /abrir    {"caminho": ...} abre e ativa o .rvt (fecha avisos padrão do Revit sozinho)
    /exec     {"codigo": ...} roda código IronPython no documento aberto; devolve o que foi impresso
    /vistas   lista vistas e pranchas (id, nome, tipo, escala)
    /imagem   {"id": ..., "largura": 1600} exporta a vista/prancha em PNG e devolve em base64
    /salvar   salva o documento
    /pdf      {"ids": [...], "pasta": ..., "nome": ...} exporta as pranchas num PDF só
"""
import os
import sys
import base64
import traceback

from pyrevit import routes
from Autodesk.Revit import DB

VERSAO = "r3"   # r2 (30/11): abre sem ativar se preciso, fecha janelas do Revit sozinho e conta quais foram
API = routes.API("morais-robo")
ARQ_TOKEN = u"C:\\AUTOMA\u00c7\u00d5ES MAIS CONTROLE\\_chaves\\revit-robo.txt"
TMP = os.path.join(os.environ.get("TEMP", "C:\\Windows\\Temp"), "morais-robo")


ESTADO = {"doc": None, "dialogos": [], "ativo": False}


def _dialogo(sender, args):
    """Enquanto o robô trabalha, janela do Revit (aviso, vínculo não achado, atualização…) é respondida sozinha
    com o botão padrão e anotada; nada fica esperando clique numa tela que ninguém vê."""
    if not ESTADO["ativo"]:
        return
    try:
        ident = getattr(args, "DialogId", "") or type(args).__name__
        msg = getattr(args, "Message", "") or ""
        ESTADO["dialogos"].append((u"%s: %s" % (ident, msg))[:200])
        ESTADO["dialogos"] = ESTADO["dialogos"][-30:]
        args.OverrideResult(1)      # IDOK / primeiro botão
    except Exception:
        pass


try:
    __revit__.DialogBoxShowing += _dialogo   # noqa: F821 (pyRevit)
except Exception:
    pass


def _doc(uiapp):
    d = ESTADO.get("doc")
    try:
        if d is not None and d.IsValidObject:
            return d
    except Exception:
        pass
    return uiapp.ActiveUIDocument.Document if uiapp.ActiveUIDocument else None


def _token():
    try:
        with open(ARQ_TOKEN, "r") as f:
            return f.read().strip()
    except Exception:
        return None


def _dados(request):
    d = getattr(request, "data", None) or {}
    return d if isinstance(d, dict) else {}


def _ok(request):
    t = _token()
    return bool(t) and _dados(request).get("token") == t


def _resp(dados, status=200):
    return routes.make_response(data=dados, status=status)


def _negado():
    return _resp({"ok": False, "erro": "TOKEN"}, 403)


def _erro(e):
    return _resp({"ok": False, "erro": str(e)[:500], "detalhe": traceback.format_exc()[-2000:]}, 500)


@API.route("/status", methods=["POST"])
def status(request, uiapp):
    if not _ok(request):
        return _negado()
    doc = _doc(uiapp)
    return _resp({"ok": True, "versao": VERSAO, "dialogos": ESTADO["dialogos"][-10:], "revit": uiapp.Application.VersionNumber,
                  "documento": doc.PathName if doc else None, "modificado": bool(doc and doc.IsModified)})


class _SemAvisos(DB.IFailuresPreprocessor):
    """Avisos (warnings) do Revit não travam o robô: apaga e segue. Erro de verdade continua erro."""
    def PreprocessFailures(self, fa):
        for f in fa.GetFailureMessages():
            if f.GetSeverity() == DB.FailureSeverity.Warning:
                fa.DeleteWarning(f)
        return DB.FailureProcessingResult.Continue


@API.route("/abrir", methods=["POST"])
def abrir(request, uiapp):
    if not _ok(request):
        return _negado()
    ESTADO["ativo"] = True
    caminho = _dados(request).get("caminho") or ""
    if not os.path.isfile(caminho) or not caminho.lower().endswith(".rvt"):
        return _resp({"ok": False, "erro": "ARQUIVO_NAO_EXISTE: %s" % caminho}, 400)
    for d in uiapp.Application.Documents:
        try:
            if os.path.normcase(d.PathName) == os.path.normcase(caminho):
                ESTADO["doc"] = d
                return _resp({"ok": True, "documento": d.PathName, "ja_aberto": True})
        except Exception:
            pass
    erros = []
    op = DB.OpenOptions()
    op.Audit = False
    mp = DB.ModelPathUtils.ConvertUserVisiblePathToModelPath(caminho)
    try:
        uidoc = uiapp.OpenAndActivateDocument(mp, op, False)
        ESTADO["doc"] = uidoc.Document
        return _resp({"ok": True, "documento": uidoc.Document.PathName, "modo": "ativado"})
    except Exception as e:
        erros.append(u"OpenAndActivateDocument: %s" % e)
    try:   # sem ativar (rota chamada de dentro de um evento externo)
        d = uiapp.Application.OpenDocumentFile(mp, op)
        ESTADO["doc"] = d
        return _resp({"ok": True, "documento": d.PathName, "modo": "sem ativar"})
    except Exception as e:
        erros.append(u"OpenDocumentFile: %s" % e)
    return _resp({"ok": False, "erro": u" | ".join(erros)[:800], "dialogos": ESTADO["dialogos"][-10:]}, 500)


class _Saida(object):
    def __init__(self):
        self.partes = []

    def write(self, s):
        try:
            self.partes.append(u"" + s)
        except Exception:
            self.partes.append(u"%s" % (s,))

    def flush(self):
        pass


@API.route("/exec", methods=["POST"])
def executar(request, uiapp):
    if not _ok(request):
        return _negado()
    codigo = _dados(request).get("codigo") or ""
    uidoc = uiapp.ActiveUIDocument
    doc = _doc(uiapp)
    if doc is None:
        return _resp({"ok": False, "erro": "SEM_DOCUMENTO"}, 400)
    saida, antes = _Saida(), sys.stdout
    escopo = {"__name__": "__robo__", "doc": doc, "uidoc": uidoc, "uiapp": uiapp, "DB": DB,
              "SemAvisos": _SemAvisos}
    exec("from Autodesk.Revit.DB import *", escopo)
    sys.stdout = saida
    try:
        exec(compile(codigo, "<robo>", "exec"), escopo)
        ok, erro = True, None
    except Exception as e:
        ok, erro = False, "%s: %s\n%s" % (type(e).__name__, e, traceback.format_exc()[-1500:])
    finally:
        sys.stdout = antes
    return _resp({"ok": ok, "saida": "".join(saida.partes)[-12000:], "erro": erro})


@API.route("/vistas", methods=["POST"])
def vistas(request, uiapp):
    if not _ok(request):
        return _negado()
    doc = _doc(uiapp)
    out = []
    for v in DB.FilteredElementCollector(doc).OfClass(DB.View).ToElements():
        if v.IsTemplate:
            continue
        try:
            escala = v.Scale
        except Exception:
            escala = None
        tipo_folha = None
        if v.ViewType == DB.ViewType.DrawingSheet:
            try:   # tipo do carimbo da folha (ex.: ".FOLHAS - APROVAÇÃO GERAL")
                tb = DB.FilteredElementCollector(doc, v.Id).OfCategory(DB.BuiltInCategory.OST_TitleBlocks).FirstElement()
                if tb is not None:
                    sym = doc.GetElement(tb.GetTypeId())
                    tipo_folha = u"%s : %s" % (sym.FamilyName, DB.Element.Name.GetValue(sym))
            except Exception:
                pass
        out.append({"id": v.Id.IntegerValue, "nome": v.Name, "tipo": str(v.ViewType), "escala": escala, "tipo_folha": tipo_folha,
                    "numero": getattr(v, "SheetNumber", None) if v.ViewType == DB.ViewType.DrawingSheet else None})
    return _resp({"ok": True, "vistas": out})


@API.route("/imagem", methods=["POST"])
def imagem(request, uiapp):
    if not _ok(request):
        return _negado()
    try:
        d = _dados(request)
        doc = _doc(uiapp)
        vid = DB.ElementId(int(d.get("id")))
        if not os.path.isdir(TMP):
            os.makedirs(TMP)
        base = os.path.join(TMP, "img_%d" % vid.IntegerValue)
        op = DB.ImageExportOptions()
        op.ExportRange = DB.ExportRange.SetOfViews
        from System.Collections.Generic import List
        op.SetViewsAndSheets(List[DB.ElementId]([vid]))
        op.FilePath = base
        op.HLRandWFViewsFileType = DB.ImageFileType.PNG
        op.ShadowViewsFileType = DB.ImageFileType.PNG
        op.ImageResolution = DB.ImageResolution.DPI_150
        op.ZoomType = DB.ZoomFitType.FitToPage
        op.PixelSize = int(d.get("largura") or 1600)
        doc.ExportImage(op)
        pasta = os.path.dirname(base)
        feitos = [os.path.join(pasta, f) for f in os.listdir(pasta)
                  if f.startswith(os.path.basename(base)) and f.lower().endswith(".png")]
        if not feitos:
            return _resp({"ok": False, "erro": "SEM_IMAGEM"}, 500)
        feitos.sort(key=os.path.getmtime)
        with open(feitos[-1], "rb") as f:
            b64 = base64.b64encode(f.read()).decode("ascii")   # IronPython 2 e 3
        for f in feitos:
            try:
                os.remove(f)
            except Exception:
                pass
        return _resp({"ok": True, "png": b64})
    except Exception as e:
        return _erro(e)


@API.route("/salvar", methods=["POST"])
def salvar(request, uiapp):
    if not _ok(request):
        return _negado()
    try:
        doc = _doc(uiapp)
        doc.Save()
        return _resp({"ok": True, "modificado": doc.IsModified})
    except Exception as e:
        return _erro(e)


@API.route("/pdf", methods=["POST"])
def pdf(request, uiapp):
    if not _ok(request):
        return _negado()
    try:
        d = _dados(request)
        doc = _doc(uiapp)
        from System.Collections.Generic import List
        ids = List[DB.ElementId]([DB.ElementId(int(i)) for i in d.get("ids") or []])
        if ids.Count == 0:
            return _resp({"ok": False, "erro": "SEM_PRANCHAS"}, 400)
        op = DB.PDFExportOptions()
        op.FileName = d.get("nome") or "_robo_pdf"
        op.Combine = True
        ok = doc.Export(d.get("pasta"), ids, op)
        return _resp({"ok": bool(ok), "arquivo": os.path.join(d.get("pasta"), op.FileName + ".pdf")})
    except Exception as e:
        return _erro(e)
