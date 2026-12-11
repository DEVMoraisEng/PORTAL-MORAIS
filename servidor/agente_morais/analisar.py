# -*- coding: utf-8 -*-
"""Modo ANALISAR no servidor (fase 3, 10/12/2026).

Mesmo caminho da página (para o laudo sair igual ou melhor, nunca pior), mas sem o limite de 6 minutos do Apps Script:
  1. abre o PDF (até 12 páginas), corta em recortes como a página e lê o texto do PDF;
  2. descobre a prefeitura (texto da prancha; se não der, a IA lê o carimbo) — regras de uma prefeitura nunca julgam
     projeto de outra;
  3. lê os recortes em lotes de 6 (3 ao mesmo tempo), com o checklist ATIVO daquela prefeitura vindo do Supabase;
  4. emite o laudo com duas ferramentas que a página não tem: ver_prancha (amplia qualquer pedaço da folha em alta
     resolução) e calcular (as contas da página, em código).
Modelo: teste A/B Opus 5.5 x Sonnet 5.5 pelo id da tarefa (igual ao Apps Script); effort explícito (ler=medium,
laudo=high); fallbacks "default" para recusa. O custo de cada chamada vai para agente_tarefa.custo_usd."""
from __future__ import annotations

import concurrent.futures as cf
import datetime as dt
import json
import re

from . import base, contas, prancha, prompts, retornos

POR_LOTE = 6
PARALELO = 3
BETA_FALLBACK = "server-side-fallback-2026-07-01"
#: erros que não adianta a página tentar de novo do jeito antigo (o mesmo problema volta)
FATAIS = {"CHAVE_IA_INVALIDA", "IA_SEM_CREDITO", "PDF_INVALIDO", "PREFEITURA_INDEFINIDA"}


class Falha(Exception):
    def __init__(self, codigo: str, detalhe: str = ""):
        super().__init__("%s: %s" % (codigo, detalhe) if detalhe else codigo)
        self.codigo, self.detalhe = codigo, detalhe


FERRAMENTAS = [
    {"name": "ver_prancha",
     "description": "Amplia um pedaço da prancha em alta resolução e devolve a imagem. Coordenadas em frações da folha: "
                    "x0,x1 da esquerda (0) para a direita (1); y0,y1 de cima (0) para baixo (1). Ex.: o quarto inferior "
                    "direito da página 1 é pagina=1, x0=0.5, y0=0.5, x1=1, y1=1. Quanto menor o pedaço, maior o zoom.",
     "strict": True, "eager_input_streaming": True,
     "input_schema": {"type": "object", "additionalProperties": False,
                      "properties": {"pagina": {"type": "integer", "description": "número da página do PDF (1, 2, ...)"},
                                     "x0": {"type": "number"}, "y0": {"type": "number"},
                                     "x1": {"type": "number"}, "y1": {"type": "number"},
                                     "motivo": {"type": "string", "description": "o que você quer ler ali (ex.: cota do recuo frontal)"}},
                      "required": ["pagina", "x0", "y0", "x1", "y1", "motivo"]}},
    {"name": "calcular",
     "description": "Faz as contas do checklist (índice permeável, caixa de recarga, acessos, vagas, iluminação, frações...) "
                    "com os números LIDOS na prancha, no mesmo formato do campo \"numeros\" do laudo. Devolve cada conta com o "
                    "veredito (ATENDE / NÃO ATENDE) e o ID da regra.",
     "eager_input_streaming": True,
     "input_schema": {"type": "object",
                      "properties": {"numeros": {"type": "object", "description": "o objeto \"numeros\" do laudo, só com o que foi lido"}},
                      "required": ["numeros"]}},
]


def json_da_resposta(txt: str):
    """Igual ao anaJson_ do Apps Script: do primeiro { ao último }."""
    t = str(txt or "").strip()
    t = re.sub(r"^```(?:json)?|```$", "", t, flags=re.M).strip()
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        return None
    try:
        return json.loads(t[a:b + 1])
    except ValueError:
        return None


