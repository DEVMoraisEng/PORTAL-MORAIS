# -*- coding: utf-8 -*-
"""Baixa automática no Mais Controle do Pix pago (sinal e reserva) da venda do condomínio (pedido do dono de
18/12/2026, aprovado por ele em 22/12).

Entrada (pedido "mc-pix-baixa" da fila): a venda (MC - VENDA ID) e os Pix confirmados pelo Sicoob
[{txid, tipo SINAL|RESERVA, valor, data, banco, agencia, conta}]. Só baixa quando NÃO há dúvida:
  - nenhuma parcela de sinal da venda tem recebimento que este robô não fez (pode ter sido baixa à mão);
  - o valor cabe no que falta da parcela (não divide entre parcelas);
  - a conta do Pix é UMA conta do Mais Controle (agência e número).
Qualquer dúvida vira CONFERIR: não grava nada e alguém dá a baixa à mão.

Contra baixa dupla: antes de gravar, anota TENTANDO num arquivo por txid FORA do repositório (criado com exclusividade);
um txid que já tem anotação nunca é enviado de novo, mesmo que o robô tenha morrido no meio.

Só grava com "pode_gravar_pix_baixa": true na fila E o arquivo _central/PIX_BAIXA_APLICAR.txt (só o dono cria).
O stdout (vai ao RESULTADO da fila e ao log) leva só txid, situação e código: nunca nome, conta ou valor."""
from __future__ import annotations

import argparse
import json
import os
import pathlib
import re
import sys
import unicodedata

from . import regras as R
from .erp import ErpErro, do_ambiente, faltam_segredos
from .recebimentos import (CENTAVO, COL_VENDA_ID, RE_ISO, Recusa, _id_venda, _numeros, _por_chave, _r2, _valor,
                           falta_receber, recebido, recibos, tipo_da_parcela)

#: vai no RESULTADO da fila: diz qual código o servidor rodou
VERSAO = 3
RE_TXID = re.compile(r"^[A-Za-z0-9]{8,35}$")
RAIZ_REPO = pathlib.Path(__file__).resolve().parents[2]


