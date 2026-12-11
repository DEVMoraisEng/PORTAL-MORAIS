# -*- coding: utf-8 -*-
"""
importar_orcamento_mc.py — ETAPA 2 do robô do orçamento (30/11/2026): grava no Mais Controle o orçamento da planilha
prévia do portal pelo "Importar Orçamento" do próprio MC (Obras › Orçamento › abrir o orçamento › Importar Excel ou PDF).

O caminho foi visto na tela, com o dono, na importação de teste da MACEIO QD 129 LT 71A (sem orça 48, 30/11):
  1. create-planning-import-upload-url {fileName, planningId}          → uploadUrl (S3), fileKey, contentType
  2. PUT do .xlsx no uploadUrl
  3. list-planning-import-worksheets {fileName, fileKey}                → abas do arquivo
  4. create-planning-import {planningId, fileName, fileKey, worksheetName, mode: ADVANCED, bases Própria}
                                                                        → sessionId (rascunho, linhas lidas)
  5. match-planning-import-catalog {sessionId}                          → o MC liga as linhas ao catálogo (código/IA)
  6. para cada linha: search-planning-import-catalog-items {kind, term: código} e
     set-planning-import-row-link {rowId, kind, catalogItemId}          → o robô CONFERE e corrige o vínculo pelo código
  7. get-planning-import-catalog-cost-status até DONE
  8. finish-planning-import-review → dispatch-planning-import → get-planning-import-session até APPLIED
Qualquer falha antes do passo 8: cancel-planning-import (o MC não fica com importação aberta).

Regras: só importa em orçamento VAZIO (o MC acrescenta os itens depois dos que já existem — duplicaria); linha sem código
do MC fica de fora da planilha (o MC criaria item novo no catálogo); linha que o robô não consegue ligar pelo código
cancela a importação inteira (nada é gravado).
"""
from __future__ import annotations

import json
import time
import urllib.request

URL_IMPORT = "https://26vc0v1mr2.execute-api.us-east-1.amazonaws.com/prod/commands/"
# bases "Própria" da Morais (vistas na tela em 30/11/2026: composições e insumos)
BASE_COMPOSICOES = "28269b20-f740-416b-bd13-2533926bf17f"
BASE_INSUMOS = "c33b3768-085b-494b-a372-7c921f9c110c"
ABA = "Planilha de Importação"
FIM_RUIM = ("FAILED", "ERROR", "CANCELED", "CANCELLED", "DISCARDED")


class ErroImportacao(RuntimeError):
    pass


