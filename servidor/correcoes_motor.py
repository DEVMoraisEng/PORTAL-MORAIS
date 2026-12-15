# -*- coding: utf-8 -*-
"""MOTOR do robô de correções (fase 2, 30/11/2026) — chamado pelo servidor/robo_correcoes.py quando
"motor_ligado": true.

01/12/2026 — MODO "rotinas" (padrão): depois de 4 rodadas em que a IA escrevendo código livre no Revit não concluiu
nenhum item, a IA só LÊ o despacho e escolhe, para cada item, uma rotina pronta de servidor/correcoes_rotinas.py
(ou "não é projeto" / "sem rotina"). Quem mexe no modelo é a rotina, testada. Item sem rotina vira CONFERIR.
O modo antigo (IA com código livre) continua com "modo": "livre" no bloco "correcoes".

Como funciona, para um pedido:
  1. garante o Revit aberto no servidor com a extensão MoraisRobo (rotas do pyRevit, sem o MCP e sem a janela
     de aprovação) e abre o .rvt da obra (o robo_correcoes.py já fez a cópia de segurança);
  2. manda para a IA (Claude, API da Anthropic) o despacho/parecer e a escritura como imagens, as regras que o
     Morais ensinou (REGRAS) e as ferramentas: rodar código no Revit, listar vistas, ver a imagem de uma
     vista/prancha, registrar o resultado de cada item e concluir;
  3. a IA corrige item por item e CONFERE cada um pela imagem antes de registrar como FEITO; o que não der fica
     como FALHOU/CONFERIR com o motivo;
  4. o motor salva o modelo, exporta as pranchas de aprovação que a IA indicou num PDF e põe esse PDF no lugar do
     "ARQ APROVAÇÃO - ….pdf" da pasta (o anterior vai para o _backup do dia).

Configuração (robos-portal.json › "correcoes", tudo opcional):
    "revit_exe": "C:\\\\Program Files\\\\Autodesk\\\\Revit 2025\\\\Revit.exe",
    "rotas_porta": 48884,
    "ia_chave_arquivo": "C:\\\\AUTOMAÇÕES MAIS CONTROLE\\\\_chaves\\\\anthropic-correcoes.txt",
    "ia_modelo": "claude-opus-5-5",   # só Opus (15/12): qualquer outro é trocado em chamar_ia
    "ia_max_passos": 80,            # chamadas de ferramenta por pedido
    "ia_max_tokens": 3000000,       # teto de tokens (entrada + saída) por pedido
    "ia_max_min": 90,               # tempo máximo da IA por pedido (minutos)
    "modo": "rotinas",              # "rotinas" (padrão, 01/12) ou "livre" (IA escreve código — o de 30/11)
    "caixa_recarga": {"diametro": 0.80, "volume_min": 1.00}   # padrão da rotina caixa_recarga_volume
"""
from __future__ import annotations

import base64
import io
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import time
import unicodedata
import urllib.error
import urllib.request

import correcoes_rotinas

ARQ_TOKEN_REVIT = pathlib.Path(r"C:\AUTOMAÇÕES MAIS CONTROLE\_chaves\revit-robo.txt")
URL_IA = "https://api.anthropic.com/v1/messages"
MAX_IMG_LADO = 1568
IMAGENS_NO_HISTORICO = 4          # imagens de vista mais antigas saem do histórico (economia de tokens)

REGRAS = """REGRAS DA MORAIS ENGENHARIA PARA CORREÇÃO DE PROJETO DE APROVAÇÃO (ensinadas pelo Morais; não esquecer):
GERAL
- Corrija SÓ os itens de PROJETO do despacho. Itens de documento (ART/RRT, taxa, assinatura, requerimento,
  certidão, procuração) são registrados como NAO_E_PROJETO, sem mexer no modelo.
- Nada de detalhe/anotação (seta, texto, cota) pode ficar em cima ou embaixo de outra coisa — confira na imagem.
- Os percentuais totais do quadro de áreas (ocupação e permeabilidade) são texto editado à mão: se mudar área,
  confira e corrija esses textos também.
- Prefira texto/anotação na prancha a editar família de carimbo. Nunca apague vista, prancha ou família.
SENADOR CANEDO
- "Rever a dimensão do ambiente Quarto 01" (círculo de 2,50 m): NÃO mova parede. Renomeie o ambiente Quarto 01
  para "QUARTO DE EMPREGADA" e o Quarto 02 para "QUARTO 01" (nas duas casas, se houver duas).
- "Indicação de fachada frontal e fachada lateral": na planta baixa, use a anotação genérica
  "SETA - INDICADOR ACESSO" com o texto FACHADA FRONTAL / FACHADA LATERAL; a lateral também precisa estar na
  prancha (vista de elevação da lateral) e ter a sua seta. Seta não pode ficar em cima de cota.
- Fachada lateral na prancha em 1:75 ou 1:100; se não couber, reorganize as outras vistas para caber.
- Fachada lateral de aprovação: vista de FORA, do afastamento lateral, olhando a parede da casa que tem janelas
  (nunca a parede cega/divisa). Só MUROS que ficam na frente da casa saem; parede da casa nunca é oculta
  (11/12: ocultar camada de parede mostrou o interior — "cortou os ambientes"). Rotina fachada_lateral_aprovacao.
- Na fachada de aprovação NÃO aparecem: coberturas pós habite-se (telhado de concreto, madeiramento, painéis,
  bordas), itens da área gourmet pós habite-se (churrasqueira, bancada, cuba, revestimento) e muros acima de
  2,30 m.
- Ao ocultar os muros na fachada lateral, desenhe a linha do muro a 2,30 m (linha de detalhe) do fundo até a
  frente, fechando o contorno na ponta.
- Antes de ocultar uma linha, analise a PROFUNDIDADE: o que está mais à frente do que o elemento que você está
  limpando continua (ex.: shaft mais profundo que o beiral fica).
- Ao ocultar uma parede (ex.: parede chanfrada), feche a linha da parede que ficou aberta (linha de detalhe) e
  oculte também a linha vertical que sobra "no nada".
- CPF do responsável legal: vem da ESCRITURA anexada. Ponha como texto na prancha junto do responsável legal,
  mesmo tamanho/fonte do carimbo, rótulo "CPF:" em negrito. Sem escritura anexada → FALHOU, motivo "falta a
  escritura".
GOIÂNIA
- A nota "a calçada será executada conforme LC 324" e a ordem do quadro de áreas estão certas como estão.
"""

