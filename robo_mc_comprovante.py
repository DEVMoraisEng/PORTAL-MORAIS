#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_mc_comprovante.py — o Tijolinho mostra o comprovante de UM pagamento (26/12/2026, Felipe: "Pode construir").

A tela pede (ação tijolinhoComprovante, PORTAL-API migration 0360), o portal põe "mc-comprovante" na FILA ROBÔ e o
servidor/robo_fila.py roda:

    python robo_mc_comprovante.py --busca <id do pedido> --tp <uuid> --parcelas <uuid,uuid> [--tudo]

1. abre UMA aba no Chrome do porteiro, que já está logado (não faz login, não pede código, não usa senha);
2. lista AGORA os anexos daquele lançamento e das baixas dele (acha também o que foi anexado hoje);
3. pede ao portal um lugar no depósito privado para cada arquivo e põe o arquivo lá (o robô não tem chave do depósito);
4. avisa o portal (POST /api/servico/base/tj-cp, com o token de serviço que os robôs da fila já usam).

28/12/2026: a tela resumida da parcela (/overview) não traz as baixas; sem elas o robô dizia "não tem comprovante" com o
comprovante lá. Agora, sem arquivo de baixa, abre o título (GET /trade-payables/{id}) e procura nas baixas dele.

SÓ LÊ o Mais Controle (GET). Sem --tudo traz só o comprovante; com --tudo, também boleto, nota e recibo.
A saída vai para o log público: só o código e a quantidade, nunca nome de arquivo, fornecedor, valor ou link."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import threading
import unicodedata

PRAZO_S = int(os.environ.get("MC_COMPROVANTE_PRAZO_S") or 180)
MAX_ARQUIVOS = 6
MAX_BYTES = 15 * 1024 * 1024
RE_UUID = re.compile(r"[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}", re.I)


class ErroLeitura(RuntimeError):
    """codigo = o que vai para o portal (sem dado nenhum)."""

    def __init__(self, codigo: str):
        super().__init__(codigo)
        self.codigo = codigo


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def sem_acento(s) -> str:
    s = unicodedata.normalize("NFD", str(s or ""))
    return "".join(c for c in s if not unicodedata.combining(c)).upper()


def eh_comprovante(origem: str, arq: dict) -> bool:
    """Anexo da baixa é comprovante. No lançamento, só o que tem "comprovante" no nome."""
    return origem == "PAID" or "COMPROV" in sem_acento(arq.get("name"))


def escolher(anexos: list, tudo: bool) -> tuple:
    """([(origem, arquivo)] na ordem de mostrar, quantos ficaram de fora)."""
    comp = [x for x in anexos if eh_comprovante(*x)]
    servem = comp + [x for x in anexos if x not in comp] if tudo else comp
    return servem[:MAX_ARQUIVOS], len(anexos) - len(servem[:MAX_ARQUIVOS])


def baixas_do_titulo(titulo, parcelas: list) -> tuple:
    """(ids das baixas, há parcela paga?). Só das parcelas pedidas: o comprovante de outra parcela não serve."""
    todas = [x for x in (titulo or {}).get("installments") or [] if isinstance(x, dict)]
    minhas = [x for x in todas if x.get("id") in parcelas] or ([] if parcelas and len(todas) > 1 else todas)
    ids, paga = [], bool(todas) and not minhas          # não deu para saber qual parcela é: não pode dizer "não tem"
    for x in minhas:
        pagos = [b for b in x.get("paids") or [] if isinstance(b, dict)]
        paga = paga or bool(pagos) or x.get("paid") is True or x.get("markedAsPaid") is True
        ids += [b["id"] for b in pagos if b.get("id") and b["id"] not in ids]
    return ids, paga


def pelo_titulo(leitor, tp: str, parcelas: list, ja: list) -> list:
    """Os anexos das baixas que a leitura da parcela não trouxe."""
    try:
        titulo = leitor._get("/trade-payables/%s" % tp)
    except Exception as e:      # noqa: BLE001 - _erro anota e sobe se a sessão caiu
        leitor._erro("/trade-payables/{uuid}", e)
        return []
    ids, paga = baixas_do_titulo(titulo, parcelas)
    if paga and not ids:
        raise ErroLeitura("MC_SEM_BAIXA")
    vistos = {a["id"] for _, a in ja}
    out = []
    for b in ids:
        for p in leitor.pastas("PAID", b):
            for a in leitor.arquivos_da_pasta(p):
                if a["id"] not in vistos:
                    vistos.add(a["id"])
                    out.append(("PAID", a))
    log("baixas pelo título: %d, arquivos: %d" % (len(ids), len(out)))
    return out


def com_extensao(nome, dados: bytes) -> str:
    """O Mais Controle guarda nomes sem ".pdf"; sem ela o portal só deixa baixar. O tipo sai do começo do arquivo."""
    nome = str(nome or "arquivo")
    if re.search(r"\.(pdf|jpe?g|png|webp)$", nome, re.I):
        return nome[-120:]
    ext = (".pdf" if dados[:5] == b"%PDF-" else ".jpg" if dados[:3] == b"\xff\xd8\xff" else ".png" if dados[:8] == b"\x89PNG\r\n\x1a\n"
           else ".webp" if dados[:4] == b"RIFF" and dados[8:12] == b"WEBP" else "")
    return nome[:120 - len(ext)] + ext


