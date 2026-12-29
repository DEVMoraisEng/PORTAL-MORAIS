#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_mc_documento.py — o Tijolinho e o assistente pedem UM documento de obra (28/12/2026, Felipe: "igual é os
comprovantes, mas também com os documentos de obra").

O portal põe "mc-documento" na FILA ROBÔ (ação tijolinhoComprovante op pedirDoc, PORTAL-API migration 0364) e o robo_fila.py roda:

    python robo_mc_documento.py --busca <id> --obra "RB 24 QD 6 LT 26" --quer "PROJETO ARQUITETONICO" [--ids <uuid,uuid>]

1. acha a obra pelo nome, como o robo_mc_ao_vivo.py: na dúvida devolve a lista, nunca chuta;
2. lista AGORA Orçamento > obra > Arquivos (GET /folder?origin=PLANNING): documento trocado hoje já vem o novo;
3. escolhe pelo nome do arquivo e, sem pista nele, pelo nome da pasta. Até 3 servem: traz. Mais: devolve as opções;
4. põe os arquivos no depósito privado (cópia de 24 h) e avisa o portal, pelo mesmo caminho do robo_mc_comprovante.py.

28/12/2026, Felipe: "tem a aba clientes do mais controle que vai ser útil para pegar os documentos pessoais". Com --obra "CLIENTE <nome>"
o robô procura em Contatos > Clientes e lê os arquivos do cadastro. Tudo que sai dali vai marcado como reservado: na tela aparece,
mas no assistente de fora vira link do portal. Nome em dúvida devolve a lista; dois cadastros iguais com CPF diferente = não escolhe.