INSTRUCOES = """Você é o robô de correções de projeto da Morais Engenharia, trabalhando SOZINHO à noite no servidor,
dentro do Revit 2025, no modelo de arquitetura da obra {obra} ({prefeitura}). Ninguém vai responder perguntas:
decida pelo mais razoável e registre.

O modelo já está aberto e há cópia de segurança. Você recebe o despacho/parecer da prefeitura (imagens) e, se
houver, a escritura e observações da equipe.

COMO TRABALHAR
1. Leia o despacho e liste os itens (na ordem). Use revit_vistas para conhecer pranchas e vistas.
   A PRANCHA DE APROVAÇÃO é SEMPRE a folha chamada "ARQUITETÔNICO RESIDENCIAL" (tipo de folha ".FOLHAS - APROVAÇÃO
   GERAL", campo tipo_folha). Abra ESSA folha com revit_imagem logo no começo e trabalhe só nela e nas vistas
   colocadas nela. NÃO mexa nas outras folhas (PROJETO EXECUTIVO, QUANTITATIVO, MÃO DE OBRA, MADEIRAMENTO).
   Faça passos pequenos: um código curto por vez.
2. Para cada item de PROJETO: entenda o estado atual (revit_exec lendo o modelo, revit_imagem vendo a prancha),
   corrija com revit_exec (sempre dentro de Transaction; código IronPython da API do Revit 2025; variáveis
   prontas: doc, uidoc, uiapp, DB e tudo de Autodesk.Revit.DB; imprima o que fez com print), depois CONFIRA com
   revit_imagem. Só registre FEITO depois de ver na imagem que ficou certo e que nada ficou sobreposto.
3. Se não conseguir em umas poucas tentativas, desfaça o que mexeu naquele item e registre FALHOU (ou CONFERIR,
   se fez mas tem dúvida) com o motivo em uma frase que o projetista entenda.
4. Item de documento: registrar_item com NAO_E_PROJETO.
5. Ao final, chame concluir com o id da folha "ARQUITETÔNICO RESIDENCIAL" em pranchas_pdf e um resumo de uma linha. Não salve o modelo: o robô salva depois.
Cuidados no código: texto em português com acento vem pela API sem problema; compare nomes com cuidado; nunca
apague vista, prancha, família ou nível; nunca feche o documento.

{regras}"""

FERRAMENTAS = [
    {"name": "revit_exec", "description": "Roda código IronPython no documento aberto do Revit 2025 e devolve o que foi impresso (print) ou o erro. Use Transaction para mudar o modelo.",
     "input_schema": {"type": "object", "properties": {"para_que": {"type": "string", "description": "uma frase: o que este código faz"},
                                                       "codigo": {"type": "string"}}, "required": ["para_que", "codigo"]}},
    {"name": "revit_vistas", "description": "Lista as pranchas e vistas do modelo (id, nome, tipo, escala, número da prancha).",
     "input_schema": {"type": "object", "properties": {"filtro": {"type": "string", "description": "parte do nome, opcional"}}}},
    {"name": "revit_imagem", "description": "Exporta uma vista ou prancha como imagem PNG para você conferir.",
     "input_schema": {"type": "object", "properties": {"id": {"type": "integer"}, "largura": {"type": "integer", "description": "pixels, padrão 1600"}},
                      "required": ["id"]}},
    {"name": "registrar_item", "description": "Registra o resultado de UM item do despacho no relatório.",
     "input_schema": {"type": "object", "properties": {
         "pedido": {"type": "string", "description": "o item como a prefeitura escreveu (resumido)"},
         "status": {"type": "string", "enum": ["FEITO", "FALHOU", "CONFERIR", "NAO_E_PROJETO"]},
         "feito": {"type": "string", "description": "o que foi feito (para FEITO/CONFERIR)"},
         "motivo": {"type": "string", "description": "por que não deu (para FALHOU/CONFERIR/NAO_E_PROJETO)"}},
         "required": ["pedido", "status"]}},
    {"name": "concluir", "description": "Termina o trabalho. O robô salva o modelo e exporta o PDF destas pranchas.",
     "input_schema": {"type": "object", "properties": {"pranchas_pdf": {"type": "array", "items": {"type": "integer"}},
                                                       "resumo": {"type": "string"}}, "required": ["pranchas_pdf"]}},
]


# ------------------------------------------------------------------ texto vindo do Revit
_SURR = re.compile("[\udc80-\udcff]")
_SURR_SOLTO = re.compile("[\ud800-\udfff]")


def reparar(t: str) -> str:
    """O IronPython às vezes manda acento como caractere quebrado (U+DCC7 = byte 0xC7 = 'Ç' em cp1252). A API da
    IA recusa esse texto (HTTP 400, rodada de 30/11 19:41). Volta o acento e troca o que sobrar por '?'."""
    t = _SURR.sub(lambda m: bytes([ord(m.group(0)) - 0xDC00]).decode("cp1252", "replace"), t)
    return _SURR_SOLTO.sub("?", t)


def limpar(o):
    if isinstance(o, str):
        return reparar(o)
    if isinstance(o, list):
        return [limpar(x) for x in o]
    if isinstance(o, dict):
        return {limpar(k) if isinstance(k, str) else k: limpar(v) for k, v in o.items()}
    return o