def pasta_livro() -> pathlib.Path:
    d = os.environ.get("MC_PIX_LIVRO") or os.path.join(
        os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central", "pix-baixas")
    p = pathlib.Path(d).resolve()
    if p == RAIZ_REPO or RAIZ_REPO in p.parents:
        raise Recusa("LIVRO_NO_REPOSITORIO", "a pasta das anotações do Pix fica dentro do repositório")
    p.mkdir(parents=True, exist_ok=True)
    return p


class Livro:
    """Uma anotação por txid: {situacao: TENTANDO|BAIXADO, parcela, recibo}."""

    def __init__(self, pasta=None):
        self.pasta = pathlib.Path(pasta) if pasta else pasta_livro()

    def _arq(self, txid):
        return self.pasta / (txid + ".json")

    def ler(self, txid) -> dict | None:
        a = self._arq(txid)
        if not a.exists():
            return None
        try:
            return json.loads(a.read_text(encoding="utf-8")) or {"situacao": "TENTANDO"}
        except (OSError, ValueError):   # anotação estragada = houve tentativa: não repete
            return {"situacao": "TENTANDO"}

    def reservar(self, txid, dado) -> bool:
        try:
            with open(self._arq(txid), "x", encoding="utf-8") as f:
                json.dump(dado, f)
                f.flush()
                os.fsync(f.fileno())
            return True
        except FileExistsError:
            return False

    def gravar(self, txid, dado):
        self._arq(txid).write_text(json.dumps(dado), encoding="utf-8")

    def recibos_nossos(self) -> set:
        out = set()
        for a in self.pasta.glob("*.json"):
            r = (self.ler(a.stem) or {}).get("recibo")
            if r:
                out.add(r)
        return out


def ler_pix(lista) -> list:
    """Só os itens completos; o resto é ignorado."""
    out, vistos = [], set()
    for x in lista if isinstance(lista, list) else []:
        x = x if isinstance(x, dict) else {}
        txid, tipo, data, valor = str(x.get("txid") or ""), str(x.get("tipo") or ""), str(x.get("data") or "")[:10], x.get("valor")
        if (not RE_TXID.match(txid) or txid in vistos or tipo not in ("SINAL", "RESERVA") or not RE_ISO.match(data)
                or isinstance(valor, bool) or not isinstance(valor, (int, float)) or valor <= 0):
            continue
        vistos.add(txid)
        out.append({"txid": txid, "tipo": tipo, "data": data, "valor": _r2(valor), "banco": str(x.get("banco") or ""),
                    "agencia": str(x.get("agencia") or ""), "conta": str(x.get("conta") or ""), "nome": str(x.get("nome") or "")})
    return sorted(out, key=lambda p: (p["data"], p["txid"]))


def conta_do_pix(pix: dict, contas: list) -> dict | None:
    """A ÚNICA conta do Mais Controle com a mesma agência e o mesmo número (com ou sem o dígito)."""
    so = lambda v: R.so_digitos(v).lstrip("0")
    ag, ct = so(pix["agencia"]), so(pix["conta"])
    if not ag or len(ct) < 4:
        return None
    achadas = [c for c in contas or [] if c.get("id") and so(c.get("agency")) == ag
               and ct in (so(c.get("account")), so(str(c.get("account") or "") + str(c.get("accountDigit") or "")))]
    return achadas[0] if len(achadas) == 1 else None


def _conta_pelo_nome(pix: dict, contas: list) -> dict | None:
    """Conta sem agência/número preenchidos no Mais Controle: vale a ÚNICA cujo nome tem o número da conta do Pix
    e diz SICOOB (o Pix é sempre Sicoob). O que estiver preenchido não pode contradizer."""
    so = lambda v: R.so_digitos(v).lstrip("0")
    ag, ct = so(pix["agencia"]), so(pix["conta"])
    if len(ct) < 5:
        return None
    achadas = [c for c in contas if c.get("id") and "SICOOB" in str(c.get("name") or "").upper() and ct in _numeros(str(c.get("name")))
               and so(c.get("agency")) in ("", ag) and so(c.get("account")) in ("", ct, ct[:-1])]
    return achadas[0] if len(achadas) == 1 else None


def _palavras(nome) -> list:
    s = unicodedata.normalize("NFD", str(nome or "").upper()).encode("ascii", "ignore").decode()
    return re.findall(r"[A-Z0-9]+", s)


def _conta_pelo_nome_exato(pix: dict, lista: list, detalhe) -> dict | None:
    """Conta do portal SEM número (cópia das contas do Mais Controle, só com nome e agência): vale a ÚNICA conta
    com exatamente o mesmo nome, que diga SICOOB e cuja agência não contradiga (com ou sem o dígito)."""
    so = lambda v: R.so_digitos(v).lstrip("0")
    nome = _palavras(pix.get("nome"))
    if R.so_digitos(pix["conta"]) or "SICOOB" not in nome:
        return None
    iguais = [detalhe(c) for c in lista or [] if c.get("id") and _palavras(c.get("name")) == nome]
    if len(iguais) != 1:
        return None
    ag, c = so(pix["agencia"]), iguais[0]
    da_conta = (so(c.get("agency")), so(str(c.get("agency") or "") + str(c.get("agencyDigit") or "")))
    return c if not ag or not da_conta[0] or ag in da_conta else None


def achar_conta(erp, pix: dict, lista: list, lidas: dict) -> dict | None:
    """A lista do Mais Controle vem sem agência e número: lê o detalhe. Primeiro só das contas com o número no nome
    (rápido); se nenhuma servir, de todas. `lidas` guarda os detalhes já lidos."""
    def detalhe(c):
        if "agency" in c or not c.get("id"):
            return c
        if c["id"] not in lidas:
            lidas[c["id"]] = dict(c, **erp.conta_bancaria(c["id"]))
        return lidas[c["id"]]
    if not R.so_digitos(pix["conta"]):
        return _conta_pelo_nome_exato(pix, lista, detalhe)
    ct = R.so_digitos(pix["conta"]).lstrip("0")
    com_numero = [detalhe(c) for c in lista if len(ct) >= 5 and ct in _numeros(str(c.get("name") or ""))]
    achada = conta_do_pix(pix, com_numero)
    if achada:
        return achada
    todas = [detalhe(c) for c in lista]
    return conta_do_pix(pix, todas) or _conta_pelo_nome(pix, todas)


def _e_pre_reserva(p: dict) -> bool:
    return str(p.get("comment") or "").strip().lower().startswith("pré-reserva")


def planejar(venda: dict, pix: dict, anotado: dict | None, nossos: set) -> dict:
    """{situacao: PENDENTE|JA_BAIXADO|CONFERIR, codigo, parcela}. Puro."""
    def conferir(codigo):
        return {"situacao": "CONFERIR", "codigo": codigo, "parcela": None}
    if anotado:
        if anotado.get("situacao") == "BAIXADO":
            return {"situacao": "JA_BAIXADO", "codigo": "ROBO", "parcela": anotado.get("parcela")}
        return conferir("TENTATIVA_ANTERIOR")
    sinais = sorted((p for p in ((venda.get("tradeReceivable") or {}).get("installments") or [])
                     if tipo_da_parcela(p) == R.TIPO_SINAL and p.get("id")),
                    key=lambda p: (str(p.get("plannedDate") or "")[:10], str(p.get("id"))))
    if not sinais:
        return conferir("SEM_PARCELA_DE_SINAL")
    alheios = []
    for p in sinais:
        rs = recibos(p)
        alheios += [r for r in rs if r["id"] not in nossos]
        if recebido(p) - sum(r["valor"] for r in rs) >= CENTAVO:   # recebido sem recibo que dê para identificar
            return conferir("RECEBIDO_SEM_RECIBO")
    if any(abs(r["valor"] - pix["valor"]) < CENTAVO and r["data"] == pix["data"] for r in alheios):
        return conferir("PARECE_BAIXADO_A_MAO")
    if alheios:
        return conferir("HA_BAIXA_A_MAO")
    pre = [p for p in sinais if _e_pre_reserva(p)]
    resto = [p for p in sinais if not _e_pre_reserva(p)]
    ordem = (pre + resto) if pix["tipo"] == "RESERVA" else resto
    alvo = next((p for p in ordem if falta_receber(p) >= CENTAVO), None)
    if not alvo:
        return conferir("SINAL_JA_QUITADO")
    if pix["valor"] > falta_receber(alvo) + CENTAVO:
        return conferir("VALOR_MAIOR_QUE_A_PARCELA")
    return {"situacao": "PENDENTE", "codigo": "OK", "parcela": str(alvo["id"])}


def processar(page_id: str, lista, notion, erp, livro: Livro, aplicar: bool = False) -> dict:
    res = {"situacao": "OK", "codigo": "OK", "v": VERSAO, "itens": []}
    try:
        props = (notion.pagina(page_id) or {}).get("properties") or {}
        vid = _id_venda(_valor(_por_chave(props), COL_VENDA_ID))
        venda = erp.ler_venda(vid)
        if not venda.get("id"):
            raise Recusa("VENDA_NAO_ENCONTRADA", "o Mais Controle não devolveu a venda")
        contas, detalhes = None, {}
        for pix in ler_pix(lista):
            d = planejar(venda, pix, livro.ler(pix["txid"]), livro.recibos_nossos())
            item = {"txid": pix["txid"], "situacao": d["situacao"], "codigo": d["codigo"]}
            res["itens"].append(item)
            if d["situacao"] != "PENDENTE":
                continue
            if contas is None:
                contas = erp.contas_bancarias()
            conta = achar_conta(erp, pix, contas, detalhes)
            if not conta:
                item.update(situacao="CONFERIR", codigo="CONTA_DO_PIX_NAO_ACHADA")
                continue
            if not aplicar:
                item.update(situacao="PREVIA")
                continue
            # relê na hora de gravar: alguém pode ter baixado à mão desde a leitura
            venda = erp.ler_venda(vid)
            d = planejar(venda, pix, livro.ler(pix["txid"]), livro.recibos_nossos())
            if d["situacao"] != "PENDENTE":
                item.update(situacao=d["situacao"], codigo=d["codigo"])
                continue
            pid = d["parcela"]
            antes = {str(p.get("id")): p for p in venda["tradeReceivable"]["installments"]}[pid]
            if not livro.reservar(pix["txid"], {"situacao": "TENTANDO", "parcela": pid, "venda": vid}):
                item.update(situacao="CONFERIR", codigo="TENTATIVA_ANTERIOR")
                continue
            try:
                erp.receber_parcela(pid, pix["valor"], pix["data"], conta["id"], str(getattr(erp, "user_id", "") or ""))
            except ErpErro:
                item.update(situacao="CONFERIR", codigo="ERP_RECUSOU")
                continue
            venda = erp.ler_venda(vid)
            depois = {str(p.get("id")): p for p in venda["tradeReceivable"]["installments"]}.get(pid) or {}
            novos = [r for r in recibos(depois) if r["id"] not in {x["id"] for x in recibos(antes)}]
            if (len(novos) != 1 or abs(novos[0]["valor"] - pix["valor"]) >= CENTAVO
                    or abs(recebido(depois) - recebido(antes) - pix["valor"]) >= CENTAVO):
                item.update(situacao="CONFERIR", codigo="NAO_CONFIRMOU")
                continue
            livro.gravar(pix["txid"], {"situacao": "BAIXADO", "parcela": pid, "venda": vid, "recibo": novos[0]["id"]})
            item.update(situacao="BAIXADO")
        if any(i["situacao"] == "CONFERIR" for i in res["itens"]):
            res.update(situacao="CONFERIR", codigo="CONFERIR")
        elif not aplicar:
            res.update(situacao="PREVIA", codigo="PREVIA")
    except Recusa as e:
        res.update(situacao="RECUSADO", codigo=e.codigo)
    return res


def main(argv=None) -> int:
    from .notion import Notion
    ap = argparse.ArgumentParser()
    ap.add_argument("--page", required=True)
    ap.add_argument("--pix", required=True, help="JSON da lista de Pix confirmados")
    ap.add_argument("--aplicar", action="store_true")
    a = ap.parse_args(argv)
    try:
        if faltam_segredos(("NOTION_TOKEN",)):
            r = {"situacao": "ERRO", "codigo": "SEM_SEGREDOS"}
        else:
            r = processar(a.page, json.loads(a.pix), Notion(os.environ["NOTION_TOKEN"]), do_ambiente(), Livro(), aplicar=a.aplicar)
    except Exception as e:   # noqa: BLE001 — só o tipo do erro vai ao log
        r = {"situacao": "ERRO", "codigo": type(e).__name__}
    print(json.dumps(r, separators=(",", ":")))
    return 1 if r["situacao"] == "ERRO" else 0


if __name__ == "__main__":
    sys.exit(main())