def listar(leitor, tp: str, parcelas: list) -> list:
    try:
        anexos, tp_lido, _ = leitor.anexos(0, {"tp": tp or None, "parcelas": parcelas, "baixas": []})
        if (tp or tp_lido) and not any(o == "PAID" for o, _ in anexos):
            anexos = anexos + pelo_titulo(leitor, tp or tp_lido, parcelas, anexos)
    except ErroLeitura:
        if not any(eh_comprovante(*x) for x in anexos):
            raise
    except RuntimeError as e:
        raise ErroLeitura("PORTEIRO_FORA" if "não está logado" in str(e) else "MC_FALHOU") from None
    # o leitor engole a falha de uma rota e segue: a lista pode estar incompleta. Só pode dizer "não tem" quem leu tudo.
    if leitor.erros_rota and not any(eh_comprovante(*x) for x in anexos):
        raise ErroLeitura("MC_FALHOU")
    return anexos


def baixar(leitor, arq: dict, http) -> bytes | None:
    """O arquivo, ou None quando passa do tamanho."""
    if int(arq.get("sizeInBytes") or arq.get("size") or 0) > MAX_BYTES:
        return None
    link = leitor.link(arq["id"])
    if not str(link).startswith("https://"):
        raise ErroLeitura("MC_SEM_LINK")
    with http.get(link, timeout=60, stream=True) as r:
        if r.status_code >= 300:
            raise ErroLeitura("MC_ARQUIVO_HTTP_%d" % r.status_code)
        partes, total = [], 0
        for p in r.iter_content(256 * 1024):
            total += len(p)
            if total > MAX_BYTES:
                return None
            partes.append(p)
    return b"".join(partes)


def atender(leitor, portal, http, busca: int, tp: str, parcelas: list, tudo: bool) -> dict:
    anexos = listar(leitor, tp, parcelas)
    escolhidos, fora = escolher(anexos, tudo)
    prontos, grandes = [], 0
    for origem, a in escolhidos:
        dados = baixar(leitor, a, http)
        if dados is None:
            grandes += 1
        elif dados:
            prontos.append((origem, a, dados))
    if escolhidos and not prontos:
        raise ErroLeitura("ARQUIVO_GRANDE_DEMAIS" if grandes else "ARQUIVO_VAZIO")
    lista = [{"nome": com_extensao(a.get("name"), d), "bytes": len(d), "comprovante": eh_comprovante(o, a)} for o, a, d in prontos]
    if lista:
        lugares = portal({"id": busca, "op": "lugares", "arquivos": lista}).get("lugares") or []
        if len(lugares) != len(lista):
            raise ErroLeitura("PORTAL_SEM_LUGAR")
        for (_, _, dados), lugar in zip(prontos, lugares):
            r = http.put(lugar["url"], data=dados, timeout=90, headers={"content-type": lugar["mime"], "x-upsert": "true"})
            if r.status_code >= 300:
                raise ErroLeitura("DEPOSITO_HTTP_%d" % r.status_code)
    return {"ok": True, "arquivos": lista, "outros": fora + grandes}


def buscar(portal, busca: int, tp: str, parcelas: list, tudo: bool) -> dict:
    erp = None
    try:
        import requests
        import robo_mc_anexos
        from venda.mc.erp import do_ambiente, pelo_porteiro
        if not pelo_porteiro():
            raise ErroLeitura("SO_NO_SERVIDOR")
        erp = do_ambiente()
        return atender(robo_mc_anexos.LeitorMC(erp), portal, requests, busca, tp, parcelas, tudo)
    except ErroLeitura as e:
        return {"ok": False, "erro": e.codigo}
    except Exception as e:      # noqa: BLE001 — a mensagem pode ter link ou nome: só o tipo do erro sai daqui
        nome = type(e).__name__
        log("falhou: %s" % nome)
        return {"ok": False, "erro": "PORTEIRO_FORA" if nome == "PorteiroErro" else "FALHOU_" + nome.upper()[:30]}
    finally:
        try:
            if erp is not None:
                erp.fechar()
        except Exception:       # noqa: BLE001
            pass


def pedir_portal(corpo: dict) -> dict:
    import notion_portal
    return notion_portal.Portal()._pedir("POST", "tj-cp", corpo)


def devolver(portal, busca: int, r: dict) -> bool:
    try:
        return bool(portal(dict(r, id=busca, op="concluir")).get("ok"))
    except Exception as e:      # noqa: BLE001
        log("não consegui devolver ao portal: %s" % type(e).__name__)
        return False


def resumo(r: dict, entregue: bool) -> str:
    return json.dumps({"situacao": "FEITO" if r.get("ok") else "ERRO", "codigo": r.get("erro") or "OK",
                       "arquivos": len(r.get("arquivos") or []), "devolvido": entregue})


def main(argv=None, portal=pedir_portal) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--busca", type=int, required=True)
    ap.add_argument("--tp", default="")
    ap.add_argument("--parcelas", default="")
    ap.add_argument("--tudo", action="store_true")
    a = ap.parse_args(argv)
    parcelas = [p for p in a.parcelas.split(",") if p]
    if a.busca <= 0 or not (a.tp or parcelas) or len(parcelas) > 6 or not all(RE_UUID.fullmatch(x) for x in parcelas + ([a.tp] if a.tp else [])):
        print(json.dumps({"situacao": "ERRO", "codigo": "PEDIDO_INVALIDO"}))
        return 1

    def estourou():
        r = {"ok": False, "erro": "DEMOROU"}
        print(resumo(r, devolver(portal, a.busca, r)), flush=True)
        os._exit(0)
    vigia = threading.Timer(PRAZO_S, estourou)
    vigia.daemon = True
    vigia.start()
    r = buscar(portal, a.busca, a.tp, parcelas, a.tudo)
    vigia.cancel()
    entregue = devolver(portal, a.busca, r)
    print(resumo(r, entregue))
    return 0 if entregue else 1


if __name__ == "__main__":
    sys.exit(main())