# ------------------------------------------------------------------ Revit (rotas da extensão MoraisRobo)
def token_revit() -> str:
    """Cria o token na primeira vez (a extensão lê o mesmo arquivo)."""
    if not ARQ_TOKEN_REVIT.exists():
        ARQ_TOKEN_REVIT.parent.mkdir(parents=True, exist_ok=True)
        ARQ_TOKEN_REVIT.write_text(secrets.token_hex(24), encoding="utf-8")
    return ARQ_TOKEN_REVIT.read_text(encoding="utf-8").strip()


class Revit:
    def __init__(self, cfg: dict, log=print, abrir_processo=subprocess.Popen, urlopen=urllib.request.urlopen):
        self.porta = int(cfg.get("rotas_porta") or 48884)
        self.exe = cfg.get("revit_exe") or r"C:\Program Files\Autodesk\Revit 2025\Revit.exe"
        self.log, self._popen, self._urlopen = log, abrir_processo, urlopen
        self.token = token_revit()
        self.processo = None

    def chamar(self, rota: str, dados: dict | None = None, tempo: int = 900) -> dict:
        corpo = dict(dados or {})
        corpo["token"] = self.token
        req = urllib.request.Request("http://127.0.0.1:%d/morais-robo/%s" % (self.porta, rota),
                                     data=json.dumps(corpo).encode("utf-8"), method="POST",
                                     headers={"Content-Type": "application/json"})
        try:
            with self._urlopen(req, timeout=tempo) as r:
                bruto = r.read()
                try:
                    txt = bruto.decode("utf-8")
                except UnicodeDecodeError:
                    txt = bruto.decode("cp1252", "replace")
                return limpar(json.loads(txt or "{}"))
        except urllib.error.HTTPError as e:
            try:
                return json.loads(e.read().decode("utf-8") or "{}")
            except Exception:
                return {"ok": False, "erro": "HTTP_%d" % e.code}

    def no_ar(self) -> bool:
        try:
            return bool(self.chamar("status", tempo=10).get("ok"))
        except Exception:
            return False

    def garantir(self, espera_s: int = 420) -> None:
        if self.no_ar():
            return
        if not pathlib.Path(self.exe).exists():
            raise RuntimeError("Revit não encontrado em %s (revit_exe)" % self.exe)
        self.log("motor: abrindo o Revit")
        self.processo = self._popen([self.exe, "/nosplash"])
        fim = time.time() + espera_s
        while time.time() < fim:
            time.sleep(10)
            if self.no_ar():
                return
        raise RuntimeError("O Revit abriu mas as rotas do MoraisRobo não responderam (pyRevit/Rotas ligadas?)")

    def fechar(self) -> None:
        if self.processo and self.processo.poll() is None:
            self.processo.terminate()


# ------------------------------------------------------------------ imagens do despacho
def imagens_de(arquivo: pathlib.Path, max_paginas: int = 8) -> list[tuple[str, str]]:
    """[(media_type, base64)] — PDF vira PNG por página (PyMuPDF); JPG/PNG vão como estão (reduzidos se grandes)."""
    ext = arquivo.suffix.lower()
    brutos: list[bytes] = []
    if ext == ".pdf":
        try:
            import pymupdf as fitz      # PyMuPDF novo (pip install pymupdf)
        except ImportError:
            import fitz
        with fitz.open(str(arquivo)) as d:
            for i, pg in enumerate(d):
                if i >= max_paginas:
                    break
                lado = max(pg.rect.width, pg.rect.height)
                brutos.append(pg.get_pixmap(matrix=fitz.Matrix(MAX_IMG_LADO / lado, MAX_IMG_LADO / lado)).tobytes("png"))
    elif ext in (".jpg", ".jpeg", ".png"):
        brutos.append(arquivo.read_bytes())
    out = []
    for b in brutos:
        b, tipo = reduzir(b)
        out.append((tipo, base64.b64encode(b).decode("ascii")))
    return out


def reduzir(b: bytes) -> tuple[bytes, str]:
    try:
        from PIL import Image
    except ImportError:
        return b, "image/png" if b[:4] == b"\x89PNG" else "image/jpeg"
    im = Image.open(io.BytesIO(b))
    if max(im.size) > MAX_IMG_LADO:
        f = MAX_IMG_LADO / max(im.size)
        im = im.resize((round(im.width * f), round(im.height * f)))
    buf = io.BytesIO()
    im.convert("RGB").save(buf, "JPEG", quality=85)
    return buf.getvalue(), "image/jpeg"


# ------------------------------------------------------------------ IA
MODELO_PADRAO = "claude-opus-5-5"


def modelo_ia(cfg: dict | None = None) -> str:
    """15/12 (ordem do dono): a IA do robô é limitada ao Opus. Um ia_modelo que não seja Opus vira o padrão."""
    m = str((cfg or {}).get("ia_modelo") or "").strip()
    return m if m.startswith("claude-opus-") else MODELO_PADRAO


def chamar_ia(chave: str, corpo: dict, urlopen=urllib.request.urlopen, tentativas: int = 6, espera=None) -> dict:
    """30/11: a 1ª rodada real caiu com "EOF occurred in violation of protocol" (conexão cortada no meio). Queda de
    rede/SSL e servidor ocupado agora são repetidos com espera crescente.
    15/12: trava do modelo — toda chamada sai em Opus (Fable/Sonnet/outros são trocados) com esforço "high" se nenhum
    foi dado (o padrão do Opus 5.5 é "medium")."""
    corpo = dict(corpo)
    corpo["model"] = modelo_ia({"ia_modelo": corpo.get("model")})
    oc = dict(corpo.get("output_config") or {})
    oc.setdefault("effort", "high")
    corpo["output_config"] = oc
    ultimo = ""
    espera = espera or time.sleep
    for t in range(tentativas):
        req = urllib.request.Request(URL_IA, data=json.dumps(limpar(corpo)).encode("utf-8"), method="POST",
                                     headers={"x-api-key": chave, "anthropic-version": "2023-06-01",
                                              "content-type": "application/json"})
        try:
            with urlopen(req, timeout=600) as r:
                return json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code in (408, 429, 500, 502, 503, 504, 529) and t < tentativas - 1:
                ultimo = "HTTP %d" % e.code
                espera(15 * (t + 1))
                continue
            try:
                corpo_erro = json.loads(e.read().decode("utf-8", "replace") or "{}")
                motivo = str((corpo_erro.get("error") or {}).get("message") or corpo_erro)[:400]
            except Exception:
                motivo = ""
            raise RuntimeError("IA respondeu HTTP %d%s" % (e.code, (": " + motivo) if motivo else ""))
        except (urllib.error.URLError, ConnectionError, TimeoutError, OSError) as e:
            ultimo = str(e)[:120]
            if t < tentativas - 1:
                espera(15 * (t + 1))
                continue
    raise RuntimeError("IA não respondeu depois de %d tentativas (%s)" % (tentativas, ultimo))