SÓ LÊ o Mais Controle (GET). A saída vai para o log público: só código e quantidade, nunca nome de obra ou de arquivo."""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import threading

import robo_mc_ao_vivo as V
import robo_mc_comprovante as C

PRAZO_S = int(os.environ.get("MC_DOCUMENTO_PRAZO_S") or 240)
MAX_JUNTO, MAX_OPCOES, MAX_PAGINAS = 3, 20, 20
ErroLeitura = C.ErroLeitura
RE_OBRA = re.compile(r"[A-Z0-9][A-Z0-9 ]{1,79}")
RE_QUER = re.compile(r"[A-Z0-9][A-Z0-9 ]{0,59}")

# o que a pessoa diz -> como o arquivo costuma se chamar. Texto já sem acento, maiúsculo e só com letras e números.
CONCEITOS = [
    (r"ARQUITET\w*|ARQUITETURA", r"\bARQ(?:UITET\w*|UITETURA)?\b"),
    (r"RT|RRT|ART|TRT", r"\b(?:ART|RRT|RT|TRT)S?\b|\bRESPONSABILIDADE TECNICA\b"),
    (r"CERTIDAO|CERTIDOES", r"\bCERT(?:IDAO|IDOES)?\b|\bCND\b|\bINTEIRO TEOR\b"),
    (r"MATRICULA", r"\bMATRICULAS?\b|\bMAT\b|\bINTEIRO TEOR\b"),
    (r"ESCRITURA", r"\bESCRITURAS?\b"),
    (r"ALVARA", r"\bALVARAS?\b"),
    (r"HABITESE|HABITE", r"\bHABITE ?SE\b|\bHABITE\b|\bCONCLUSAO DE OBRA\b"),
    (r"ESTRUTURAL|ESTRUTURA", r"\bESTRUTURA(?:L|IS)?\b|\bEST\b"),
    (r"ELETRIC\w*", r"\bELETRIC\w*|\bELE\b"),
    (r"HIDRAULIC\w*|HIDROSSANITARI\w*|HIDRO", r"\bHIDR\w*|\bHID\b|\bSANITARIO\b"),
    (r"CNO|CEI", r"\b(?:CNO|CEI)\b"),
    (r"PROJETOS", r"\bPROJ(?:ETOS?)?\b"),
]
SOBRA = {"A", "O", "AS", "OS", "DE", "DA", "DO", "DAS", "DOS", "E", "EM", "UM", "UMA", "PDF", "SE", "DOCUMENTO", "DOCUMENTOS", "ARQUIVO", "ARQUIVOS",
         "OBRA", "CASA", "LOTE", "PROJETO", "COPIA", "NOVO", "NOVA", "ATUAL", "ULTIMO", "ULTIMA", "TODOS", "TODAS"}
# papel do comprador: aparece na tela da pessoa, mas não vai como arquivo para o assistente de fora
RE_CLIENTE = re.compile(r"\bCONTRATOS?\b|\bFINANCIAMENTOS?\b|\bCLIENTES?\b|\bCOMPRADOR\w*|\bRG\b|\bCNH\b|\bCPF\b|\bRENDA\b|\bHOLERITE\w*|"
                        r"\bIMPOSTO DE RENDA\b|\bIRPF\b|\bPROPOSTAS?\b|\bDISTRATOS?\b|\bEXTRATOS?\b|\bCASAMENTO\b|\bNASCIMENTO\b")


# documentos pessoais: só valem na busca por cliente
CLIENTE = "CLIENTE "
CONCEITOS_CLIENTE = [
    (r"RG|IDENTIDADE", r"\bRG\b|\bIDENTIDADE\b|\bCNH\b|\bCIN\b"),
    (r"CNH|HABILITACAO|MOTORISTA", r"\bCNH\b|\bHABILITACAO\b|\bMOTORISTA\b"),
    (r"CPF", r"\bCPF\b|\bRG\b|\bCNH\b|\bCIN\b"),
    (r"COMPROVANTE\w*", r"\bCOMP\w*"),
    (r"RESIDENCIA|ENDERECO", r"\bRESID\w*|\bENDERECO\b|\bEND\b"),
    (r"RENDA|HOLERITE\w*|CONTRACHEQUE\w*", r"\bRENDA\b|\bHOLERITE\w*|\bCONTRA ?CHEQUE\w*|\bIRPF\b"),
    (r"IMPOSTO|IRPF|IR", r"\bIMPOSTO\b|\bIRPF\b|\bIR\b"),
    (r"CERTIDAO|CERTIDOES", r"\bCERT\w*"),
]
SOBRA_CLIENTE = {"PESSOAL", "PESSOAIS", "CLIENTE", "COMPRADOR", "COMPRADORA", "CARTEIRA", "TUDO", "PASTA"}
LIGA = {"DE", "DA", "DO", "DAS", "DOS", "E"}


def limpo(s) -> str:
    return " ".join(re.sub(r"[^A-Z0-9]+", " ", C.sem_acento(s)).split())


def pistas(quer: str, cliente: bool = False) -> list:
    """O pedido vira uma lista de buscas; o nome tem de atender a TODAS. Só "projeto" = qualquer projeto."""
    palavras = limpo(quer).split()
    conceitos = (CONCEITOS_CLIENTE if cliente else []) + CONCEITOS
    uteis = [p for p in palavras if p not in SOBRA and not (cliente and p in SOBRA_CLIENTE)] or (["PROJETOS"] if "PROJETO" in palavras else [])
    out = []
    for p in uteis:
        c = next((alvo for diz, alvo in conceitos if re.fullmatch(diz, p)), None)
        out.append(re.compile(c or (r"\b%s\b" if len(p) <= 3 or p.isdigit() else r"\b%s") % re.escape(p)))
    return out


def data_de(arq: dict) -> str:
    for k in ("createdAt", "creationDate", "createdDate", "uploadDate", "insertDate", "date", "updatedAt"):
        m = re.match(r"\d{4}-\d{2}-\d{2}", str(arq.get(k) or ""))
        if m:
            return m.group(0)
    return ""


def nome_de(arq: dict) -> str:
    n, ext = str(arq.get("name") or "arquivo").strip(), str(arq.get("extension") or "").strip().lstrip(".")
    return n + "." + ext if ext and not n.lower().endswith("." + ext.lower()) else n


def abre_facil(arq: dict) -> bool:
    return not re.search(r"\.(?:dwg|rvt|rfa|dxf|ifc|zip|rar|skp|bak|docx?|xlsx?|msg|eml)$", nome_de(arq), re.I)


def escolher(todos: list, quer: str, cliente: bool = False) -> tuple:
    """todos = [(pasta, arquivo)]. ([os que servem], quantos parecidos ficaram de fora por serem DWG, Revit, Word...)."""
    ps = pistas(quer, cliente)
    if not ps and cliente:                      # "os documentos pessoais do Fulano" = tudo que há no cadastro
        return sorted(todos, key=lambda x: data_de(x[1]), reverse=True), 0
    if not ps:
        return [], 0
    def serve(texto):
        return all(p.search(limpo(texto)) for p in ps)
    achou = [x for x in todos if serve(nome_de(x[1]))] or [x for x in todos if serve(str(x[0]) + " " + nome_de(x[1]))]
    faceis = [x for x in achou if abre_facil(x[1])]
    if faceis and not re.search(r"\b(?:DWG|RVT|REVIT|WORD|EXCEL|ZIP)\b", limpo(quer)):
        fora, achou = len(achou) - len(faceis), faceis
    else:
        fora = 0
    return sorted(achou, key=lambda x: data_de(x[1]), reverse=True), fora


def obras(erp) -> list:
    out = []
    for pagina in range(MAX_PAGINAS):
        corpo = erp.pedir("GET", "/managements", params={"page": pagina, "size": 100, "sort": "name,asc"})
        try:
            itens = V._lista(corpo)
        except V.ErroLeitura as e:
            raise ErroLeitura(e.codigo) from None
        out += [o for o in map(V.obra_do_item, itens) if o]
        total = corpo.get("totalPages") if isinstance(corpo, dict) else None
        if not itens or (pagina + 1 >= total if isinstance(total, int) else len(itens) < 100):
            break
    if not out:
        raise ErroLeitura("MC_SEM_LISTA_DE_OBRAS")
    return out


def clientes(erp) -> list:
    """Todos os clientes do Mais Controle. A busca do site pode não achar nome com acento; por isso compara aqui."""
    out = []
    for pagina in range(MAX_PAGINAS * 2):
        corpo = erp.pedir("GET", "/participants", params={"role": "CUSTOMER", "keyword": "", "page": pagina, "size": 100, "sort": "name"})
        try:
            itens = V._lista(corpo)
        except V.ErroLeitura as e:
            raise ErroLeitura(e.codigo) from None
        out += [{"id": x["id"], "nome": " ".join(str(x["name"]).split()), "doc": re.sub(r"\D", "", str(x.get("cpf") or x.get("cnpj") or ""))}
                for x in itens if x.get("id") and x.get("name")]
        total = corpo.get("totalPages") if isinstance(corpo, dict) else None
        if not itens or (pagina + 1 >= total if isinstance(total, int) else len(itens) < 100):
            break
    else:                                       # não leu até o fim: não pode dizer "só tem um"
        raise ErroLeitura("MC_LISTA_GRANDE")
    if not out:
        raise ErroLeitura("MC_SEM_LISTA_DE_CLIENTES")
    return out


def achar_cliente(todos: list, pedido: str) -> tuple:
    """([cadastros da pessoa], [nomes parecidos]). Todas as palavras ditas têm de estar no nome; o nome completo ganha."""
    def palavras(s):
        return [p for p in limpo(s).split() if p not in LIGA]
    quer = palavras(pedido)
    if not quer:
        return [], []
    iguais = [c for c in todos if palavras(c["nome"]) == quer]
    servem = iguais or [c for c in todos if set(quer) <= set(palavras(c["nome"]))]
    nomes = sorted({limpo(c["nome"]) for c in servem})
    if len(nomes) != 1:
        return [], nomes
    if len(servem) > 1 and (len({c["doc"] for c in servem}) > 1 or not servem[0]["doc"]):
        raise ErroLeitura("CLIENTE_REPETIDO")   # mesmo nome, CPF diferente ou em branco: pode ser outra pessoa
    return servem, []


def listar_cliente(leitor, cadastros: list) -> list:
    """Arquivos do cadastro: pastas da rota antiga e, sem nada nela, a rota nova que a tela de Clientes usa."""
    vistos, out = set(), []

    def junta(pasta, a):
        if a["id"] not in vistos:
            vistos.add(a["id"])
            out.append((pasta, a))
    try:
        for c in cadastros:
            for p in leitor.pastas("CUSTOMER", c["id"]):
                for a in leitor.arquivos_da_pasta(p):
                    junta(str((p or {}).get("name") or ""), a)
    except RuntimeError as e:
        raise ErroLeitura("PORTEIRO_FORA" if "não está logado" in str(e) else "MC_FALHOU") from None
    if out and not leitor.erros_rota:
        return out
    try:
        for c in cadastros:
            for a in V._lista(leitor.erp.pedir_core("GET", "/attachments/v2", params={"entityIds": c["id"], "entityOrigin": "CUSTOMER"})):
                if a.get("id") and a.get("temporary") is not True:
                    junta("", dict(a, name=a.get("name") or a.get("filename") or a.get("fileName")))
    except Exception:       # noqa: BLE001 — lista pela metade não pode virar "não tem"
        raise ErroLeitura("MC_FALHOU") from None
    return out


def total_da_tela(leitor, obra_id: str):
    """Quantos arquivos o Mais Controle diz que a obra tem (o número ao lado da aba Arquivos). None = não deu para saber."""
    try:
        r = leitor._get("/folder/count-files", {"id": obra_id, "origin": "PLANNING"})
    except Exception:       # noqa: BLE001
        return None
    nums = [r] if not isinstance(r, dict) else list(r.values())
    nums = [int(x) for x in nums if not isinstance(x, bool) and re.fullmatch(r"\d{1,6}", str(x))]
    return nums[0] if len(nums) == 1 else None


def listar(leitor, obra_id: str) -> list:
    vistos, out = set(), []
    try:
        for p in leitor.pastas("PLANNING", obra_id):
            for a in leitor.arquivos_da_pasta(p):
                if a["id"] not in vistos:
                    vistos.add(a["id"])
                    out.append((str((p or {}).get("name") or ""), a))
    except RuntimeError as e:
        raise ErroLeitura("PORTEIRO_FORA" if "não está logado" in str(e) else "MC_FALHOU") from None
    # 29/12: 17 obras nunca eram lidas. Abrir uma pasta VAZIA (ex.: MANUAL DE USO) dá erro, e a obra inteira caía. Se só falhou abrir
    # pasta e o total bate com o da tela, a lista está completa.
    if leitor.erros_rota and not (all(r == "/folder/{id}" for r, _ in leitor.erros_rota) and total_da_tela(leitor, obra_id) == len(out)):
        raise ErroLeitura("MC_FALHOU")          # lista pela metade: não pode dizer "não tem"
    return out


def atender(leitor, portal, http, busca: int, obra: str, quer: str, ids: list) -> dict:
    cliente = obra.startswith(CLIENTE)
    if cliente:
        cads, varias = achar_cliente(clientes(leitor.erp), obra[len(CLIENTE):])
        if not cads:
            if not varias:
                raise ErroLeitura("CLIENTE_NAO_ACHADO")
            return {"ok": True, "arquivos": [], "obras": [(CLIENTE + n)[:80] for n in varias[:12]], "total": len(varias)}
        todos = listar_cliente(leitor, cads)
        base = {"ok": True, "obra": (CLIENTE + limpo(cads[0]["nome"]))[:80]}
    else:
        achada, varias = V.achar_obra(obras(leitor.erp), obra)
        if achada is None:
            if not varias:
                raise ErroLeitura("OBRA_NAO_ACHADA")
            return {"ok": True, "arquivos": [], "obras": varias[:12], "total": len(varias)}
        todos = listar(leitor, achada["id"])
        base = {"ok": True, "obra": achada["nome"][:100]}
    if ids:
        servem, fora = [x for x in todos if x[1]["id"] in ids], 0
        if not servem:
            raise ErroLeitura("ARQUIVO_SAIU")
    else:
        servem, fora = escolher(todos, quer, cliente)
    if not servem or len(servem) > MAX_JUNTO:   # nenhum: mostra o que há; muitos: pergunta qual
        lista = servem or sorted(todos, key=lambda x: data_de(x[1]), reverse=True)
        return dict(base, arquivos=[], achou=bool(servem), total=len(lista), opcoes=[
            {"f": a["id"], "nome": nome_de(a)[:120], "pasta": p[:60], "data": data_de(a)} for p, a in lista[:MAX_OPCOES]])
    prontos, grandes = [], 0
    for p, a in servem:
        dados = C.baixar(leitor, a, http)
        if dados is None:
            grandes += 1
        elif dados:
            prontos.append((p, a, dados))
    if not prontos:
        raise ErroLeitura("ARQUIVO_GRANDE_DEMAIS" if grandes else "ARQUIVO_VAZIO")
    arquivos = [{"nome": C.com_extensao(nome_de(a), d), "bytes": len(d), "comprovante": False, "pasta": p[:60], "data": data_de(a),
                 "reservado": cliente or bool(RE_CLIENTE.search(limpo(p + " " + nome_de(a))))} for p, a, d in prontos]
    lugares = portal({"id": busca, "op": "lugares", "arquivos": arquivos}).get("lugares") or []
    if len(lugares) != len(arquivos):
        raise ErroLeitura("PORTAL_SEM_LUGAR")
    for (_, _, dados), lugar in zip(prontos, lugares):
        r = http.put(lugar["url"], data=dados, timeout=90, headers={"content-type": lugar["mime"], "x-upsert": "true"})
        if r.status_code >= 300:
            raise ErroLeitura("DEPOSITO_HTTP_%d" % r.status_code)
    return dict(base, arquivos=arquivos, outros=fora + grandes)


def buscar(portal, busca: int, obra: str, quer: str, ids: list) -> dict:
    erp = None
    try:
        import requests
        import robo_mc_anexos
        from venda.mc.erp import do_ambiente, pelo_porteiro
        if not pelo_porteiro():
            raise ErroLeitura("SO_NO_SERVIDOR")
        erp = do_ambiente()
        return atender(robo_mc_anexos.LeitorMC(erp), portal, requests, busca, obra, quer, ids)
    except ErroLeitura as e:
        return {"ok": False, "erro": e.codigo}
    except Exception as e:      # noqa: BLE001 — a mensagem pode ter link ou nome: só o tipo do erro sai daqui
        nome = type(e).__name__
        C.log("falhou: %s" % nome)
        return {"ok": False, "erro": "PORTEIRO_FORA" if nome == "PorteiroErro" else "FALHOU_" + nome.upper()[:30]}
    finally:
        try:
            if erp is not None:
                erp.fechar()
        except Exception:       # noqa: BLE001
            pass


def main(argv=None, portal=C.pedir_portal) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--busca", type=int, required=True)
    ap.add_argument("--obra", required=True)
    ap.add_argument("--quer", default="")
    ap.add_argument("--ids", default="")
    a = ap.parse_args(argv)
    ids = [x for x in a.ids.split(",") if x]
    if (a.busca <= 0 or not RE_OBRA.fullmatch(a.obra) or not (a.quer or ids) or (a.quer and not RE_QUER.fullmatch(a.quer))
            or len(ids) > MAX_JUNTO or not all(C.RE_UUID.fullmatch(x) for x in ids)):
        print(json.dumps({"situacao": "ERRO", "codigo": "PEDIDO_INVALIDO"}))
        return 1

    def estourou():
        r = {"ok": False, "erro": "DEMOROU"}
        print(C.resumo(r, C.devolver(portal, a.busca, r)), flush=True)
        os._exit(0)
    vigia = threading.Timer(PRAZO_S, estourou)
    vigia.daemon = True
    vigia.start()
    r = buscar(portal, a.busca, a.obra, a.quer, ids)
    vigia.cancel()
    entregue = C.devolver(portal, a.busca, r)
    print(C.resumo(r, entregue))
    return 0 if entregue else 1


if __name__ == "__main__":
    sys.exit(main())
