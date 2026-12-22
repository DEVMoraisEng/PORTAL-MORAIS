# -*- coding: utf-8 -*-
"""Notion: ler a página da venda e escrever as duas colunas de retorno."""
from __future__ import annotations

import os
import sys

import requests

from . import regras as R


def _portal(metodo, caminho, corpo=None, sem_arquivos=False):
    """13/12: ROBOS_FONTE=banco = pedido de página às bases liberadas vai ao portal (notion_portal.py, na raiz do
    clone). None = segue para o Notion (desligado ou fora do escopo). Sem a variável, nada muda."""
    if not os.environ.get("ROBOS_FONTE"):
        return None
    import notion_portal
    return notion_portal.atender(metodo, caminho, corpo, origem=os.path.basename(sys.argv[0] or "venda/mc"),
                                 sem_arquivos=sem_arquivos)

API = "https://api.notion.com/v1"
VERSAO = "2022-06-28"


class Notion:
    def __init__(self, token: str, sessao=None, sem_arquivos: bool = False):
        #: 22/12: True = este robô não baixa arquivo da página; no banco, lê a venda mesmo com anexo guardado no Notion
        self.sem_arquivos = sem_arquivos
        self.token = token
        self.http = sessao or requests.Session()

    def _cab(self):
        return {"Authorization": "Bearer " + self.token, "Notion-Version": VERSAO,
                "Content-Type": "application/json"}

    def pagina(self, page_id: str) -> dict:
        p = _portal("GET", "/pages/" + page_id, sem_arquivos=self.sem_arquivos)
        if p is not None:
            return p
        r = self.http.get(API + "/pages/" + page_id, headers=self._cab(), timeout=60)
        if r.status_code >= 300:
            raise RuntimeError("Notion GET página -> HTTP %s: %s" % (r.status_code, r.text[:300]))
        return r.json()

    def linhas(self, db_id: str) -> list[dict]:
        """Todas as linhas de uma base (páginas com propriedades)."""
        out, cur = [], None
        while True:
            corpo = {"page_size": 100}
            if cur:
                corpo["start_cursor"] = cur
            j = _portal("POST", "/databases/%s/query" % db_id, corpo)
            if j is not None:
                out += j.get("results") or []
                if not j.get("has_more"):
                    return out
                cur = j.get("next_cursor")
                continue
            r = self.http.post(API + "/databases/%s/query" % db_id, json=corpo, headers=self._cab(), timeout=60)
            if r.status_code >= 300:
                raise RuntimeError("Notion query -> HTTP %s: %s" % (r.status_code, r.text[:300]))
            j = r.json()
            out += j.get("results") or []
            if not j.get("has_more"):
                return out
            cur = j.get("next_cursor")

    def baixar(self, url: str) -> bytes:
        r = self.http.get(url, timeout=120)
        if r.status_code >= 300:
            raise RuntimeError("download do arquivo -> HTTP %s" % r.status_code)
        return r.content

    def gravar_textos(self, page_id: str, props_atuais: dict, valores: dict) -> list[str]:
        """Grava texto nas colunas que EXISTEM (pelo nome normalizado). Devolve as que faltaram."""
        reais = {R.chave(k): (k, v.get("type")) for k, v in (props_atuais or {}).items()}
        props, faltou = {}, []
        for nome, texto in valores.items():
            achou = reais.get(R.chave(nome))
            if not achou or achou[1] != "rich_text":
                faltou.append(nome)
                continue
            props[achou[0]] = {"rich_text": [{"text": {"content": str(texto)[:1900]}}] if texto else []}
        if props and _portal("PATCH", "/pages/" + page_id, {"properties": props}) is not None:
            return faltou
        if props:
            r = self.http.patch(API + "/pages/" + page_id, json={"properties": props}, headers=self._cab(), timeout=60)
            if r.status_code >= 300:
                raise RuntimeError("Notion PATCH -> HTTP %s: %s" % (r.status_code, r.text[:300]))
        return faltou

    def gravar_numero(self, page_id: str, props_atuais: dict, nome: str, valor: float) -> bool:
        """Número numa coluna que EXISTE e é numérica. False = não há a coluna."""
        reais = {R.chave(k): (k, v.get("type")) for k, v in (props_atuais or {}).items()}
        achou = reais.get(R.chave(nome))
        if not achou or achou[1] != "number":
            return False
        corpo = {"properties": {achou[0]: {"number": valor}}}
        if _portal("PATCH", "/pages/" + page_id, corpo) is not None:
            return True
        r = self.http.patch(API + "/pages/" + page_id, json=corpo, headers=self._cab(), timeout=60)
        if r.status_code >= 300:
            raise RuntimeError("Notion PATCH -> HTTP %s: %s" % (r.status_code, r.text[:300]))
        return True

    def gravar_texto_longo(self, page_id: str, props_atuais: dict, nome: str, texto: str) -> bool:
        """Texto grande numa coluna rich_text, em pedaços de 1900 (o Notion aceita até 100). False = coluna não existe."""
        reais = {R.chave(k): (k, v.get("type")) for k, v in (props_atuais or {}).items()}
        achou = reais.get(R.chave(nome))
        if not achou or achou[1] != "rich_text":
            return False
        s = str(texto or "")
        if len(s) > 100 * 1900:
            raise ValueError("texto grande demais para o Notion")
        pedacos = [{"text": {"content": s[i:i + 1900]}} for i in range(0, len(s), 1900)]
        if _portal("PATCH", "/pages/" + page_id, {"properties": {achou[0]: {"rich_text": pedacos}}}) is not None:
            return True
        r = self.http.patch(API + "/pages/" + page_id, json={"properties": {achou[0]: {"rich_text": pedacos}}},
                            headers=self._cab(), timeout=60)
        if r.status_code >= 300:
            raise RuntimeError("Notion PATCH -> HTTP %s: %s" % (r.status_code, r.text[:300]))
        return True