def encurtar_antigos(mensagens: list, recentes: int = 12, limite: int = 1500) -> None:
    """Resultados de ferramenta antigos (texto) ficam curtos: a conversa inteira vai a cada chamada e uma conversa
    longa demais deixa a requisição pesada."""
    for m in mensagens[1:-recentes] if len(mensagens) > recentes + 1 else []:
        if m["role"] != "user" or not isinstance(m["content"], list):
            continue
        for b in m["content"]:
            if b.get("type") == "tool_result" and isinstance(b.get("content"), str) and len(b["content"]) > limite:
                b["content"] = b["content"][:limite] + "\n[…resultado antigo encurtado]"


def tirar_pensamento(mensagens: list, desde: int) -> None:
    """30/11 19:55: a API recusou (HTTP 400, "Invalid signature in thinking block… bound to a different conversation").
    O bloco de raciocínio da IA é assinado com tudo o que veio ANTES dele; quando o motor enxuga uma mensagem antiga
    (imagem ou resultado), os blocos de raciocínio das respostas seguintes deixam de valer e têm de sair."""
    for m in mensagens[desde + 1:]:
        if m["role"] == "assistant" and isinstance(m["content"], list):
            m["content"] = [b for b in m["content"] if b.get("type") not in ("thinking", "redacted_thinking")] \
                or [{"type": "text", "text": "(continuando)"}]


def podar_imagens(mensagens: list, manter: int = IMAGENS_NO_HISTORICO) -> None:
    """Tira do histórico as imagens de vista mais antigas (as do despacho, na 1ª mensagem, ficam)."""
    vistas = []
    for mi, m in enumerate(mensagens[1:], start=1):
        if m["role"] != "user" or not isinstance(m["content"], list):
            continue
        for bi, b in enumerate(m["content"]):
            if b.get("type") == "tool_result" and isinstance(b.get("content"), list):
                for ci, c in enumerate(b["content"]):
                    if c.get("type") == "image":
                        vistas.append((mi, bi, ci))
    for mi, bi, ci in vistas[:-manter] if manter else vistas:
        mensagens[mi]["content"][bi]["content"][ci] = {"type": "text", "text": "[imagem antiga removida do histórico]"}


class Sessao:
    """Uma conversa com a IA para um pedido. Ferramentas executadas no Revit; resultados guardados aqui."""

    def __init__(self, revit: Revit, log=print, progresso=None):
        self.revit, self.log = revit, log
        self.progresso = progresso or (lambda texto, passos: None)
        self.diario_arquivo: pathlib.Path | None = None
        self.itens: list[dict] = []
        self.pranchas: list[int] = []
        self.resumo = ""
        self.concluiu = False
        self.passos: list[str] = []

    def diario(self, linha: str) -> None:
        """Registro completo da conversa (diagnostico.txt): cada resposta da IA, cada ferramenta e cada parada.
        Gravado linha a linha, para sobrar mesmo se o robô cair."""
        if not self.diario_arquivo:
            return
        try:
            with open(self.diario_arquivo, "a", encoding="utf-8", errors="replace") as f:
                f.write("%s %s\n" % (time.strftime("%H:%M:%S"), reparar(str(linha))))
        except OSError:
            pass

    def ferramenta(self, nome: str, ent: dict) -> list | str:
        if nome == "revit_exec":
            self.passos.append("Revit: %s" % str(ent.get("para_que") or "")[:160])
            self.progresso(str(ent.get("para_que") or "mexendo no modelo"), self.passos)
            r = self.revit.chamar("exec", {"codigo": ent.get("codigo") or ""})
            return ("OK\n" if r.get("ok") else "ERRO\n") + (r.get("saida") or "") + ("\n" + r["erro"] if r.get("erro") else "")
        if nome == "revit_vistas":
            r = self.revit.chamar("vistas")
            f = str(ent.get("filtro") or "").upper()
            vs = [v for v in r.get("vistas") or [] if not f or f in str(v.get("nome") or "").upper()]
            return json.dumps(vs[:400], ensure_ascii=False)
        if nome == "revit_imagem":
            r = self.revit.chamar("imagem", {"id": int(ent.get("id")), "largura": int(ent.get("largura") or 1600)})
            if not r.get("ok") or not r.get("png"):
                return "Não consegui exportar a imagem: %s" % (r.get("erro") or "sem detalhe")
            b, tipo = reduzir(base64.b64decode(r["png"]))
            return [{"type": "image", "source": {"type": "base64", "media_type": tipo, "data": base64.b64encode(b).decode("ascii")}}]
        if nome == "registrar_item":
            st = str(ent.get("status") or "").upper()
            if st not in ("FEITO", "FALHOU", "CONFERIR", "NAO_E_PROJETO"):
                return "status inválido"
            self.itens.append({"pedido": str(ent.get("pedido") or "")[:400], "status": st,
                               "feito": str(ent.get("feito") or "")[:600], "motivo": str(ent.get("motivo") or "")[:600]})
            self.passos.append("Item %s: %s" % (st, str(ent.get("pedido") or "")[:120]))
            self.progresso("%d item(ns) registrado(s)" % len(self.itens), self.passos)
            return "registrado (%d itens)" % len(self.itens)
        if nome == "concluir":
            self.pranchas = [int(x) for x in ent.get("pranchas_pdf") or []]
            self.resumo = str(ent.get("resumo") or "")[:400]
            self.concluiu = True
            return "ok"
        return "ferramenta desconhecida"