class Importacao:
    def __init__(self, aba, cab: dict, log=print):
        self.aba, self.log = aba, log
        self.cab = {k: v for k, v in (cab or {}).items() if k.lower() in ("authorization", "company-id", "organization-unit-id")}
        self.cab.update({"content-type": "application/json", "accept": "application/json"})
        self.sessao = None

    def cmd(self, nome: str, corpo: dict) -> dict:
        st, txt = self.aba.fetch("POST", URL_IMPORT + nome, dict(self.cab), corpo)
        if st >= 300:
            raise ErroImportacao("%s devolveu HTTP %s: %s" % (nome, st, (txt or "")[:300]))
        try:
            return json.loads(txt or "{}") or {}
        except ValueError:
            return {}

    def esperar(self, nome: str, corpo: dict, pronto, prazo_s: int, passo_s: float = 2.0) -> dict:
        fim, r = time.time() + prazo_s, {}
        while time.time() < fim:
            r = self.cmd(nome, corpo)
            if pronto(r):
                return r
            time.sleep(passo_s)
        raise ErroImportacao("%s não terminou em %d s (último: %s)" % (nome, prazo_s, json.dumps(r, ensure_ascii=False)[:200]))

    def cancelar(self) -> None:
        if self.sessao:
            try:
                self.cmd("cancel-planning-import", {"sessionId": self.sessao})
                self.log("importação cancelada no MC (nada foi gravado)")
            except Exception as e:
                self.log("aviso: não consegui cancelar a importação %s: %s" % (self.sessao, str(e)[:200]))

    def achar_no_catalogo(self, kind: str, cod: str, nome: str) -> dict | None:
        """02/12/2026 (MACEIO QD 129 LT 71A): a busca do MC recusa termo com menos de 2 letras (HTTP 400 "Too small:
        expected string to have >=2 characters") — e os insumos AREIA Fina/Grossa/Média e BRITA 0/1 têm código de 1
        dígito (1, 2, 4, 5, 7). A recusa derrubava a importação inteira. Agora termo curto não vai para a busca (o item
        é achado pelo nome e conferido pelo código) e uma busca recusada só passa para o termo seguinte."""
        cod = str(cod or "").strip()
        termos = []
        for t in (cod, str(nome or "").strip()[:60]):
            if len(t) >= 2 and t not in termos:
                termos.append(t)
        for termo in termos:
            try:
                r = self.cmd("search-planning-import-catalog-items", {"sessionId": self.sessao, "kind": kind, "term": termo, "limit": 20})
            except ErroImportacao as e:
                self.log("aviso: busca no catálogo por %r recusada (%s) — tento o próximo termo" % (termo, str(e)[:160]))
                continue
            it = next((i for i in r.get("items") or [] if str(i.get("code") or "").strip() == cod), None)
            if it:
                return it
        return None

    def importar(self, planning_id: str, nome_arquivo: str, xlsx: bytes, mapa: dict) -> dict:
        """mapa: índice da planilha (ex.: "5.2") → {"cod", "tipo": COMPOSITION/INPUT, "nome"} de cada Item."""
        ativa = self.cmd("get-active-planning-import", {"planningId": planning_id})
        if isinstance(ativa, dict) and ativa.get("sessionId") and str(ativa.get("status") or "").upper() not in ("APPLIED",) + FIM_RUIM:
            raise ErroImportacao("já há uma importação aberta no MC para este orçamento (situação %s) — conclua ou descarte "
                                 "lá (Importar Orçamento) e envie de novo" % ativa.get("status"))
        up = self.cmd("create-planning-import-upload-url", {"fileName": nome_arquivo, "planningId": planning_id})
        if not up.get("uploadUrl") or not up.get("fileKey"):
            raise ErroImportacao("o MC não devolveu o endereço para subir a planilha")
        req = urllib.request.Request(up["uploadUrl"], data=xlsx, method="PUT", headers={
            "Content-Type": up.get("contentType") or "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"})
        with urllib.request.urlopen(req, timeout=120) as resp:
            if resp.status >= 300:
                raise ErroImportacao("a planilha não subiu (HTTP %s)" % resp.status)
        abas = self.cmd("list-planning-import-worksheets", {"fileName": nome_arquivo, "fileKey": up["fileKey"]})
        if ABA not in (abas.get("worksheets") or []):
            raise ErroImportacao("o MC não achou a aba %s no arquivo (%s)" % (ABA, abas.get("worksheets")))
        s = self.cmd("create-planning-import", {
            "planningId": planning_id, "fileName": nome_arquivo, "fileKey": up["fileKey"], "worksheetName": ABA,
            "mode": "ADVANCED", "compositionBaseIds": [BASE_COMPOSICOES], "inputBaseIds": [BASE_INSUMOS],
            "targetCompositionBaseId": BASE_COMPOSICOES, "targetInputBaseId": BASE_INSUMOS})
        self.sessao = s.get("sessionId")
        if not self.sessao:
            raise ErroImportacao("o MC não abriu a importação: %s" % json.dumps(s, ensure_ascii=False)[:200])
        try:
            ses = self.esperar("get-planning-import-session", {"sessionId": self.sessao},
                               lambda r: (r.get("rowCount") or 0) > 0 or str(r.get("status") or "").upper() in FIM_RUIM, 120)
            if str(ses.get("status") or "").upper() in FIM_RUIM or ses.get("errorMessage"):
                raise ErroImportacao("o MC recusou a planilha: %s" % (ses.get("errorMessage") or ses.get("status")))
            if ses.get("errorCount") or ses.get("structureErrorCount"):
                raise ErroImportacao("o MC achou %s erro(s) na planilha (%s de estrutura)" % (ses.get("errorCount"), ses.get("structureErrorCount")))
            self.log("planilha lida pelo MC: %s linhas" % ses.get("rowCount"))
            m = self.cmd("match-planning-import-catalog", {"sessionId": self.sessao})
            self.log("vínculos do MC: %s pelo código, %s sugeridos, %s pela IA" % (m.get("automatic"), m.get("suggested"), m.get("unverified")))
            linhas = self.cmd("list-planning-import-links", {"sessionId": self.sessao, "link": "ALL"}).get("rows") or []
            certos = trocados = 0
            falta = []
            for r in linhas:
                info = mapa.get(str(r.get("index") or ""))
                if not info or not info.get("cod"):
                    falta.append("%s %s (sem código)" % (r.get("index"), str(r.get("name") or "")[:40]))
                    continue
                it = self.achar_no_catalogo(info["tipo"], info["cod"], info["nome"])
                if not it:
                    falta.append("%s %s (código %s não achado no catálogo)" % (r.get("index"), info["nome"][:40], info["cod"]))
                    continue
                link = r.get("link") or {}
                if link.get("id") == it.get("id") and str(r.get("kind") or "") == info["tipo"]:
                    certos += 1
                    continue
                self.cmd("set-planning-import-row-link", {"sessionId": self.sessao, "rowId": r["id"], "kind": info["tipo"],
                                                          "catalogItemId": it["id"]})
                trocados += 1
            self.log("vínculos conferidos pelo código: %d certos, %d corrigidos, %d sem vínculo" % (certos, trocados, len(falta)))
            if falta:
                raise ErroImportacao("%d linha(s) sem item do catálogo do MC: %s" % (len(falta), "; ".join(falta[:8])))
            self.esperar("get-planning-import-catalog-cost-status", {"sessionId": self.sessao},
                         lambda r: str(r.get("status") or "").upper() in ("DONE",) + FIM_RUIM, 180)
            fin = self.cmd("finish-planning-import-review", {"sessionId": self.sessao})
            if str(fin.get("status") or "").upper() != "READY":
                raise ErroImportacao("a conferência final não ficou pronta (situação %s)" % fin.get("status"))
        except Exception:
            self.cancelar()
            raise
        self.cmd("dispatch-planning-import", {"sessionId": self.sessao})
        self.log("importação enviada ao MC — gravando")
        ses = self.esperar("get-planning-import-session", {"sessionId": self.sessao},
                           lambda r: str(r.get("status") or "").upper() in ("APPLIED",) + FIM_RUIM, 600, 5)
        if str(ses.get("status") or "").upper() != "APPLIED":
            raise ErroImportacao("o MC não terminou de gravar: %s %s" % (ses.get("status"), ses.get("errorMessage") or ""))
        return {"linhas": ses.get("rowCount"), "certos": certos, "corrigidos": trocados, "sessao": self.sessao}