def _texto(msg) -> str:
    return "".join(getattr(b, "text", "") or "" for b in (msg.content or []) if getattr(b, "type", "") == "text")


class Analise:
    def __init__(self, tarefa: dict, supa, cliente, cfg: dict, progresso=None, hoje: str | None = None):
        self.t, self.supa, self.cli, self.cfg = tarefa, supa, cliente, cfg
        self.ent = tarefa.get("entrada") or {}
        self.modelo = tarefa.get("modelo") or base.modelo_da_tarefa(tarefa.get("id") or "", cfg.get("modelo_fixo") or "")
        self.uso = base.Uso()
        self.progresso = progresso or (lambda txt: None)
        self.hoje = hoje or dt.date.today().strftime("%d/%m/%Y")
        self.doc = None
        self.zooms = 0

    # ------------------------------------------------------------------ IA
    def chamar(self, sistema: str, mensagens: list, esforco: str, max_tokens: int, ferramentas=None):
        from anthropic import APIStatusError, AuthenticationError, PermissionDeniedError, RateLimitError
        kw = dict(model=self.modelo, max_tokens=max_tokens,
                  system=[{"type": "text", "text": sistema, "cache_control": {"type": "ephemeral"}}],
                  messages=mensagens, thinking={"type": "adaptive"}, output_config={"effort": esforco},
                  betas=[BETA_FALLBACK], fallbacks="default")
        if ferramentas:
            kw["tools"] = ferramentas
        try:
            with self.cli.beta.messages.stream(**kw) as s:
                msg = s.get_final_message()
        except AuthenticationError as e:
            raise Falha("CHAVE_IA_INVALIDA", str(e)[:120])
        except PermissionDeniedError as e:
            raise Falha("CHAVE_IA_INVALIDA", str(e)[:120])
        except RateLimitError as e:
            raise Falha("IA_OCUPADA", str(e)[:120])
        except APIStatusError as e:
            m = str(e).lower()
            if "credit balance" in m or "billing" in m:
                raise Falha("IA_SEM_CREDITO", str(e)[:120])
            if getattr(e, "status_code", 0) in (429, 500, 502, 503, 529):
                raise Falha("IA_OCUPADA", str(e)[:120])
            raise Falha("ERRO_IA", str(e)[:200])
        self.uso.somar(getattr(msg, "model", None) or self.modelo, getattr(msg, "usage", None))
        return msg

    # ------------------------------------------------------------------ dados
    def regras(self, p: str) -> tuple[dict, list[dict]]:
        pref = (self.supa.rest("GET", "agente_prefeitura?codigo=eq.%s&select=codigo,nome,leis" % p) or [{}])[0]
        lista = self.supa.rest("GET", "agente_regra?prefeitura=eq.%s&status=eq.ativa&select=id,texto,grupo,recorrencia,alterada_em&order=grupo,id" % p) or []
        if not lista:
            raise Falha("SEM_REGRAS", "nenhuma regra ativa para %s no Supabase" % p)
        return pref, lista

    def prefeitura(self, imgs: list, texto: str) -> tuple[str, str]:
        e = self.ent
        escolhida = "EXE" if e.get("modo") == "exe" else (e.get("pref") or None)
        if escolhida == "EXE":
            return "EXE", ""
        det = prancha.detectar(texto, e.get("arquivo") or "")
        if e.get("auto", True) or not escolhida:
            achou = det["p"]
            if not achou:
                self.progresso("lendo o município no carimbo")
                gerais = [x for x in imgs if x.get("geral")][:1]
                cantos = [x for x in imgs if not x.get("geral")][-3:]
                blocos = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": prancha.b64(x["jpeg"])}}
                          for x in gerais + cantos] + [{"type": "text", "text": prompts.MUNICIPIO}]
                msg = self.chamar("Você lê pranchas de projeto arquitetônico em Goiás.", [{"role": "user", "content": blocos}],
                                  self.cfg.get("esforco_ler") or "medium", 2000)
                m = str((json_da_resposta(_texto(msg)) or {}).get("municipio") or "").upper()
                achou = "SC" if "CANEDO" in m else ("GYN" if "GOI" in m else None)
            if not achou:
                if not escolhida:
                    raise Falha("PREFEITURA_INDEFINIDA", "a prancha não deixou claro o município")
                return escolhida, "A prancha não deixou claro o município. A análise seguiu a sua escolha: %s." % self.nome(escolhida)
            return achou, ""
        if det["p"] and det["p"] != escolhida:
            return escolhida, "Atenção: você escolheu %s, mas o texto da prancha parece de %s. A análise seguiu a sua escolha." % (
                self.nome(escolhida), self.nome(det["p"]))
        return escolhida, ""

    @staticmethod
    def nome(p: str) -> str:
        return {"GYN": "Goiânia", "SC": "Senador Canedo", "EXE": "Projeto executivo"}.get(p, p)

    # ------------------------------------------------------------------ passos
    def ler_lote(self, sistema: str, p: str, lote: list[dict]):
        blocos = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": prancha.b64(x["jpeg"])}} for x in lote]
        blocos.append({"type": "text", "text": prompts.recortes(p, lote)})
        msg = self.chamar(sistema, [{"role": "user", "content": blocos}], self.cfg.get("esforco_ler") or "medium", 16000)
        if msg.stop_reason == "refusal":
            raise Falha("LEITURA_RECUSADA")
        j = json_da_resposta(_texto(msg))
        if j is None:
            raise Falha("RESPOSTA_ILEGIVEL")
        return j

    def ferramenta(self, nome: str, ent: dict, max_zoom: int):
        if nome == "ver_prancha":
            if self.zooms >= max_zoom:
                return "Limite de ampliações atingido. Emita o laudo com o que já tem."
            try:
                jpg = prancha.ver(self.doc, int(ent.get("pagina")), ent.get("x0"), ent.get("y0"), ent.get("x1"), ent.get("y1"))
            except (TypeError, ValueError) as e:
                return "Não consegui ampliar: %s" % e
            self.zooms += 1
            self.progresso("ampliando a prancha (%d): %s" % (self.zooms, str(ent.get("motivo") or "")[:80]))
            return [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg", "data": prancha.b64(jpg)}}]
        if nome == "calcular":
            n = ent.get("numeros")
            if not isinstance(n, dict):
                return "Mande {\"numeros\": {...}} com os campos do laudo."
            return contas.texto(contas.contas(self.p, n))
        return "ferramenta desconhecida"

    def emitir_laudo(self, sistema: str, pedido: str) -> dict:
        max_zoom = int(self.cfg.get("max_zoom") or 12)
        msgs = [{"role": "user", "content": [{"type": "text", "text": pedido}]}]
        esforco = self.cfg.get("esforco_laudo") or "high"
        for _ in range(max_zoom + 8):
            msg = self.chamar(sistema, msgs, esforco, 32000, FERRAMENTAS)
            if msg.stop_reason == "refusal":
                raise Falha("LEITURA_RECUSADA", "a IA recusou o laudo")
            msgs.append({"role": "assistant", "content": msg.content})
            usos = [b for b in msg.content if getattr(b, "type", "") == "tool_use"]
            if msg.stop_reason == "tool_use" and usos:
                res = []
                for u in usos:
                    saida = self.ferramenta(u.name, u.input if isinstance(u.input, dict) else {}, max_zoom)
                    res.append({"type": "tool_result", "tool_use_id": u.id, "content": saida})
                msgs.append({"role": "user", "content": res})
                continue
            j = json_da_resposta(_texto(msg))
            if j is not None:
                return j
            if msg.stop_reason == "max_tokens":
                raise Falha("RESPOSTA_CORTADA")
            msgs.append({"role": "user", "content": [{"type": "text", "text": "Responda agora SOMENTE com o JSON do laudo, no formato pedido."}]})
        raise Falha("RESPOSTA_ILEGIVEL", "o laudo não saiu em JSON")

    # ------------------------------------------------------------------ tudo
    def rodar(self) -> dict:
        e = self.ent
        self.progresso("baixando o PDF")
        try:
            self.doc = prancha.abrir(self.supa.baixar(str(e.get("caminho") or "")))
        except Exception as x:
            if isinstance(x, Falha):
                raise
            raise Falha("PDF_INVALIDO", "%s: %s" % (type(x).__name__, str(x)[:120]))
        np = min(len(self.doc), int(self.cfg.get("max_paginas") or 12))
        avisos = []
        if len(self.doc) > np:
            avisos.append("PDF com %d páginas: li as %d primeiras." % (len(self.doc), np))
        dpi = int(e.get("dpi") or 150)
        imgs, texto, grades = [], "", {}
        for n in range(1, np + 1):
            self.progresso("cortando a prancha %d de %d" % (n, np))
            r = prancha.recortes(self.doc, n, dpi)
            imgs += r["imgs"]
            texto += "\n[P%d] %s" % (n, r["texto"])
            grades[n] = r["grade"]
        p, aviso = self.prefeitura(imgs, texto)
        self.p = p
        pref, regras = self.regras(p)
        sistema = prompts.contexto(p, pref, regras, e.get("tipo") or "", e.get("obs") or "", self.hoje)
        lotes = [imgs[i:i + POR_LOTE] for i in range(0, len(imgs), POR_LOTE)]
        leituras: list = [None] * len(lotes)
        falhas, feitos = 0, 0
        self.progresso("lendo %d recortes em %d lotes (%s)" % (len(imgs), len(lotes), self.nome(p)))
        with cf.ThreadPoolExecutor(max_workers=PARALELO) as ex:
            fut = {ex.submit(self.ler_lote, sistema, p, lote): k for k, lote in enumerate(lotes)}
            for f in cf.as_completed(fut):
                k = fut[f]
                try:
                    leituras[k] = f.result()
                except Falha as x:
                    if x.codigo in FATAIS:
                        raise
                    falhas += 1
                    leituras[k] = {"erro": "leitura falhou (%s)" % x.codigo, "imagens": [i["rot"] for i in lotes[k]]}
                feitos += 1
                self.progresso("leitura %d de %d concluída" % (feitos, len(lotes)))
        if falhas == len(lotes):
            raise Falha("SEM_LEITURA", "nenhuma leitura da prancha deu certo")
        # 11/12: retornos da equipe (botões Certo/Parcial/Errou) entram no laudo; regra que a equipe marcou "Errou"
        # 3+ vezes desde a última mudança sai "conferir" (agente_morais/retornos.py)
        try:
            rets = retornos.carregar(self.supa, regras)
        except Exception:
            rets = {}
            avisos.append("Não consegui ler os retornos da equipe; o laudo saiu sem eles.")
        self.progresso("cruzando as peças e emitindo o laudo")
        pedido = prompts.laudo(p, leituras, texto, e.get("ant") or "", grades, int(self.cfg.get("max_zoom") or 12))
        bloco = retornos.texto(rets)
        if bloco:
            pedido = pedido.replace("\nFERRAMENTAS (", bloco + "\nFERRAMENTAS (", 1)
        laudo = self.emitir_laudo(sistema, pedido)
        travadas = retornos.travar(laudo, rets)
        if travadas:
            avisos.append("Regra(s) em revisão pela equipe saíram \"conferir\": %s." % ", ".join(sorted(set(travadas))))
        return {"p": p, "laudo": laudo, "falhas": falhas, "aviso": " ".join([aviso] + avisos).strip(),
                "arquivo": str(e.get("arquivo") or "")[:200], "servidor": True, "zooms": self.zooms,
                "paginas": np, "recortes": len(imgs), "uso": self.uso.resumo()}