def conversar(sessao: Sessao, chave: str, modelo: str, sistema: str, primeira: list, max_passos: int,
              max_tokens: int, urlopen=urllib.request.urlopen, max_seg: float = 90 * 60) -> dict:
    msgs = [{"role": "user", "content": primeira}]
    gasto = {"entrada": 0, "saida": 0, "passos": 0}
    inicio = time.time()
    limite_resposta = 16000
    while not sessao.concluiu:
        if gasto["passos"] >= max_passos or gasto["entrada"] + gasto["saida"] >= max_tokens or time.time() - inicio > max_seg:
            gasto["parou"] = "limite de passos, tokens ou tempo do pedido"
            sessao.log("motor: " + gasto["parou"])
            sessao.diario("PAROU: " + gasto["parou"])
            break
        try:
            r = chamar_ia(chave, {"model": modelo, "max_tokens": limite_resposta, "system": sistema, "tools": FERRAMENTAS,
                                  "messages": msgs}, urlopen=urlopen)
        except Exception as e:
            gasto["erro"] = str(e)[:300]
            sessao.log("motor: a IA parou no meio — %s" % gasto["erro"])
            sessao.diario("ERRO da API: " + gasto["erro"])
            break
        u = r.get("usage") or {}
        gasto["entrada"] += int(u.get("input_tokens") or 0)
        gasto["saida"] += int(u.get("output_tokens") or 0)
        conteudo = r.get("content") or []
        motivo = str(r.get("stop_reason") or "")
        usos = [b for b in conteudo if b.get("type") == "tool_use"]
        sessao.diario("IA respondeu: stop_reason=%s · blocos=%s · tokens entrada=%s saída=%s" % (
            motivo, [b.get("type") for b in conteudo], u.get("input_tokens"), u.get("output_tokens")))
        for b in conteudo:
            if b.get("type") == "text" and b.get("text"):
                sessao.diario("  texto: " + str(b["text"])[:1500])
        # 30/11 20:09: a conversa terminava calada quando a resposta vinha sem ferramenta e sem "end_turn".
        if motivo == "max_tokens":
            # resposta cortada pelo limite (raciocínio + código não couberam): a ferramenta veio pela metade e NÃO roda
            gasto["cortes"] = gasto.get("cortes", 0) + 1
            sessao.log("motor: resposta da IA cortada no limite de %d tokens" % limite_resposta)
            if limite_resposta < 32000:
                limite_resposta = 32000
                continue
            if gasto["cortes"] > 3:
                gasto["parou"] = "a resposta da IA foi cortada pelo limite de tamanho %d vezes" % gasto["cortes"]
                sessao.diario("PAROU: " + gasto["parou"])
                break
            msgs.append({"role": "assistant", "content": [b for b in conteudo if b.get("type") == "text" and b.get("text")]
                         or [{"type": "text", "text": "(resposta cortada)"}]})
            msgs.append({"role": "user", "content": "Sua resposta foi cortada pelo limite de tamanho. Refaça em passos menores: "
                                                    "um código curto por vez e menos explicação."})
            tirar_pensamento(msgs, 0)
            continue
        msgs.append({"role": "assistant", "content": conteudo})
        if motivo == "pause_turn":
            continue                      # a API pediu para continuar a mesma resposta
        if motivo == "refusal":
            gasto["parou"] = "a IA recusou continuar este pedido"
            sessao.log("motor: " + gasto["parou"])
            sessao.diario("PAROU: " + gasto["parou"])
            break
        if not usos:
            gasto["sem_ferramenta"] = gasto.get("sem_ferramenta", 0) + 1
            if gasto["sem_ferramenta"] > 4:
                gasto["parou"] = "a IA respondeu %d vezes sem usar ferramenta (último motivo: %s)" % (gasto["sem_ferramenta"], motivo)
                sessao.log("motor: " + gasto["parou"])
                sessao.diario("PAROU: " + gasto["parou"])
                break
            msgs.append({"role": "user", "content": "Continue o trabalho usando as ferramentas: corrija e confira os itens que faltam, "
                                                    "registre cada um com registrar_item e termine com concluir."})
            gasto["passos"] += 1
            continue
        resultados = []
        for b in usos:
            gasto["passos"] += 1
            try:
                saida = sessao.ferramenta(b["name"], b.get("input") or {})
            except Exception as e:
                saida = "ERRO ao rodar a ferramenta: %s: %s" % (type(e).__name__, str(e)[:300])
            ent = b.get("input") or {}
            sessao.diario("  ferramenta %s(%s)" % (b["name"], str(ent.get("para_que") or {k: v for k, v in ent.items() if k != "codigo"})[:300]))
            if b["name"] == "revit_exec":
                sessao.diario("    código:\n" + str(ent.get("codigo") or "")[:6000])
            sessao.diario("    resultado: " + ("[imagem]" if isinstance(saida, list) else str(saida)[:2500]))
            resultados.append({"type": "tool_result", "tool_use_id": b["id"],
                               "content": saida if isinstance(saida, list) else str(saida)[:15000]})
        msgs.append({"role": "user", "content": resultados})
        copia = [json.dumps(m, sort_keys=True, default=str) for m in msgs]
        podar_imagens(msgs)
        encurtar_antigos(msgs)
        mexidos = [i for i, m in enumerate(msgs) if json.dumps(m, sort_keys=True, default=str) != copia[i]]
        if mexidos:
            tirar_pensamento(msgs, min(mexidos))
    return gasto


