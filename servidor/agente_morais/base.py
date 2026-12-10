# -*- coding: utf-8 -*-
"""Base do AGENTE DE PROJETOS no servidor (fase 3, 10/12/2026): configuração, Supabase, custo e log.

Configuração (FORA do repositório): C:\\AUTOMAÇÕES MAIS CONTROLE\\_central\\robos-portal.json
    "robos": {"vars": {"SUPABASE_URL": "..."}, "supabase_key_arquivo": "..."}      (o mesmo das Correções)
    "agente": {                                                                      (tudo opcional)
        "chave_arquivo": "C:\\\\AUTOMAÇÕES MAIS CONTROLE\\\\_chaves\\\\anthropic-analista.txt",
        "modelo_fixo": "",              # vazio = teste A/B Opus 5.5 x Sonnet 5.5 sorteado pelo id da tarefa
        "esforco_ler": "medium", "esforco_laudo": "high",
        "max_zoom": 12,                 # quantas vezes o laudo pode pedir uma ampliação da prancha
        "ligado": true                  # false = a fila não abre o trabalhador (a página faz a análise como antes)
    }
A chave do Claude fica num arquivo em _chaves (o dono cola); sem ele, usa o da variável ANTHROPIC_API_KEY e,
por último, o arquivo da chave das Correções. Nada de chave no repositório (ele é público).
"""
from __future__ import annotations

import datetime as dt
import json
import os
import pathlib
import urllib.parse
import urllib.request

CENTRAL = pathlib.Path(os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central")
CONFIG = CENTRAL / "robos-portal.json"
LOGS = CENTRAL / "logs"
CHAVES = CENTRAL.parent / "_chaves"
BUCKET = "agente-projetos"
TABELA = "agente_tarefa"

#: mesma ordem do Apps Script (ANA_AB): o sorteio sai do próprio id da tarefa
MODELOS_AB = ["claude-opus-5-5", "claude-sonnet-5-5"]

#: US$ por milhão de tokens (entrada, saída, leitura de cache). Escrita de cache = 1,25 x entrada.
PRECOS = {
    "claude-opus-5-5": (4.0, 20.0, 0.20),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10),
    "claude-fable-5-2": (8.0, 40.0, 0.20),
    "claude-opus-5": (5.0, 25.0, 0.50),
    "claude-opus-4-8": (5.0, 25.0, 0.50),
    "claude-sonnet-5": (2.0, 10.0, 0.20),
}

PADRAO = {
    "chave_arquivo": str(CHAVES / "anthropic-analista.txt"),
    "chave_reserva": str(CHAVES / "anthropic-correcoes.txt"),
    "modelo_fixo": "",
    "esforco_ler": "medium",
    "esforco_laudo": "high",
    "max_zoom": 12,
    "max_paginas": 12,
    "ligado": True,
}


def agora_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def log(msg: str) -> None:
    """Log curto em _central\\logs\\agente-AAAA-MM-DD.log (sem nome de cliente nem CPF)."""
    try:
        LOGS.mkdir(parents=True, exist_ok=True)
        with open(LOGS / ("agente-%s.log" % dt.date.today().isoformat()), "a", encoding="utf-8") as f:
            f.write("%s %s\n" % (dt.datetime.now().strftime("%H:%M:%S"), str(msg)[:600]))
    except OSError:
        pass


def ler_config(caminho: pathlib.Path = CONFIG) -> dict:
    bruto = json.loads(caminho.read_text(encoding="utf-8-sig")) if caminho.exists() else {}
    c = dict(PADRAO)
    c.update(bruto.get("agente") or {})
    robos = bruto.get("robos") or {}
    c["_supa_url"] = str((robos.get("vars") or {}).get("SUPABASE_URL") or os.environ.get("SUPABASE_URL") or "").rstrip("/")
    arq = robos.get("supabase_key_arquivo")
    c["_supa_key"] = pathlib.Path(arq).read_text(encoding="utf-8").strip() if arq and pathlib.Path(arq).exists() \
        else os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    return c


def chave_claude(cfg: dict) -> str:
    for arq in (cfg.get("chave_arquivo"), None, cfg.get("chave_reserva")):
        if arq is None:
            v = os.environ.get("ANTHROPIC_API_KEY", "").strip()
            if v:
                return v
            continue
        p = pathlib.Path(str(arq))
        if p.exists():
            v = p.read_text(encoding="utf-8").strip()
            if v:
                return v
    return ""


def modelo_da_tarefa(tarefa_id: str, fixo: str = "") -> str:
    """Igual ao anaModeloClaude_ do Apps Script: hash do id → Opus ou Sonnet (50/50, sempre o mesmo para o id)."""
    if fixo:
        return fixo
    h = 0
    for ch in str(tarefa_id):
        h = (h * 31 + ord(ch)) % 1000003
    return MODELOS_AB[h % 2]


class Uso:
    """Soma o usage de todas as chamadas de uma tarefa e converte em US$."""

    def __init__(self):
        self.por_modelo: dict[str, dict] = {}

    def somar(self, modelo: str, usage) -> None:
        if usage is None:
            return
        g = (lambda k: getattr(usage, k, None)) if not isinstance(usage, dict) else usage.get
        d = self.por_modelo.setdefault(modelo, {"entrada": 0, "saida": 0, "cache_le": 0, "cache_grava": 0, "chamadas": 0})
        d["entrada"] += int(g("input_tokens") or 0)
        d["saida"] += int(g("output_tokens") or 0)
        d["cache_le"] += int(g("cache_read_input_tokens") or 0)
        d["cache_grava"] += int(g("cache_creation_input_tokens") or 0)
        d["chamadas"] += 1

    def usd(self) -> float:
        total = 0.0
        for m, d in self.por_modelo.items():
            pe, ps, pc = PRECOS.get(m, PRECOS["claude-opus-5-5"])
            total += (d["entrada"] * pe + d["saida"] * ps + d["cache_le"] * pc + d["cache_grava"] * pe * 1.25) / 1e6
        return round(total, 4)

    def resumo(self) -> dict:
        return {"usd": self.usd(), "por_modelo": self.por_modelo}


class Supa:
    """Cliente mínimo do Supabase (REST + Storage) com a service key."""

    def __init__(self, url: str, chave: str, bucket: str = BUCKET):
        if not (url and chave):
            raise RuntimeError("falta SUPABASE_URL / supabase_key_arquivo em robos-portal.json › robos")
        self.url, self.chave, self.bucket = url, chave, bucket

    def _h(self, extra=None) -> dict:
        h = {"apikey": self.chave, "Authorization": "Bearer " + self.chave}
        h.update(extra or {})
        return h

    def rest(self, metodo: str, caminho: str, corpo=None, prefer: str = ""):
        h = self._h({"Accept": "application/json"})
        if prefer:
            h["Prefer"] = prefer
        data = None
        if corpo is not None:
            data = json.dumps(corpo, ensure_ascii=False, default=str).encode("utf-8")
            h["Content-Type"] = "application/json"
        req = urllib.request.Request("%s/rest/v1/%s" % (self.url, caminho), data=data, method=metodo, headers=h)
        with urllib.request.urlopen(req, timeout=60) as r:
            txt = r.read().decode("utf-8")
        return json.loads(txt) if txt else None

    def baixar(self, caminho: str) -> bytes:
        req = urllib.request.Request("%s/storage/v1/object/%s/%s" % (self.url, self.bucket, urllib.parse.quote(caminho)),
                                     headers=self._h())
        with urllib.request.urlopen(req, timeout=180) as r:
            return r.read()