# ------------------------------------------------------------------ entrada do robo_correcoes
def regras_aprovadas(cfg: dict, prefeitura: str, urlopen=urllib.request.urlopen) -> str:
    """10/12/2026 (fase 4 do Agente de Projetos): as regras ATIVAS da prefeitura do pedido, aprovadas pela equipe na
    base de conhecimento (Supabase, agente_regra). Vão como contexto para a IA entender o despacho — nunca de outra
    prefeitura. Sem Supabase, segue sem elas (o robô não para por isso)."""
    url, chave = cfg.get("_supa_url"), cfg.get("_supa_key")
    if not (url and chave) or prefeitura not in ("SC", "GYN"):
        return ""
    try:
        req = urllib.request.Request("%s/rest/v1/agente_regra?prefeitura=eq.%s&status=eq.ativa&select=id,texto&order=id" % (url, prefeitura),
                                     headers={"apikey": chave, "Authorization": "Bearer " + chave, "Accept": "application/json"})
        with urlopen(req, timeout=30) as r:
            lista = json.loads(r.read().decode("utf-8")) or []
    except Exception:
        return ""
    if not lista:
        return ""
    return ("REGRAS DE APROVAÇÃO JÁ CONHECIDAS DESTA PREFEITURA (aprovadas pela equipe da Morais). Servem só para você "
            "entender o que o despacho pede; NÃO crie item a partir desta lista — os itens são só os do despacho:\n" +
            "\n".join("%s: %s" % (x.get("id"), x.get("texto")) for x in lista))


def novo_uso():
    """Soma dos tokens das chamadas à IA do pedido (vai para agente_tarefa.custo_usd, modo 'corrigir')."""
    try:
        from agente_morais import base as AB
        return AB.Uso()
    except Exception:
        return None


def rodar(ped: dict, cfg: dict, rvt: pathlib.Path, entrada: pathlib.Path, saida: pathlib.Path, log=print,
          revit: Revit | None = None, urlopen=urllib.request.urlopen, progresso=None) -> dict:
    progresso = progresso or (lambda texto, passos: None)
    avisos: list[str] = []
    arq_chave = cfg.get("ia_chave_arquivo")
    if not (arq_chave and pathlib.Path(arq_chave).exists()):
        raise RuntimeError("falta a chave de IA (ia_chave_arquivo)")
    chave = pathlib.Path(arq_chave).read_text(encoding="utf-8").strip()

    primeira: list = []
    papeis = {pathlib.Path(str(a.get("caminho") or "")).name: a.get("papel") or "despacho" for a in ped.get("anexos") or []}
    for papel in ("despacho", "escritura", "outro"):
        arqs = sorted(f for f in entrada.iterdir() if papeis.get(f.name, "despacho") == papel)
        if not arqs:
            continue
        primeira.append({"type": "text", "text": {"despacho": "DESPACHO/PARECER DA PREFEITURA:",
                                                  "escritura": "ESCRITURA/MATRÍCULA:", "outro": "REFERÊNCIA:"}[papel]})
        for f in arqs:
            try:
                for tipo, b64 in imagens_de(f):
                    primeira.append({"type": "image", "source": {"type": "base64", "media_type": tipo, "data": b64}})
            except ImportError:
                avisos.append("PDF não lido no servidor (falta: pip install pymupdf).")
    if not any(b["type"] == "image" for b in primeira):
        raise RuntimeError("não consegui ler o despacho anexado")
    regras = regras_aprovadas(cfg, str(ped.get("prefeitura") or ""), urlopen=urlopen)
    if regras:
        primeira.append({"type": "text", "text": regras})
    primeira.append({"type": "text", "text": "Observações da equipe: %s" % (ped.get("obs") or "(nenhuma)")})
    uso = novo_uso()

    def ia(k, corpo):
        r = chamar_ia(k, corpo, urlopen=urlopen)
        if uso is not None and isinstance(r, dict):
            uso.somar(str(r.get("model") or corpo.get("model") or ""), r.get("usage"))
        return r

    plano = None
    if str(cfg.get("modo") or "rotinas").lower() != "livre":
        # 03/12 (c11): o plano vem ANTES do Revit — se a IA cair, nada foi aberto; se nenhum item tem rotina, o Revit
        # nem abre (o modelo não é tocado e o relatório sai na hora, com o que a equipe tem de fazer à mão).
        progresso("lendo o despacho", [])
        modelo = modelo_ia(cfg)
        plano = correcoes_rotinas.planejar(ia, chave, modelo, primeira,
                                           ped.get("obra") or "", "Senador Canedo" if ped.get("prefeitura") == "SC" else "Goiânia")
        log("motor: plano com %d item(ns), %d com rotina" % (len(plano), sum(1 for i in plano if i["acao"] == "ROTINA")))
        if not any(i["acao"] == "ROTINA" for i in plano):
            return dict(_so_plano(ped, plano, saida, avisos), uso=uso.resumo() if uso else None)

    revit = revit or Revit(cfg, log=log)
    progresso("abrindo o Revit", [])
    revit.garantir()
    progresso("abrindo o modelo %s" % rvt.name, [])
    log("motor: abrindo o modelo")
    r = revit.chamar("abrir", {"caminho": str(rvt)}, tempo=1800)
    if not r.get("ok"):
        revit.fechar()
        raise RuntimeError("o Revit não abriu o modelo: %s%s" % (r.get("erro") or "sem detalhe",
                                                                 " — janelas do Revit: %s" % "; ".join(r.get("dialogos") or []) if r.get("dialogos") else ""))
    log("motor: modelo aberto; IA trabalhando")

    try:
        if plano is not None:
            return dict(_trabalhar_rotinas(ped, cfg, rvt, saida, log, revit, chave, primeira, avisos, urlopen, progresso, plano=plano),
                        uso=uso.resumo() if uso else None)
        return _trabalhar(ped, cfg, rvt, saida, log, revit, chave, primeira, avisos, urlopen, progresso)
    finally:
        revit.fechar()


def item_sem_revit(i: dict) -> dict:
    if i["acao"] == "NAO_E_PROJETO":
        return {"pedido": i["pedido"], "status": "NAO_E_PROJETO", "motivo": "item de documento — fica com a equipe"}
    return {"pedido": i["pedido"], "status": "CONFERIR",
            "motivo": "ainda não há rotina pronta para este tipo de item — fazer à mão (o robô não mexeu)"}


def _so_plano(ped, plano, saida, avisos) -> dict:
    """Nenhum item com rotina: relatório com o plano, sem abrir o Revit e sem mexer no modelo."""
    try:
        with open(saida / "diagnostico.txt", "a", encoding="utf-8", errors="replace") as f:
            f.write("%s === pedido %s · %s · modo ROTINAS\n%s plano: %s\n" % (
                time.strftime("%H:%M:%S"), ped.get("id"), ped.get("obra"), time.strftime("%H:%M:%S"),
                json.dumps(plano, ensure_ascii=False)))
    except OSError:
        pass
    itens = [item_sem_revit(i) for i in plano]
    if not itens:
        avisos.append("A IA não achou nenhum item de correção no despacho anexado — confira se o arquivo certo foi anexado.")
    return {"itens": itens, "avisos": avisos, "pdf": None,
            "passos": ["IA: %d item(ns) no despacho; nenhum tem rotina pronta, o Revit não foi aberto." % len(itens)]}


def _trabalhar(ped, cfg, rvt, saida, log, revit, chave, primeira, avisos, urlopen, progresso) -> dict:
    if str(cfg.get("modo") or "rotinas").lower() != "livre":
        return _trabalhar_rotinas(ped, cfg, rvt, saida, log, revit, chave, primeira, avisos, urlopen, progresso)
    sessao = Sessao(revit, log=log, progresso=progresso)
    sessao.diario_arquivo = saida / "diagnostico.txt"
    sessao.diario("=== pedido %s · %s · modelo de IA %s" % (ped.get("id"), ped.get("obra"), modelo_ia(cfg)))
    sistema = INSTRUCOES.format(obra=ped.get("obra") or "", regras=REGRAS,
                                prefeitura="Senador Canedo" if ped.get("prefeitura") == "SC" else "Goiânia")
    gasto = conversar(sessao, chave, modelo_ia(cfg), sistema, primeira,
                      int(cfg.get("ia_max_passos") or 80), int(cfg.get("ia_max_tokens") or 3000000), urlopen=urlopen,
                      max_seg=60 * float(cfg.get("ia_max_min") or 90))
    progresso("salvando e exportando o PDF", sessao.passos)
    if gasto.get("erro"):
        avisos.append("A conversa com a IA caiu no meio (%s); o que já estava feito foi mantido." % gasto["erro"])
    elif gasto.get("parou"):
        avisos.append("A IA parou antes de terminar: %s. O que foi feito está registrado; o detalhe está no diagnostico.txt." % gasto["parou"])
    elif not sessao.itens:
        avisos.append("A IA encerrou sem registrar nenhum item do despacho; veja o diagnostico.txt.")
    if not sessao.pranchas:
        sessao.pranchas = prancha_aprovacao(revit)

    pdf_final = None
    feitos = [i for i in sessao.itens if i["status"] in ("FEITO", "CONFERIR")]
    if feitos:
        s = revit.chamar("salvar", tempo=1800)
        if not s.get("ok"):
            avisos.append("O modelo NÃO foi salvo (%s); as mudanças se perderam." % (s.get("erro") or "sem detalhe"))
        else:
            guardar_backups_do_revit(rvt, avisos)
        if s.get("ok") and sessao.pranchas:
            pdf_final = exportar_pdf(revit, rvt, sessao.pranchas, saida, avisos)
        elif s.get("ok"):
            avisos.append("A IA não indicou as pranchas do PDF; o PDF não foi refeito.")
    return {"itens": sessao.itens, "avisos": avisos, "pdf": str(pdf_final) if pdf_final else None,
            "passos": sessao.passos[-60:] + ["IA: %d passos, %d tokens de entrada, %d de saída." % (
                gasto["passos"], gasto["entrada"], gasto["saida"])] + ([sessao.resumo] if sessao.resumo else [])}


def prancha_aprovacao(revit: Revit) -> list[int]:
    """Regra do Morais (30/11): a prancha de aprovação é a folha "ARQUITETÔNICO RESIDENCIAL" (tipo de folha
    ".FOLHAS - APROVAÇÃO GERAL"). É ela que vai no PDF quando a IA não indicar outra."""
    try:
        vs = [v for v in revit.chamar("vistas").get("vistas") or [] if str(v.get("tipo")) == "DrawingSheet"]
    except Exception:
        return []
    def n(t):
        return unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode().upper()
    por_tipo = [v["id"] for v in vs if "APROVACAO" in n(v.get("tipo_folha"))]
    por_nome = [v["id"] for v in vs if "ARQUITETONICO RESIDENCIAL" in n(v.get("nome"))]
    return por_nome or por_tipo


def _sem_acento(t: str) -> str:
    return unicodedata.normalize("NFD", str(t or "")).encode("ascii", "ignore").decode().upper()


def alvo_pdf_aprovacao(rvt: pathlib.Path) -> pathlib.Path | None:
    """O PDF de aprovação que o PDF novo substitui. 01/12: na pasta do RR 03 QD 03 LT 05 havia também
    "ARQ APROVAÇÃO … - ERRADO.pdf"; pegar "o mais novo com APROVA no nome" podia trocar o arquivo errado.
    Fica de fora qualquer um com ERRADO/ANTIGO/VELHO/OLD/COPIA no nome e o temporário do robô."""
    fora = ("ERRADO", "ANTIGO", "VELHO", "OLD", "COPIA", "_ROBO_PDF")
    cands = [f for f in rvt.parent.glob("*.pdf")
             if "APROVACAO" in _sem_acento(f.name) and not any(x in _sem_acento(f.name) for x in fora)]
    cands.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    return cands[0] if cands else None


def guardar_backups_do_revit(rvt: pathlib.Path, avisos: list[str]) -> list[pathlib.Path]:
    """01/12: cada /salvar faz o Revit deixar "<modelo>.0001.rvt", ".0002.rvt"… (380 MB cada) ao lado do modelo, na
    pasta do OneDrive. Vão para o _backup do dia (não apaga nada)."""
    movidos = []
    bk = rvt.parent / "_backup" / time.strftime("%Y-%m-%d_%H%M")
    for f in rvt.parent.glob(rvt.stem + ".*.rvt"):
        if re.fullmatch(re.escape(rvt.stem) + r"\.\d{4}\.rvt", f.name):
            try:
                bk.mkdir(parents=True, exist_ok=True)
                shutil.move(str(f), str(bk / f.name))
                movidos.append(bk / f.name)
            except OSError as e:
                avisos.append("Não consegui mover %s para o _backup (%s)." % (f.name, type(e).__name__))
    return movidos


def _trabalhar_rotinas(ped, cfg, rvt, saida, log, revit, chave, primeira, avisos, urlopen, progresso, plano=None) -> dict:
    """Modo "rotinas" (01/12): a IA só escolhe; as rotinas prontas corrigem e conferem."""
    sessao = Sessao(revit, log=log, progresso=progresso)
    sessao.diario_arquivo = saida / "diagnostico.txt"
    modelo = modelo_ia(cfg)
    prefeitura = "Senador Canedo" if ped.get("prefeitura") == "SC" else "Goiânia"
    sessao.diario("=== pedido %s · %s · modo ROTINAS · modelo de IA %s" % (ped.get("id"), ped.get("obra"), modelo))
    folhas = prancha_aprovacao(revit)
    if not folhas:
        raise RuntimeError("não achei a folha ARQUITETÔNICO RESIDENCIAL (tipo .FOLHAS - APROVAÇÃO GERAL) no modelo")
    folha = folhas[0]
    sessao.diario("folha de aprovação: %d" % folha)
    if plano is None:
        progresso("lendo o despacho", sessao.passos)
        plano = correcoes_rotinas.planejar(lambda k, corpo: chamar_ia(k, corpo, urlopen=urlopen), chave, modelo, primeira,
                                           ped.get("obra") or "", prefeitura)
    sessao.diario("plano: " + json.dumps(plano, ensure_ascii=False))
    sessao.passos.append("IA: %d item(ns) no despacho." % len(plano))
    mudou = False
    for i in plano:
        if i["acao"] != "ROTINA":
            item = item_sem_revit(i)
        else:
            progresso("rotina %s" % i["rotina"], sessao.passos)
            try:
                item = correcoes_rotinas.rodar(revit, i["rotina"], i["params"], folha, pedido=i["pedido"], saida=saida, cfg=cfg,
                                              ped=ped)
            except Exception as e:
                item = {"pedido": i["pedido"], "rotina": i["rotina"], "status": "FALHOU",
                        "motivo": "a rotina %s parou: %s" % (i["rotina"], str(e)[:200])}
            mudou = mudou or bool(item.get("mudou"))
            sessao.diario("rotina %s %s -> %s · %s · %s" % (i["rotina"], json.dumps(i["params"], ensure_ascii=False),
                                                           item.get("status"), item.get("feito"), item.get("motivo")))
            for linha in item.pop("diag", None) or []:
                sessao.diario("    " + str(linha)[:1500])
        sessao.itens.append(item)
        sessao.passos.append("Item %s: %s" % (item["status"], item["pedido"][:120]))
    progresso("salvando e exportando o PDF", sessao.passos)
    pdf_final = None
    if mudou:
        try:
            s = revit.chamar("salvar", tempo=1800)
        except Exception as e:
            s = {"ok": False, "erro": "%s: %s" % (type(e).__name__, str(e)[:150])}
        if not s.get("ok"):
            # 03/12: antes o item ficava FEITO no relatório mesmo com o modelo sem salvar
            avisos.append("O modelo NÃO foi salvo (%s); as mudanças se perderam." % (s.get("erro") or "sem detalhe"))
            for it in sessao.itens:
                if it.get("mudou") and it.get("status") in ("FEITO", "CONFERIR"):
                    it["status"] = "FALHOU"
                    it["motivo"] = "a correção foi feita mas o Revit não salvou o modelo — refazer"
        else:
            guardar_backups_do_revit(rvt, avisos)
            pdf_final = exportar_pdf(revit, rvt, [folha], saida, avisos)
            if not pdf_final:
                sessao.itens.append({"pedido": "PDF de aprovação (ARQUITETÔNICO RESIDENCIAL)", "status": "FALHOU",
                                     "motivo": "o modelo foi corrigido e salvo, mas o PDF não foi exportado — exportar à mão"})
    else:
        sessao.passos.append("Nenhuma rotina mudou o modelo: não salvei nem troquei o PDF.")
    return {"itens": sessao.itens, "avisos": avisos, "pdf": str(pdf_final) if pdf_final else None,
            "passos": sessao.passos[-60:]}


def exportar_pdf(revit: Revit, rvt: pathlib.Path, pranchas: list[int], saida: pathlib.Path, avisos: list[str]):
    pasta = rvt.parent
    r = revit.chamar("pdf", {"ids": pranchas, "pasta": str(pasta), "nome": "_robo_pdf"}, tempo=1800)
    tmp = pasta / "_robo_pdf.pdf"
    if not r.get("ok") or not tmp.exists():
        avisos.append("O PDF não foi exportado (%s)." % (r.get("erro") or "sem detalhe"))
        return None
    alvo = alvo_pdf_aprovacao(rvt) or pasta / ("ARQ APROVAÇÃO - %s.pdf" % rvt.stem.replace("ARQ - ", "").replace("ARQ APROVAÇÃO - ", ""))
    if alvo.exists():
        bk = pasta / "_backup" / time.strftime("%Y-%m-%d_%H%M")
        bk.mkdir(parents=True, exist_ok=True)
        shutil.copy2(alvo, bk / alvo.name)
    shutil.copy2(tmp, alvo)
    tmp.unlink()
    copia = saida / alvo.name
    shutil.copy2(alvo, copia)
    return copia
