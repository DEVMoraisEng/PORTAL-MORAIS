# -*- coding: utf-8 -*-
"""Robô do SERVIDOR do escritório: atende a fila de pedidos do portal e roda os robôs do Mais Controle
pela aba do Chrome do porteiro (MC_VIA=porteiro) — sem login nenhum. Plano de 27/10/2026.

Uso (Agendador de Tarefas do Windows, a cada 1 minuto):
    python servidor\\robo_fila.py                # dá sinal e atende os pedidos pendentes de todas as filas
    python servidor\\robo_fila.py --indices      # índices de reajuste (tarefa das 9h)
    python servidor\\robo_fila.py --verificar    # só confere a configuração e o porteiro; não roda nada
    python servidor\\robo_fila.py --robo contas  # 30/10: robôs que rodavam no GitHub (contas, bases, medicoes, retratos)

Configuração (FORA do repositório, só no servidor): C:\\AUTOMAÇÕES MAIS CONTROLE\\_central\\robos-portal.json
    {"filas": [{"nome": "teste", "db_fila": "<id da base FILA DO ROBÔ>", "notion_token_arquivo": "<arquivo>",
                "pode_gravar": false, "vars": {"DB_VENDAS_COND": "...", "DB_CORRETORES": "...", ...}},
               {"nome": "producao", ..., "pode_gravar": true}]}
Gravar no ERP exige as DUAS chaves, como no GitHub: o pedido pediu "aplicar" E a fila tem "pode_gravar": true
E existe o arquivo _central\\VENDA_APLICAR.txt (só o dono cria). A fila "teste" não grava — a não ser com uma
TERCEIRA chave, separada e só dela: o arquivo _central\\TESTE_PODE_GRAVAR.txt (05/11/2026, para o dono testar o
processo inteiro da casa de rua gravando de verdade no Mais Controle; ele mesmo cria e apaga). Sem ele, nada muda.

Log PÚBLICO de propósito curto: só tipo, 8 letras do id e o código de saída — nunca nome, CPF ou valores."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import pathlib
import re
import subprocess
import sys
import time
import urllib.request
import urllib.error

RAIZ = pathlib.Path(__file__).resolve().parent.parent          # o clone do portal
CENTRAL = pathlib.Path(os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central")
CONFIG = CENTRAL / "robos-portal.json"
TRAVA = CENTRAL / "robos-portal.trava"
TRAVA_INDICES = CENTRAL / "robo-indices.trava"   # 04/11: os índices não esperam a trava da fila
#: 04/11: a VEZ no Mais Controle — um robô de cada vez na aba do porteiro. Às 17:2x os índices, as medições e os
#: anexos entraram juntos no mesmo Chrome: medições com Page.goto estourando, índices "código 1" sem mensagem e o
#: porteiro dando "fora". Quem chega espera a vez (até ESPERA_VEZ_S) em vez de disputar a aba.
TRAVA_MC = CENTRAL / "robo-mc-vez.trava"
ESPERA_VEZ_S = 50 * 60
#: 04/11: quem está rodando agora (rodado pela tarefa OU por um .bat): o Escritório mostra "trabalhando".
RODANDO = CENTRAL / "rodando"
SAUDE = CENTRAL / "robos-portal-saude.json"
APLICAR = CENTRAL / "VENDA_APLICAR.txt"
#: 05/11/2026: chave EXPLÍCITA e separada para a fila "teste" gravar no ERP (o dono cria para o 1º teste ao vivo e
#: apaga depois). Vale junto com "pode_gravar": true da fila e o VENDA_APLICAR.txt — nunca sozinha.
TESTE_PODE_GRAVAR = CENTRAL / "TESTE_PODE_GRAVAR.txt"
#: 05/11/2026: baixas e alteração de sinal/financiamento/FGTS da casa de rua (venda/mc/recebimentos.py). Trava PRÓPRIA:
#: grava só com "pode_gravar_recebimento": true na fila E este arquivo (só o dono cria). Vale também na fila "teste" —
#: o dono pediu o 1º processo inteiro no portal de teste gravando de verdade no Mais Controle.
APLICAR_RECEBIMENTO = CENTRAL / "RECEBIMENTO_APLICAR.txt"
#: RASCUNHO (baixa do Pix pago, venda/mc/pix_baixa.py). Trava PRÓPRIA: grava só com "pode_gravar_pix_baixa": true na fila
#: E este arquivo (só o dono cria). Sem isso é sempre prévia.
APLICAR_PIX_BAIXA = CENTRAL / "PIX_BAIXA_APLICAR.txt"
LOGS = CENTRAL / "logs"
PRAZO_PEGO_S = 15 * 60          # pedido PEGO há mais que isto (robô morreu no meio) volta a ser atendido
PRAZO_ROBO_S = 600              # mesmo teto do GitHub (timeout-minutes: 10)
RE_ID = re.compile(r"^[0-9a-fA-F-]{32,36}$")
_PARC = r"\d{1,7}(?:\.\d{1,2})?@\d{4}-\d{2}-\d{2}"
RE_PARCELAS = re.compile(_PARC + "(?:;" + _PARC + "){0,5}")   # 24/11: até 6 parcelas V@AAAA-MM-DD

COL = {"titulo": "PEDIDO", "tipo": "TIPO", "payload": "PAYLOAD", "situacao": "SITUAÇÃO",
       "pedido_em": "PEDIDO EM", "resultado": "RESULTADO", "concluido_em": "CONCLUÍDO EM"}


def agora_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def log(msg: str, tela: bool = True) -> None:
    """18/11 (tarde): `tela=False` grava só no arquivo. Numa janela do PowerShell com texto selecionado o Windows
    PAUSA quem escreve na tela — o print fica parado para sempre. Quem vai encerrar um processo não pode depender dele."""
    LOGS.mkdir(parents=True, exist_ok=True)
    linha = "%s %s" % (dt.datetime.now().strftime("%H:%M:%S"), msg)
    with open(LOGS / ("robos-portal-%s.log" % dt.date.today().isoformat()), "a", encoding="utf-8") as f:
        f.write(linha + "\n")
    if tela:
        try:
            print(linha)
        except Exception:
            pass


# ---------------------------------------------------------------- Notion
class Notion:
    def __init__(self, token: str):
        self.token = token

    def api(self, metodo: str, caminho: str, corpo=None) -> dict:
        # 13/12: ROBOS_FONTE=banco = a fila lê e marca pelo portal (notion_portal.py); sem a variável, nada muda.
        if os.environ.get("ROBOS_FONTE"):
            if str(RAIZ) not in sys.path:
                sys.path.insert(0, str(RAIZ))
            import notion_portal
            r = notion_portal.atender(metodo, caminho, corpo, origem="robo_fila")
            if r is not None:
                return r
        req = urllib.request.Request("https://api.notion.com/v1" + caminho, method=metodo,
                                     data=json.dumps(corpo).encode() if corpo is not None else None,
                                     headers={"Authorization": "Bearer " + self.token, "Notion-Version": "2022-06-28",
                                              "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode())


def _sem_opcao_segurar(e) -> bool:
    """Resposta 400 do Notion dizendo que a opção "boleto-segurar" não existe na coluna TIPO."""
    try:
        msg = str(json.loads(e.read().decode("utf-8", "replace")).get("message") or "")
    except Exception:
        return False
    return "boleto-segurar" in msg and "not found" in msg


def texto(prop) -> str:
    if not prop:
        return ""
    t = prop.get("type")
    if t in ("title", "rich_text"):
        return "".join(x.get("plain_text", "") for x in prop.get(t) or [])
    if t == "select":
        return (prop.get("select") or {}).get("name", "")
    if t == "date":
        return (prop.get("date") or {}).get("start", "")
    return ""


def rt(s: str) -> dict:
    return {"rich_text": [{"type": "text", "text": {"content": str(s)[:1900]}}]}


# ---------------------------------------------------------------- pedidos
def argumentos(tipo: str, p: dict, pode_gravar: bool) -> tuple[list, dict] | None:
    """Pedido da fila -> (argv do robô, env extra). None = pedido inválido. Mesmas regras do mc-venda.yml."""
    if tipo == "mc-retrato":   # só LÊ o ERP e grava o retrato no Notion: nunca leva --aplicar
        pagina = str(p.get("pageId") or "")
        return (["-m", "venda.mc.retrato", "--page", pagina], {}) if RE_ID.match(pagina) else None
    if tipo == "mc-oc":   # 16/12: Conferência OC × NF — lê a OC pelo número no MC e devolve ao portal (só LÊ o ERP)
        busca, numero = str(p.get("busca") or ""), str(p.get("numero") or "")
        if not re.fullmatch(r"[1-9]\d{0,15}", busca) or not re.fullmatch(r"[1-9]\d{0,11}", numero):
            return None
        return (["robo_mc_oc_buscar.py", "--busca", busca, "--numero", numero], {})
    if tipo == "mc-ao-vivo":   # 26/12: o Tijolinho pergunta os custos de uma obra na hora (só LÊ o ERP)
        busca, obra = str(p.get("busca") or ""), str(p.get("obra") or "")
        if not re.fullmatch(r"[1-9]\d{0,15}", busca) or not re.fullmatch(r"[A-Z0-9][A-Z0-9 ]{1,79}", obra):
            return None
        return (["robo_mc_ao_vivo.py", "--busca", busca, "--obra", obra], {})
    if tipo == "mc-comprovante":   # 26/12: o Tijolinho busca o comprovante de um pagamento (só LÊ o ERP)
        busca, tp, parcelas = str(p.get("busca") or ""), str(p.get("tp") or ""), p.get("parcelas") or []
        uuid = r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}"
        if (not re.fullmatch(r"[1-9]\d{0,15}", busca) or not isinstance(parcelas, list) or len(parcelas) > 6 or not (tp or parcelas)
                or not all(re.fullmatch(uuid, str(x)) for x in parcelas + ([tp] if tp else []))):
            return None
        return (["robo_mc_comprovante.py", "--busca", busca] + (["--tp", tp] if tp else []) +
                (["--parcelas", ",".join(map(str, parcelas))] if parcelas else []) + (["--tudo"] if p.get("tudo") is True else []), {})
    if tipo == "mc-documento":   # 28/12: o Tijolinho e o assistente buscam um documento da obra (só LÊ o ERP)
        busca, obra, quer, ids = str(p.get("busca") or ""), str(p.get("obra") or ""), str(p.get("quer") or ""), p.get("ids") or []
        if (not re.fullmatch(r"[1-9]\d{0,15}", busca) or not re.fullmatch(r"[A-Z0-9][A-Z0-9 ]{1,79}", obra) or not (quer or ids)
                or (quer and not re.fullmatch(r"[A-Z0-9][A-Z0-9 ]{0,59}", quer)) or not isinstance(ids, list) or len(ids) > 3
                or not all(re.fullmatch(r"[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", str(x)) for x in ids)):
            return None
        return (["robo_mc_documento.py", "--busca", busca, "--obra", obra] + (["--quer", quer] if quer else []) +
                (["--ids", ",".join(map(str, ids))] if ids else []), {})
    if tipo == "mc-recebimento":   # 05/11: pode_gravar aqui é a trava PRÓPRIA dos recebimentos (Fila.pode_gravar_recebimento)
        pagina = str(p.get("pageId") or "")
        if not RE_ID.match(pagina):
            return None
        if p.get("ler") is True:   # 23/12: só lê a venda e anota o que já foi recebido (nunca grava no ERP)
            return (["-m", "venda.mc.recebimentos", "--page", pagina, "--ler"], {})
        pediu = p.get("aplicar") is True or str(p.get("aplicar")).lower() == "true"
        return (["-m", "venda.mc.recebimentos", "--page", pagina] +
                ((["--aplicar"] if pode_gravar else ["--bloqueado"]) if pediu else []), {})
    if tipo == "mc-pix-baixa":   # pode_gravar aqui é a trava PRÓPRIA (Fila.pode_gravar_pix_baixa)
        pagina, pix = str(p.get("pageId") or ""), p.get("pix")
        if not RE_ID.match(pagina) or not isinstance(pix, list) or not 1 <= len(pix) <= 6:
            return None
        texto = json.dumps(pix, separators=(",", ":"))
        if len(texto) > 1800:
            return None
        return (["-m", "venda.mc.pix_baixa", "--page", pagina, "--pix", texto] + (["--aplicar"] if pode_gravar else []), {})
    if tipo == "mc-pix-venda":   # cria a venda só com o sinal do Pix; pode_gravar = a mesma trava da venda
        pagina, dados = str(p.get("pageId") or ""), p.get("dados")
        if not RE_ID.match(pagina) or not isinstance(dados, dict):
            return None
        texto = json.dumps(dados, separators=(",", ":"), ensure_ascii=False)
        if len(texto) > 600:
            return None
        return (["-m", "venda.mc.pix_venda", "--page", pagina, "--dados", texto] + (["--aplicar"] if pode_gravar else []), {})
    if tipo not in ("mc-venda", "mc-anexos"):
        return None
    pagina = str(p.get("pageId") or "")
    if not RE_ID.match(pagina):
        return None
    pediu = p.get("aplicar") is True or str(p.get("aplicar")).lower() == "true"
    flag = []
    if pediu:
        flag = ["--aplicar"] if pode_gravar else ["--bloqueado"]
    if tipo == "mc-anexos":   # 03/11: contrato no recebimento e ZIP no Orçamento (venda/mc/anexos.py)
        so = ["--assinados"] if p.get("acao") == "assinados" else []   # 23/12: termo, aditivo e distrato assinados
        return (["-m", "venda.mc.anexos", "--page", pagina] + flag + so, {})
    if str(p.get("acao") or "lancar") == "distrato":
        recebeu, destino = str(p.get("recebeu") or ""), str(p.get("destino") or "")
        valor, data = str(p.get("valor") or ""), str(p.get("data") or "")
        if recebeu not in ("sim", "nao") or destino not in ("", "retido", "devolvido"):
            return None
        if not re.match(r"^[0-9.,]{0,20}$", valor) or not re.match(r"^(\d{4}-\d{2}-\d{2})?$", data):
            return None
        direto = ["--direto"] if (p.get("direto") is True and flag == ["--aplicar"]) else []   # 16/12: na venda, sem prévia
        return (["-m", "venda.mc.distrato", "--page", pagina, "--recebeu", recebeu, "--destino", destino,
                 "--valor", valor, "--data", data] + flag + direto, {})
    if str(p.get("acao") or "lancar") == "sinal":   # 23/11: sinal confirmado no portal -> venda só com o sinal
        return (["-m", "venda.mc.sinal", "--page", pagina] + flag, {})
    if str(p.get("acao") or "lancar") == "comissao":   # 24/11: comissão do corretor (venda/mc/comissao.py)
        parcelas, fav = str(p.get("parcelas") or ""), str(p.get("favorecido") or "")
        if not RE_PARCELAS.fullmatch(parcelas):
            return None
        if fav and not RE_ID.fullmatch(fav):
            return None
        return (["-m", "venda.mc.comissao", "--page", pagina, "--parcelas", parcelas] +
                (["--favorecido", fav] if fav else []) + flag, {})
    if str(p.get("acao") or "lancar") == "reprogramar":   # 22/12: novo fluxo do aditivo assinado (venda/mc/reprogramar.py)
        plano, h, linhas = str(p.get("plano") or ""), str(p.get("h") or ""), p.get("l")
        if not re.fullmatch(r"[0-9a-f]{8}", plano) or not re.fullmatch(r"[0-9a-f]{8}", h):
            return None
        if not isinstance(linhas, list) or not 1 <= len(linhas) <= 12:
            return None
        texto = json.dumps(linhas, separators=(",", ":"))
        if len(texto) > 1500 or not re.fullmatch(r"[\[\],\"a-z0-9.\-]*", texto):
            return None
        corte = str(p.get("c") or "")
        if corte and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", corte):
            return None
        return (["-m", "venda.mc.reprogramar", "--page", pagina, "--plano", plano, "--hash", h, "--linhas", texto]
                + (["--corte", corte] if corte else []) + flag, {})
    if str(p.get("acao") or "lancar") != "lancar":
        return None
    if p.get("anexar") is True and flag == ["--aplicar"]:
        flag = ["--aplicar", "--anexar"]
    return (["-m", "venda.mc.lancar", "--page", pagina] + flag, {})


def marcar_erro_argv(argv: list) -> list | None:
    """O 'Avisar no Notion que falhou' do workflow: anota ERRO na página da venda."""
    # o retrato não tem --marcar-erro; o anexos (03/11) já escreve o motivo nas linhas dele, sem apagar o resto
    if len(argv) >= 4 and argv[2] == "--page" and argv[1] not in ("venda.mc.retrato", "venda.mc.anexos", "venda.mc.pix_baixa"):
        return argv[:4] + ["--marcar-erro", "o robô do servidor falhou — veja o log do servidor"]
    return None


def apos_gravar(argv: list) -> list | None:
    """31/10: depois de GRAVAR uma venda no ERP pela fila (lançar/distrato com --aplicar), lê o retrato de TODAS as
    vendas, para a aba Financeiro mostrar a unidade nova e as outras ficarem em dia. Prévia, bloqueado e mc-retrato: None."""
    if len(argv) > 1 and argv[1] in ("venda.mc.lancar", "venda.mc.distrato") and "--aplicar" in argv:
        return ["-m", "venda.mc.retrato", "--todas"]
    return None


# ---------------------------------------------------------------- 03/11: "Rodar de novo" do Escritório de Robôs
RE_TAREFA = re.compile(r"^MoraisEng - [0-9A-Za-zÀ-ÿ ()._-]{2,80}$")
SEM_JANELA = getattr(subprocess, "CREATE_NO_WINDOW", 0)


def tarefa_para_rodar(p: dict, nome_fila: str) -> tuple[str | None, str]:
    """Pedido robo-rodar -> (nome da tarefa agendada, "") ou (None, motivo). Só tarefas "MoraisEng - …" que já
    existem; nunca o porteiro (derrubaria a sessão de todo mundo) nem a própria fila; nunca pela fila de teste."""
    nome = str(p.get("tarefa") or "").strip()
    if nome_fila == "teste":
        return None, "a fila de teste não dispara robô"
    if not RE_TAREFA.match(nome):
        return None, "tarefa inválida"
    baixo = nome.lower()
    if "porteiro" in baixo or "(fila)" in baixo:
        return None, "essa tarefa não se roda pelo portal"
    return nome, ""


def rodar_tarefa(nome: str) -> tuple[bool, str]:
    """schtasks /Run: roda a MESMA tarefa agendada (rodar_e_relatar.py, e-mail e escritório inclusos). Se ela já
    está rodando, o Agendador não abre outra (as tarefas são criadas com "não rodar duas ao mesmo tempo")."""
    r = subprocess.run(["schtasks", "/Run", "/TN", nome], capture_output=True, text=True, errors="replace",
                       timeout=60, creationflags=SEM_JANELA)
    msg = " ".join(((r.stdout or "") + " " + (r.stderr or "")).split())[:300]
    return r.returncode == 0, msg


class Fila:
    def __init__(self, cfg: dict):
        self.nome = cfg["nome"]
        self.db = cfg["db_fila"].replace("-", "")
        tok = pathlib.Path(cfg["notion_token_arquivo"]).read_text(encoding="utf-8").strip()
        self.notion = Notion(tok)
        self.token = tok
        self.vars = {k: str(v) for k, v in (cfg.get("vars") or {}).items()}
        self.pode_gravar = (bool(cfg.get("pode_gravar")) and APLICAR.exists()
                            and (self.nome != "teste" or TESTE_PODE_GRAVAR.exists()))
        self.pode_gravar_recebimento = bool(cfg.get("pode_gravar_recebimento")) and APLICAR_RECEBIMENTO.exists()
        self.pode_gravar_pix_baixa = bool(cfg.get("pode_gravar_pix_baixa")) and APLICAR_PIX_BAIXA.exists()

    def pendentes_de_segurar(self) -> list:
        try:
            r = self.notion.api("POST", "/databases/%s/query" % self.db, {
                "filter": {"and": [{"property": COL["tipo"], "select": {"equals": "boleto-segurar"}},
                                   {"property": COL["situacao"], "select": {"equals": "PENDENTE"}}]},
                "sorts": [{"property": COL["pedido_em"], "direction": "ascending"}], "page_size": 50})
        except urllib.error.HTTPError as e:
            # 16/11: o Notion só cria a opção do select no 1º pedido gravado com ela. Sem a opção, a busca volta 400
            # "select option ... not found" — quer dizer que nunca houve Segurar. Os boletos ficaram de 11 a 16/11 sem
            # emitir por causa disso. Qualquer outro erro continua impedindo a emissão.
            if e.code == 400 and _sem_opcao_segurar(e):
                return []
            raise
        return r.get("results") or []

    def sinal(self) -> None:
        r = self.notion.api("POST", "/databases/%s/query" % self.db,
                            {"filter": {"property": COL["tipo"], "select": {"equals": "SINAL"}}, "page_size": 1})
        props = {COL["pedido_em"]: {"date": {"start": agora_iso()}}}
        if r.get("results"):
            self.notion.api("PATCH", "/pages/" + r["results"][0]["id"], {"properties": props})
        else:
            props[COL["titulo"]] = {"title": [{"type": "text", "text": {"content": "SINAL DO SERVIDOR"}}]}
            props[COL["tipo"]] = {"select": {"name": "SINAL"}}
            self.notion.api("POST", "/pages", {"parent": {"database_id": self.db}, "properties": props})

    def pendentes(self) -> list:
        r = self.notion.api("POST", "/databases/%s/query" % self.db, {
            "filter": {"or": [{"property": COL["situacao"], "select": {"equals": "PENDENTE"}},
                              {"property": COL["situacao"], "select": {"equals": "PEGO"}}]},
            "sorts": [{"property": COL["pedido_em"], "direction": "ascending"}], "page_size": 20})
        out = []
        for l in r.get("results") or []:
            pr = l["properties"]
            sit = texto(pr.get(COL["situacao"]))
            if sit == "PEGO":
                pego = texto(pr.get(COL["concluido_em"]))   # PEGO guarda a hora em CONCLUÍDO EM
                try:
                    idade = time.time() - dt.datetime.fromisoformat(pego.replace("Z", "+00:00")).timestamp()
                except ValueError:
                    idade = PRAZO_PEGO_S + 1
                if idade < PRAZO_PEGO_S:
                    continue
            out.append(l)
        return out

    def marcar(self, pid: str, situacao: str, resultado: str = "") -> None:
        props = {COL["situacao"]: {"select": {"name": situacao}}, COL["concluido_em"]: {"date": {"start": agora_iso()}}}
        if resultado:
            props[COL["resultado"]] = rt(resultado)
        self.notion.api("PATCH", "/pages/" + pid, {"properties": props})

    def env(self) -> dict:
        e = dict(os.environ)
        e.update(self.vars)
        e.update({"NOTION_TOKEN": self.token, "MC_VIA": "porteiro", "PYTHONIOENCODING": "utf-8"})
        for n in ("MC_ROBO_EMAIL", "MC_ROBO_SENHA", "MC_ROBO_APARELHO"):   # no servidor nunca há senha
            e.pop(n, None)
        # 13/12: os filhos da fila não herdam a chave da fila (cada robô tem a sua). 16/12: a dos robôs de venda é
        # "venda" no fonte_banco (bases das vendas). Com ela, leem e gravam a venda pelo banco, como as telas: antes, o
        # resultado ia direto ao Notion e a fila banco -> Notion copiava por cima o PROCESSANDO que o portal tinha
        # gravado no banco (prévia da comissão de 16/12 11h07: o robô respondeu em 64 s e a tela ficou em PROCESSANDO).
        aplicar_fonte(e, "venda")
        return e

    def atender(self, linha: dict) -> str:
        pr = linha["properties"]
        tipo = texto(pr.get(COL["tipo"]))
        try:
            payload = json.loads(texto(pr.get(COL["payload"])) or "{}")
        except ValueError:
            payload = {}
        alvo = str(payload.get("pageId") or "")[:8]
        if tipo == "robo-rodar":
            return self.rodar_de_novo(linha, payload)
        if tipo == "boleto-segurar":
            return self.segurar_boleto(linha, payload)
        if tipo == "mc-recebimento":
            trava = self.pode_gravar_recebimento
        elif tipo == "mc-pix-baixa":
            trava = self.pode_gravar_pix_baixa
        else:
            trava = self.pode_gravar
        montado = argumentos(tipo, payload, trava)
        if not montado:
            self.marcar(linha["id"], "ERRO", "pedido inválido (%s)" % tipo)
            log("[%s] %s %s: pedido inválido" % (self.nome, tipo, alvo))
            return "ERRO"
        argv, extra = montado
        self.marcar(linha["id"], "PEGO")
        env = self.env()
        env.update(extra)
        log("[%s] %s %s: começando (%s)" % (self.nome, tipo, alvo, " ".join(a for a in argv if a.startswith("--") and a != "--page")))
        try:
            # 18/11: rodar_com_prazo — o subprocess.run(timeout=) no Windows não soltava quando o node do Playwright do
            # pedido continuava vivo, e a rodada da fila ficava presa (11:37 → 14:07 de 18/11)
            r = rodar_com_prazo([sys.executable] + argv, PRAZO_ROBO_S, cwd=RAIZ, env=env)
            codigo, saida, erros = r.returncode, (r.stdout or "").strip().splitlines(), r.stderr or ""
        except subprocess.TimeoutExpired as te:
            codigo, saida, erros = 124, ['{"situacao": "ERRO", "codigo": "PRAZO_ESGOTADO"}'], te.stderr or ""
        ultima = saida[-1] if saida else ""
        if codigo != 0:
            m = marcar_erro_argv(argv)
            if m:
                try:
                    rodar_com_prazo([sys.executable] + m, 120, cwd=RAIZ, env=env)
                except subprocess.TimeoutExpired:
                    pass
        # 13/12: o resultado vai ao log ANTES de marcar a fila. No caso real do sinal (LT 12), a marcação final foi
        # recusada pelo portal (422) e a última linha do robô — a única prova do que ele fez no MC — se perdeu.
        log("[%s] %s %s: código %s %s" % (self.nome, tipo, alvo, codigo, ultima[:200]))
        if codigo != 0:
            onde = onde_quebrou(erros if isinstance(erros, str) else "")
            if onde:
                log("[%s] %s %s: quebrou em %s" % (self.nome, tipo, alvo, onde))
        try:
            self.marcar(linha["id"], "FEITO" if codigo == 0 else "ERRO", ultima)
        except Exception as e:   # noqa: BLE001 — a linha fica PEGO e volta depois do PRAZO_PEGO_S; o log já tem o resultado
            log("[%s] %s %s: não consegui marcar a fila (%s: %s)" % (self.nome, tipo, alvo, type(e).__name__, str(e)[:160]))
        depois = apos_gravar(argv) if codigo == 0 else None
        if depois:     # best-effort: o pedido já está FEITO e assim fica, aconteça o que acontecer aqui
            try:
                r2 = rodar_com_prazo([sys.executable] + depois, PRAZO_ROBO_S, cwd=RAIZ, env=env)
                saida2 = (r2.stdout or "").strip().splitlines()
                log("[%s] retratos depois de gravar: código %s %s" % (self.nome, r2.returncode, (saida2[-1] if saida2 else "")[:200]))
            except subprocess.TimeoutExpired:
                log("[%s] retratos depois de gravar: prazo esgotado" % self.nome)
            except Exception as e:
                log("[%s] retratos depois de gravar: falhou (%s)" % (self.nome, type(e).__name__))
        return "FEITO" if codigo == 0 else "ERRO"


    def rodar_de_novo(self, linha: dict, payload: dict) -> str:
        """03/11: botão "Rodar de novo" do Escritório de Robôs. Dispara a tarefa e marca FEITO na hora (o resultado
        da rodada vem no e-mail e na própria aba); a próxima publicação do escritório sai logo, com a mesa rodando."""
        nome, motivo = tarefa_para_rodar(payload, self.nome)
        quem = str(payload.get("quem") or "")[:40]
        if not nome:
            self.marcar(linha["id"], "ERRO", motivo)
            log("[%s] robo-rodar: recusado (%s)" % (self.nome, motivo))
            return "ERRO"
        if nome == "MoraisEng - Reorganizar":          # 04/11: o Coordenador da fila (servidor/reorganizar.py)
            return self.reorganizar(linha, quem)
        try:
            ok, msg = rodar_tarefa(nome)
        except Exception as e:
            ok, msg = False, "%s: %s" % (type(e).__name__, str(e)[:200])
        self.marcar(linha["id"], "FEITO" if ok else "ERRO", ("disparada: " if ok else "não disparou: ") + nome + (" — " + msg if not ok else ""))
        log("[%s] robo-rodar %s%s: %s" % (self.nome, nome, (" (pedido de %s)" % quem) if quem else "", "disparada" if ok else "FALHOU " + msg))
        if ok:
            try:
                time.sleep(3)                       # deixa o Agendador marcar "Running" antes de publicar
                sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
                import escritorio_robos
                escritorio_robos.publicar(lambda m: log("[escritorio] " + m))
            except Exception:
                pass
        return "FEITO" if ok else "ERRO"


    def segurar_boleto(self, linha: dict, payload: dict) -> str:
        """09/11: Segurar/Soltar da página Boletos e Financeiro. Só mexe num arquivo do servidor, sem usar o Mais
        Controle: não espera a vez dele, então vale mesmo com a rodada de boletos em andamento."""
        acao, parcela, quem = str(payload.get("acao") or ""), str(payload.get("parcela") or ""), str(payload.get("quem") or "")
        if self.nome == "teste":
            ok, msg = False, "a fila de teste não segura boleto"
        elif not RE_ID.match(parcela):
            ok, msg = False, "parcela inválida"
        else:
            BP = None
            try:
                sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
                import boletos_portal as BP
                ok, msg = _uma_escrita_por_vez(lambda: BP.pedir(acao, parcela, quem))
            except Exception as e:
                ok, msg = False, type(e).__name__
            if BP is not None:
                if not ok:
                    try:
                        BP.registrar_recusa(parcela, msg)
                    except Exception as e:
                        log("[boletos] recusa não gravada (%s)" % type(e).__name__)
                BP.publicar(lambda m: log("[boletos] " + m))   # recusa também publica: a tela precisa avisar
        self.marcar(linha["id"], "FEITO" if ok else "ERRO", msg)
        log("[%s] boleto-segurar %s %s: %s" % (self.nome, acao[:8], parcela[:8], msg))
        return "FEITO" if ok else "ERRO"

    def reorganizar(self, linha: dict, quem: str) -> str:
        try:
            sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
            import escritorio_robos as ER
            import reorganizar as RZ
            plano, motivo = RZ.criar_plano(ER.ler_tarefas(), ER.rodadas(), quem)
        except Exception as e:
            plano, motivo = None, "%s: %s" % (type(e).__name__, str(e)[:200])
        if not plano:
            self.marcar(linha["id"], "ERRO", "reorganizar: " + motivo)
            log("[coordenador] não reorganizei: %s" % motivo)
            return "ERRO"
        ordem = " → ".join(i["chave"] for i in plano["fila"])
        self.marcar(linha["id"], "FEITO", "fila montada: " + ordem)
        log("[coordenador] fila montada%s: %s" % ((" (pedido de %s)" % quem) if quem else "", ordem))
        passo_coordenador()
        return "FEITO"


def passo_coordenador() -> None:
    """04/11: um passo do Coordenador da fila por minuto (um robô de cada vez, ver servidor/reorganizar.py)."""
    try:
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import reorganizar as RZ
        if not RZ.ativo(RZ.ler()):
            return
        import escritorio_robos as ER
        msg = RZ.passo(ER.ler_tarefas(), ER.conferir_porteiro)
        if msg:
            log("[coordenador] " + msg)
            ER.publicar(lambda m: log("[escritorio] " + m))
    except Exception as e:
        log("[coordenador] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))


def carregar() -> list:
    cfg = json.loads(CONFIG.read_text(encoding="utf-8"))
    return [Fila(f) for f in cfg.get("filas") or []]


#: 18/11 (tarde): quem está com a trava da FILA anota aqui o pid e a hora. Uma rodada aberta à mão às 14:01 ficou com
#: a trava até as 17h: as rodadas do Agendador saíam caladas com "outra execução ainda está rodando" e ninguém via.
DONO_TRAVA = CENTRAL / "robos-portal-dono.json"
FOLGA_TRAVA_S = 5 * 60            # além do prazo da rodada (LIMITE_RODADA_S), antes de derrubar quem não saiu
AVISO_TRAVA_S = 10 * 60           # no máximo um aviso (e uma tentativa de encerrar) a cada 10 min


def _anotar_dono() -> None:
    try:
        DONO_TRAVA.write_text(json.dumps({"pid": os.getpid(), "desde": time.time()}), encoding="utf-8")
    except Exception:
        pass


def _trava_presa(agora=time.time, vivo=None, matar=None) -> str | None:
    """A trava da fila está com outro processo. Se ele passou do prazo da rodada (e da folga) e continua vivo, é uma
    rodada que não conseguiu se encerrar: avisa no log e derruba SÓ ele e os filhos dele. Devolve o que fez (ou None)."""
    try:
        d = json.loads(DONO_TRAVA.read_text(encoding="utf-8"))
        pid, desde = int(d["pid"]), float(d["desde"])
    except Exception:
        return None
    try:
        idade = agora() - desde
        if pid == os.getpid() or idade <= LIMITE_RODADA_S + FOLGA_TRAVA_S or not (vivo or _pid_vivo)(pid):
            return None
        if agora() - float(d.get("avisado") or 0) < AVISO_TRAVA_S:
            return None
        d["avisado"] = agora()
        DONO_TRAVA.write_text(json.dumps(d), encoding="utf-8")
        msg = "[fila] FALHOU: a fila está presa há %d min pelo processo %d, que passou do prazo e não saiu — encerrei esse processo" % (
            idade // 60, pid)
        log(msg, tela=False)
        (matar or matar_arvore)(pid)
        return msg
    except Exception:
        return None


def com_trava(funcao, trava=None):
    """Uma execução por vez (o Agendador chama a cada minuto; um lançamento pode durar mais).

    04/11/2026: os índices têm a trava DELES (TRAVA_INDICES). Com a mesma da fila, o "Rodar de novo" e o
    Coordenador (que soltam a tarefa de dentro da rodada da fila, com a trava pega) faziam os índices saírem na
    hora com "outra execução ainda está rodando" — código 0, nenhuma linha no log e o relatório "FALHOU"."""
    trava = trava or TRAVA
    CENTRAL.mkdir(parents=True, exist_ok=True)
    import msvcrt
    f = open(trava, "a+")
    try:
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        print("outra execução ainda está rodando — saindo")
        if trava != TRAVA:
            log("[%s] outra execução ainda está rodando — não abri outra" % pathlib.Path(trava).stem.replace("robo-", ""))
        else:
            _trava_presa()
        return 0
    try:
        if trava == TRAVA:
            _anotar_dono()
        return funcao()
    finally:
        try:
            f.seek(0)
            msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
        finally:
            f.close()


def _travar(f) -> bool:
    """Pega a trava sem esperar (True) ou diz que outro está com ela (False). Windows: msvcrt; resto: fcntl."""
    try:
        import msvcrt
        try:
            msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
            return True
        except OSError:
            return False
    except ImportError:
        import fcntl
        try:
            fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            return False


def _soltar(f) -> None:
    try:
        import msvcrt
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
    except ImportError:
        import fcntl
        fcntl.flock(f.fileno(), fcntl.LOCK_UN)
    except OSError:
        pass


def marcar_rodando(nome: str, fase: str | None) -> None:
    """Escreve (fase) ou apaga (None) o _central/rodando/<nome>.json que o Escritório lê. Nunca derruba o robô."""
    try:
        arq = RODANDO / ("%s.json" % nome)
        if fase is None:
            arq.unlink(missing_ok=True)
            return
        RODANDO.mkdir(parents=True, exist_ok=True)
        antes = {}
        try:
            antes = json.loads(arq.read_text(encoding="utf-8"))
        except Exception:
            pass
        arq.write_text(json.dumps({"robo": nome, "fase": fase, "pid": os.getpid(),
                                   "desde": antes.get("desde") or agora_iso(), "fase_em": agora_iso()}),
                       encoding="utf-8")
    except Exception:
        pass


#: 18/11: o teste --esquema do robô do orçamento (17/11 16:31) ficou preso COM A VEZ até 18/11 10:17 — todos os outros
#: robôs esperaram 50 min e falharam a noite inteira. Quem está com a vez tem prazo: passou, o robô é encerrado (ele e
#: os processos filhos dele: Playwright, Chrome que ele abriu) e a vez fica livre. O Chrome central do porteiro NÃO é
#: filho de robô nenhum — não é tocado.
LIMITE_VEZ_S = int(os.environ.get("ROBO_LIMITE_VEZ_S") or 45 * 60)
#: 18/11: a rodada da fila (sem --robo) também tem prazo — cada pedido tem PRAZO_ROBO_S (10 min); 30 min cobre uns 2 a 3
#: pedidos seguidos. Passou, a rodada é encerrada e a do minuto seguinte começa limpa.
LIMITE_RODADA_S = int(os.environ.get("ROBO_LIMITE_RODADA_S") or 30 * 60)


def _pid_vivo(pid) -> bool:
    """Mesmo teste do escritorio_robos.py (Windows: OpenProcess; nunca os.kill no Windows)."""
    try:
        pid = int(pid)
    except (TypeError, ValueError):
        return False
    if os.name == "nt":
        import ctypes
        k = ctypes.windll.kernel32
        h = k.OpenProcess(0x1000, False, pid)
        if not h:
            return False
        try:
            cod = ctypes.c_ulong()
            return bool(k.GetExitCodeProcess(h, ctypes.byref(cod))) and cod.value == 259
        finally:
            k.CloseHandle(h)
    try:
        os.kill(pid, 0)
        return True
    except OSError:
        return False


def quem_esta_rodando(menos: str = "", vivo=_pid_vivo) -> list:
    """Os robôs com marca em _central/rodando. 18/11: marca de processo que já morreu (ex.: janela fechada à força)
    é apagada aqui — antes o log dizia "usando agora: orcamento" horas depois de o orçamento ter morrido."""
    quem = []
    try:
        for x in RODANDO.glob("*.json"):
            if x.stem == menos:
                continue
            try:
                pid = json.loads(x.read_text(encoding="utf-8")).get("pid")
            except Exception:
                pid = None
            if pid is not None and not vivo(pid):
                try:
                    x.unlink()
                except Exception:
                    pass
                continue
            quem.append(x.stem)
    except Exception:
        pass
    return sorted(quem)


def _encerrar_por_prazo(nome: str, limite_s: float) -> None:
    """Chamado pelo relógio da vez: escreve o motivo, apaga a marca e encerra este processo E os filhos dele."""
    try:
        # 18/11 (tarde): tela=False. Às 14:31 este aviso foi para o log, o print parou na janela do PowerShell (rodada
        # aberta à mão, tela pausada) e o encerramento logo abaixo nunca aconteceu: a fila ficou 3 h presa.
        log("[vez] %s FALHOU: passou de %d min %s — encerrei o robô e os processos dele" % (
            nome, limite_s // 60, "na rodada" if nome == "fila" else "com a vez no Mais Controle (a vez fica livre)"),
            tela=False)
        marcar_rodando(nome, None)
    finally:
        if os.name == "nt":
            try:   # /T = este processo e tudo o que ele abriu (python do robô, node do Playwright, Chrome próprio)
                subprocess.run(["taskkill", "/F", "/T", "/PID", str(os.getpid())], capture_output=True, timeout=60)
            except Exception:
                pass
        os._exit(1)


def na_vez(nome: str, funcao, espera_s: float = ESPERA_VEZ_S, dormir=time.sleep, relogio=time.monotonic,
           limite_s: float | None = None, encerrar=_encerrar_por_prazo) -> int:
    """Roda `funcao` quando for a vez dele no Mais Controle (TRAVA_MC). Espera quem estiver lá; desiste depois de
    `espera_s` com código 1 e uma linha clara no log (o relatório mostra o motivo). 18/11: com a vez, tem até
    `limite_s` (LIMITE_VEZ_S); passou, `encerrar` derruba o robô e os filhos dele (a vez volta a ficar livre)."""
    import threading
    limite = LIMITE_VEZ_S if limite_s is None else limite_s
    CENTRAL.mkdir(parents=True, exist_ok=True)
    f = open(TRAVA_MC, "a+")
    ini, avisou = relogio(), False
    try:
        while not _travar(f):
            if not avisou:
                quem = quem_esta_rodando(nome)
                log("[vez] %s esperando a vez no Mais Controle (usando agora: %s)" % (nome, ", ".join(quem) or "outro robô"))
                marcar_rodando(nome, "esperando a vez")
                avisou = True
            if relogio() - ini > espera_s:
                marcar_rodando(nome, None)
                log("[%s] FALHOU: esperei %d min a vez no Mais Controle e outro robô não terminou" % (nome, espera_s // 60))
                return 1
            dormir(10)
        if avisou:
            log("[vez] %s: chegou a vez (esperou %d min)" % (nome, (relogio() - ini) // 60))
        marcar_rodando(nome, "trabalhando")
        relogio_vez = threading.Timer(limite, encerrar, args=(nome, limite)) if limite and limite > 0 else None
        if relogio_vez:
            relogio_vez.daemon = True
            relogio_vez.start()
        try:
            return funcao()
        finally:
            if relogio_vez:
                relogio_vez.cancel()
            marcar_rodando(nome, None)
            _soltar(f)
    finally:
        f.close()


def _uma_escrita_por_vez(funcao, tentativas: int = 30, dormir=time.sleep):
    """A fila e o robô de boletos atendem Segurar: sem esta trava, um podia apagar a marca que o outro acabou de gravar."""
    CENTRAL.mkdir(parents=True, exist_ok=True)
    f = open(CENTRAL / "boletos-seguradas.trava", "a+")
    try:
        for _ in range(tentativas):
            if _travar(f):
                try:
                    return funcao()
                finally:
                    _soltar(f)
            dormir(1)
        return False, "outro pedido ainda está sendo gravado"
    finally:
        f.close()


def atender_seguradas_pendentes() -> None:
    """09/11: antes da rodada de boletos. A fila pode estar presa num lançamento de venda; um Segurar pedido antes das
    10:00 não pode perder para a emissão por causa disso. Levanta erro se não conseguir ler a fila: quem chama não emite."""
    for fila in carregar():
        if fila.nome == "teste":
            continue
        for linha in fila.pendentes_de_segurar():
            try:
                payload = json.loads(texto(linha["properties"].get(COL["payload"])) or "{}")
            except ValueError:
                payload = {}
            fila.segurar_boleto(linha, payload)


def rodada() -> int:
    saude = {"em": agora_iso(), "filas": {}}
    erro = 0
    for fila in carregar():
        st = {"feitos": 0, "erros": 0}
        try:
            fila.sinal()
            # Segurar primeiro, em ordem estável: não usa o Mais Controle e tem hora para valer
            pedidos = sorted(fila.pendentes(), key=lambda l: texto(l["properties"].get(COL["tipo"])) != "boleto-segurar")
            for linha in pedidos:
                if fila.atender(linha) == "FEITO":
                    st["feitos"] += 1
                else:
                    st["erros"] += 1
        except Exception as e:     # rede, Notion fora: a próxima rodada tenta de novo; a saúde mostra
            st["falha"] = "%s: %s" % (type(e).__name__, str(e)[:200])
            log("[%s] FALHA %s" % (fila.nome, st["falha"]))
            erro = 1
        saude["filas"][fila.nome] = st
    SAUDE.write_text(json.dumps(saude, ensure_ascii=False, indent=1), encoding="utf-8")
    passo_coordenador()
    return erro


def so_pedidos() -> int:
    """16/12: o que a rodada faz com os pedidos, sem o sinal, a saúde e o Coordenador (que são de minuto em minuto).
    Chamada pelo toque do portal (servidor/toque_fila.py), com a mesma trava da fila."""
    erro = 0
    for fila in carregar():
        try:
            pedidos = sorted(fila.pendentes(), key=lambda l: texto(l["properties"].get(COL["tipo"])) != "boleto-segurar")
            for linha in pedidos:
                fila.atender(linha)
        except Exception as e:  # noqa: BLE001 — a passada seguinte tenta de novo
            log("[%s] FALHA no toque %s: %s" % (fila.nome, type(e).__name__, str(e)[:200]))
            erro = 1
    return erro


#: 16/12: a rodada fica escutando o toque do portal até ~52 s depois de começar (o Agendador abre a próxima no minuto
#: seguinte e não abre outra enquanto esta estiver viva). Desligar: _central\SEM_TOQUE.txt.
SEM_TOQUE = CENTRAL / "SEM_TOQUE.txt"
ESCUTA_ATE_S = float(os.environ.get("ROBO_ESCUTA_S") or 52)


def abrir_toque(log_=None):
    """Liga a escuta do canal robo-fila (endereço e chave pública pelo Worker, com o token de serviço da fila).
    None = sem toque (desligado, sem token, Worker antigo): a fila segue de minuto em minuto, como antes."""
    if SEM_TOQUE.exists():
        return None
    try:
        if str(RAIZ) not in sys.path:
            sys.path.insert(0, str(RAIZ))
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import notion_portal
        import toque_fila
        cfg = notion_portal.Portal()._pedir("GET", "aovivo")
        return toque_fila.Toque(cfg["url"], cfg["anon"], cfg.get("canal") or "robo-fila", cfg.get("evento") or "pedido",
                                log=log_ or (lambda m: log(m, tela=False))).iniciar()
    except Exception as e:  # noqa: BLE001
        log("[toque] desligado nesta rodada (%s: %s)" % (type(e).__name__, str(e)[:120]), tela=False)
        return None


def escutar(toque, inicio: float, atender=None, relogio=time.monotonic, ate_s: float | None = None) -> int:
    """Até `inicio + ate_s`: a cada toque, atende os pedidos (com a trava da fila). Devolve quantos toques houve."""
    if toque is None:
        return 0
    atender = atender or (lambda: com_trava(so_pedidos))
    limite = inicio + (ESCUTA_ATE_S if ate_s is None else ate_s)
    n = 0
    try:
        # o que chegou enquanto a rodada fazia o resto (código, Escritório, correções) também vale
        while relogio() < limite:
            if toque.esperar(min(5.0, limite - relogio())):
                n += 1
                log("[toque] pedido novo: atendendo agora", tela=False)
                atender()
    finally:
        toque.parar()
    return n


def indices() -> int:
    """Tarefa das 9h (antes no GitHub): grava só com o arquivo _central\\INDICES_APLICAR.txt."""
    env = dict(os.environ, MC_VIA="porteiro", PYTHONIOENCODING="utf-8")
    for n in ("MC_ROBO_EMAIL", "MC_ROBO_SENHA", "MC_ROBO_APARELHO"):
        env.pop(n, None)
    argv = ["-m", "venda.mc.indices"] + (["--aplicar"] if (CENTRAL / "INDICES_APLICAR.txt").exists() else [])
    try:
        r = rodar_com_prazo([sys.executable] + argv, PRAZO_ROBO_S, cwd=RAIZ, env=env)
    except subprocess.TimeoutExpired:
        log("[indices] código 124 passou de %d min" % (PRAZO_ROBO_S // 60))
        return 124
    fim = ((r.stdout or "").strip().splitlines() or [""])[-1]
    if r.returncode and not fim.strip():     # 04/11: "código 1" sem nada — o motivo estava no stderr
        fim = ((r.stderr or "").strip().splitlines() or ["(sem mensagem)"])[-1]
    log("[indices] código %s %s" % (r.returncode, fim[:200]))
    try:
        (LOGS / "saida-indices.txt").write_text("%s código %s\n%s\n%s" % (
            agora_iso(), r.returncode, (r.stdout or "")[-60000:], (r.stderr or "")[-20000:]), encoding="utf-8")
    except Exception:
        pass
    return r.returncode


# ---------------------------------------------------------------- robôs que rodavam no GitHub (30/10/2026)
# Mesmos scripts e mesma ordem dos workflows; aqui entram pela aba do porteiro (MC_VIA=porteiro, sem login).
# Configuração em robos-portal.json, chave "robos": {"notion_token_arquivo": "...", "vars": {...},
# "github_token_arquivo": "..." (só medições: publica dist/mc_medicoes/contratos.json no repositório)}.
# Gravar (APLICAR=1) exige o arquivo _central\ROBOS_APLICAR.txt — o dono cria.
ROBOS = {
    "contas": ["robo_mc_contas.py", "robo_mc_clientes.py", "robo_mc_obras.py",
               "robo_mc_distratos.py"],   # robos-mc.yml (06:23); 23/11: + distrato de venda manual
    "bases": ["robo_mc_bases.py"],                                                # robos-mc-bases.yml (07:17)
    "medicoes": ["robo_mc_medicoes.py"],                                          # robos-mc-medicoes.yml (2/2 h)
    # 31/10: retrato diário das vendas do condomínio (aba Financeiro + antecipação); só lê o ERP
    "retratos": ["robo_mc_retratos.py"],
    # 03/11: anexos dos pagamentos (boleto/NF/recibo/comprovante) para a Auditoria Financeira; só lê o ERP.
    # Precisa de "vars": {"SUPABASE_URL": ...} e "supabase_key_arquivo" (service key, o dono cola no arquivo).
    "anexos": ["robo_mc_anexos.py"],
    # 04/11: medidores comprados por obra (solicitação atendida / OC) para o alerta da aba Ligações; só lê o ERP.
    # Publica dist/medidores_mc.json no repositório como as medições (github_token_arquivo).
    "medidores": ["robo_mc_medidores.py"],
    # 05/11: documentos do Orçamento (matrícula, certidão mãe, alvará, habite-se) -> dossiê do imóvel das casas de rua
    # com venda. Só lê o ERP; grava no Notion só com ROBOS_APLICAR.txt. Precisa de "vars": {"DB_VENDAS": ...}.
    "documentos": ["robo_mc_documentos.py"],
    # 28/12: a lista dos arquivos de cada obra (só nome, pasta e data; só lê o ERP) e as baixas das planilhas no portal.
    # 29/12: tarefa própria (garantir_tarefa_baixas) — iam junto do "documentos", que nunca foi agendado no servidor.
    "baixas": ["robo_mc_indice_docs.py", "robo_mc_baixas.py"],
    # 06/11: boletos do mês do Reserva dos Ipês pela Cobrança Fácil (venda/mc/boletos.py).
    # Dias úteis 10:00; já emite, mas só com _central\BOLETOS_APLICAR.txt (o dono cria). Sem ele, só a lista.
    "boletos": [["robo_mc_boletos.py", "--emitir"]],
    # 16/11: conferência de compras (OC) do Mapa de Obras — Rocha Mármores / VIDRO ALVES (aprova a OC) e Serralheria do
    # Fabio (2ª parcela para o próximo dia útil) depois do SIM do engenheiro. Tabela oc_conferencia no Supabase
    # (supabase_key_arquivo + vars.SUPABASE_URL). Grava no ERP SÓ com _central\OCS_APLICAR.txt (trava própria, o dono cria).
    "ocs": ["robo_mc_ocs.py"],
    # 25/11: Análise de Marketing — lê a HyperFlow (Oportunidades + conversas novas) e grava a classificação dos leads
    # na aba HYPERFLOW da planilha de marketing pelo Apps Script (chave _chaves\mk-robo.txt). Não mexe no Mais
    # Controle. 07:00 e 13:00. Login da HyperFlow: python servidor\robo_hyperflow.py --login (uma vez, o dono).
    "hyperflow": ["servidor/robo_hyperflow.py"],
    # 03/12: conferência das obras no MC em horário de noite (22:00–06:00), em lotes. Na rodada das 06:23 (contas)
    # o robô de obras só faz o prioritário (criar obras novas e conferir as editadas no Notion). Ver obras_noite().
    "obras": ["robo_mc_obras.py"],
    # 16/12: usuários do MC ligados ao portal — inativa/ativa quem o portal cortou/devolveu e manda o retrato das contas
    # (só e-mail/ativo/admin). Aberto pela rodada da fila quando há pedido ou o retrato está velho (cuidar_usuarios_mc).
    "usuarios": ["robo_mc_usuarios.py"],
}
#: 03/12: horário da noite do robô de obras e o tamanho de cada lote (entre um lote e outro a vez no MC fica livre)
OBRAS_DESDE, OBRAS_ATE = "22:00", "06:00"
OBRAS_LOTE = int(os.environ.get("ROBO_OBRAS_LOTE") or 8)
OBRAS_PAUSA_S = int(os.environ.get("ROBO_OBRAS_PAUSA_S") or 120)
OBRAS_FEITAS = CENTRAL / "obras-noite-feitas.json"
REPO_GH = "DEVMoraisEng/PORTAL-MORAIS"
ARQ_MEDICOES = "dist/mc_medicoes/contratos.json"
ARQ_MEDIDORES = "dist/medidores_mc.json"
PRAZO_ROBO_ANTIGO_S = 40 * 60


#: 13/12/2026: robôs lendo e gravando pelo portal (notion_portal.py), UM POR UM. Na raiz do robos-portal.json:
#:   "fonte_banco": {"fila": ["<id da base>", ...], "<robô de ROBOS>": ["<id da base>", ...]}
#: Quem está na lista (com bases) roda com ROBOS_FONTE=banco e ROBOS_BANCO_BASES = só aquelas bases; quem não está
#: roda como sempre (Notion). Lista vazia = desligado (nunca "todas"). Tirar do arquivo = volta ao Notion na rodada
#: seguinte. Os filhos da fila (robôs de venda) não herdam a chave da fila.
#: 16/12: os robôs de venda (filhos da fila) leem e gravam a venda pelo banco quando a FILA já está no banco, sem
#: esperar alguém mexer no robos-portal.json do servidor. "venda": [] no arquivo desliga (volta ao Notion).
VENDA_PADRAO = ["bfdc5ab532d3833983fc0130cffb8bac", "33cc5ab532d38047ae3aee8b87ac1f4d"]
#: 22/12 (dono: "bora tirar isso do notion"): o distrato que a fila APLICA na linha do arquivo (base DISTRATOS) também
#: vai pelo banco. Entra junto sempre que os robôs de venda já leem a venda da casa de rua pelo banco.
BASE_DISTRATOS = "3f3c5ab532d38100b62fdcfc2e380b3c"
#: 24/12 (PORTAL-API 0321): o cadastro CORRETORES – CONTRATO (chave Pix e CPF/CNPJ do corretor) também, só leitura. A
#: tela "Cadastrar chave Pix" grava no banco e pede a prévia no mesmo clique; a cópia do Notion chegaria depois.
BASE_CORRETORES = "3f3c5ab532d38126836ed8b816ef2c57"
#: 22/12 (Felipe: "somente o Supabase"; "Pode passar"): os robôs que só COPIAM do Mais Controle gravam no banco (PORTAL-API
#: 0264) e a fila do portal copia para o Notion. Vale quando a FILA já está no banco. É por SCRIPT: cada um só enxerga
#: as bases dele. 22/12 (0273): o robô que CRIA obras no MC e o dos distratos de venda manual também leem e gravam no banco.
#: Destroca: "contas": [], "obras": [] ou "bases": [] no fonte_banco do robos-portal.json (volta ao Notion na rodada
#: seguinte). A tarefa da noite do robô de obras chama "obras"; a das 06:23, "contas".
COPIAS_PADRAO = {
    "robo_mc_contas.py": ["3e4c5ab532d380afbd3bf9f7af31d2a7",                        # CONTAS BANCÁRIAS
                          "306c5ab532d3812fa14fe9a281510128"],                       # obras (lista da coluna CONTA)
    "robo_mc_clientes.py": ["3e2c5ab532d38055a241db35f74e7bbc",                      # cadastro de proprietários
                            "306c5ab532d3812fa14fe9a281510128",                      # obras (troca do nome)
                            "32fc5ab532d380a0900dd7f4bfc619bd"],                     # documentos (troca do nome)
    "robo_mc_obras.py": ["306c5ab532d3812fa14fe9a281510128",                         # obras ("Criar", MC ERRO, conferida)
                         "3e4c5ab532d380afbd3bf9f7af31d2a7"],                        # CONTAS BANCÁRIAS (só lê)
    "robo_mc_distratos.py": [BASE_DISTRATOS,                                         # arquivo dos distratos
                             "33cc5ab532d38047ae3aee8b87ac1f4d"],                    # venda (comprador atual, só lê)
    "boletos_portal.py": ["bfdc5ab532d3833983fc0130cffb8bac"],                       # financeiro do condomínio (só lê)
    "robo_mc_documentos.py": ["33cc5ab532d38047ae3aee8b87ac1f4d"],                   # venda (dossiê do imóvel)
    "robo_mc_bases.py": ["3fac5ab532d38135863fdd75137987c8",                         # MC - OBRAS ATIVAS
                         "3fac5ab532d3812abe76f8f788311e5b"],                        # MC - FORNECEDORES
}


def fonte_banco(quem):
    try:
        fb = json.loads(CONFIG.read_text(encoding="utf-8")).get("fonte_banco") or {}
        v = fb.get(quem)
        if quem == "venda" and "venda" not in fb and fb.get("fila"):
            v = VENDA_PADRAO
        if quem == "venda" and v and VENDA_PADRAO[1] in [str(b).replace("-", "").lower() for b in v]:
            v = list(v) + [BASE_DISTRATOS, BASE_CORRETORES]
    except Exception:  # noqa: BLE001
        return []
    return [str(b).replace("-", "").strip().lower() for b in (v or []) if re.match(r"^[0-9a-fA-F-]{32,36}$", str(b).strip())]


def aplicar_fonte(env, quem) -> None:
    env.pop("ROBOS_FONTE", None)
    env.pop("ROBOS_BANCO_BASES", None)
    bases = fonte_banco(quem) if quem else []
    if bases:
        env["ROBOS_FONTE"] = "banco"
        env["ROBOS_BANCO_BASES"] = ",".join(bases)


def aplicar_copia(env, nome, script) -> bool:
    """Liga o banco para um script de COPIAS_PADRAO. O que estiver escrito no fonte_banco para a tarefa manda."""
    bases = COPIAS_PADRAO.get(script)
    if not bases or not fonte_banco("fila"):
        return False
    try:
        if nome in (json.loads(CONFIG.read_text(encoding="utf-8")).get("fonte_banco") or {}):
            return False
    except Exception:  # noqa: BLE001
        return False
    env["ROBOS_FONTE"], env["ROBOS_BANCO_BASES"] = "banco", ",".join(bases)
    return True


def env_robos(cfg: dict) -> dict:
    e = dict(os.environ)
    e.update({k: str(v) for k, v in (cfg.get("vars") or {}).items()})
    tok = pathlib.Path(cfg["notion_token_arquivo"]).read_text(encoding="utf-8").strip()
    chave_sb = cfg.get("supabase_key_arquivo")
    if chave_sb and pathlib.Path(chave_sb).exists():
        e["SUPABASE_SERVICE_KEY"] = pathlib.Path(chave_sb).read_text(encoding="utf-8").strip()
    e.update({"NOTION_TOKEN": tok, "MC_VIA": "porteiro", "PYTHONIOENCODING": "utf-8",
              "APLICAR": "1" if (CENTRAL / "ROBOS_APLICAR.txt").exists() else ""})
    for n in ("MC_USUARIO", "MC_SENHA", "MC_ROBO_USUARIO", "MC_ROBO_SENHA", "MC_ROBO_EMAIL", "MC_ROBO_APARELHO",
              "MC_EMAIL_SENHA_APP"):
        e.pop(n, None)                     # no servidor nunca há senha: quem está logado é o porteiro
    return e


def publicar_medicoes(cfg: dict) -> str:
    """Sobe dist/mc_medicoes/contratos.json pela API do GitHub (o Mapa de Obras lê do site) e devolve o clone limpo."""
    return publicar_arquivo(cfg, ARQ_MEDICOES, "Medições de contratos do MC %s (servidor) [skip ci]" % agora_iso())


def publicar_arquivo(cfg: dict, caminho: str, mensagem: str) -> str:
    """04/11: o mesmo das medições para qualquer arquivo do dist/ (medidores): sobe pela API do GitHub só se mudou
    e devolve o clone limpo (o servidor só faz git pull)."""
    import base64
    arq = RAIZ / caminho
    if not arq.exists():
        return "sem arquivo"
    tok_arq = cfg.get("github_token_arquivo")
    try:
        if not tok_arq:
            return "sem github_token_arquivo na configuração — não publiquei"
        tok = pathlib.Path(tok_arq).read_text(encoding="utf-8").strip()
        novo = arq.read_bytes()
        url = "https://api.github.com/repos/%s/contents/%s" % (REPO_GH, caminho)
        cab = {"Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json", "User-Agent": "robo-servidor"}
        try:
            atual = json.loads(urllib.request.urlopen(urllib.request.Request(url + "?ref=main", headers=cab), timeout=60).read())
        except urllib.error.HTTPError as e:
            if e.code != 404:
                raise
            atual = {}                       # arquivo novo no repositório
        if atual and base64.b64decode(atual.get("content") or "") == novo:
            return "sem mudança"
        corpo = {"message": mensagem, "branch": "main", "content": base64.b64encode(novo).decode()}
        if atual.get("sha"):
            corpo["sha"] = atual["sha"]
        req = urllib.request.Request(url, method="PUT", data=json.dumps(corpo).encode(), headers=cab)
        urllib.request.urlopen(req, timeout=60).read()
        return "publicado"
    finally:
        subprocess.run(["git", "checkout", "--", caminho], cwd=RAIZ, capture_output=True)
        # 04/11: arquivo NOVO no repositório (medidores, problemas da água) não tem o que o checkout devolver — e,
        # largado no clone, faz o próximo git pull parar com "untracked working tree file would be overwritten"
        r = subprocess.run(["git", "ls-files", "--error-unmatch", caminho], cwd=RAIZ, capture_output=True)
        if getattr(r, "returncode", 0) != 0:
            try:
                arq.unlink()
            except OSError:
                pass


def matar_arvore(pid: int) -> None:
    """Encerra o processo e TODOS os filhos dele (no Windows, taskkill /T). Só os descendentes de `pid`: o Chrome
    central do porteiro não é filho de robô e não é tocado."""
    try:
        if os.name == "nt":
            subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True, timeout=60)
        else:
            os.kill(pid, 9)
    except Exception:
        pass


RE_FRAME = re.compile(r'File "([^"]+)", line (\d+), in (\w+)')
RE_EXC = re.compile(r"^([A-Za-z_][\w.]*(?:Error|Exception|Erro|Recusa|Exit)\w*)\b")


def onde_quebrou(stderr: str) -> str:
    """Do traceback do robô, só o lugar e o TIPO do erro (arquivo:linha função · Tipo). A mensagem fica de fora:
    ela pode levar nome, CPF ou valor, e o log não leva dado pessoal."""
    linhas = [l.strip() for l in str(stderr or "").splitlines() if l.strip()]
    frames = [m for m in (RE_FRAME.search(l) for l in linhas) if m]
    tipo = next((m.group(1) for m in (RE_EXC.match(l) for l in reversed(linhas)) if m), "")
    if not frames and not tipo:
        return ""
    def q(m):
        return "%s:%s %s" % (re.split(r"[\\/]+", m.group(1))[-1], m.group(2), m.group(3))
    nossos = [m for m in frames if not re.search(r"site-packages|[\\/]lib[\\/]python|[\\/]Lib[\\/]", m.group(1))]
    lugar = q(nossos[-1]) if nossos else (q(frames[-1]) if frames else "?")
    if frames and nossos and frames[-1] is not nossos[-1]:
        lugar += " → " + q(frames[-1])    # a biblioteca onde estourou (ex.: o Playwright da aba do porteiro)
    extra = ""
    if tipo.endswith("PorteiroErro"):
        # 14/12: a mensagem do PorteiroErro de fetch já sai limpa (método, rota sem query, 1ª linha do erro, números
        # longos mascarados — venda/mc/porteiro.py) e diz QUAL leitura do Mais Controle falhou. Mascara de novo.
        msg = next((l.split(":", 1)[1].strip() for l in reversed(linhas) if RE_EXC.match(l) and ":" in l), "")
        if msg.startswith("fetch "):
            extra = " · " + re.sub(r"\d{5,}", "#", re.sub(r"https?://\S+", "<url>", msg))[:200]
    return lugar + (" · " + tipo if tipo else "") + extra


def rodar_com_prazo(argv: list, prazo_s: float, **kw) -> subprocess.CompletedProcess:
    """subprocess.run com prazo DE VERDADE. 18/11: no Windows o run(timeout=) mata só o python do robô; se o node do
    Playwright (filho dele) continua vivo segurando a saída, a espera pela saída nunca termina — foi o que prendeu a
    vez a noite inteira. Aqui, passou do prazo, cai a árvore toda e a saída que já tinha saído é guardada."""
    pr = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                          encoding="utf-8", errors="replace", **kw)
    try:
        out, err = pr.communicate(timeout=prazo_s)
        return subprocess.CompletedProcess(argv, pr.returncode, out, err)
    except subprocess.TimeoutExpired:
        matar_arvore(pr.pid)
        try:
            out, err = pr.communicate(timeout=30)
        except subprocess.TimeoutExpired:
            out, err = "", ""
        raise subprocess.TimeoutExpired(argv, prazo_s, output=out, stderr=err) from None


def robo_antigo(nome: str) -> int:
    if nome not in ROBOS:
        log("[robo] desconhecido: %s" % nome)
        return 2
    cfg = json.loads(CONFIG.read_text(encoding="utf-8")).get("robos")
    if not cfg:
        log("[%s] sem a chave \"robos\" em %s" % (nome, CONFIG.name))
        return 2
    env, pior = env_robos(cfg), 0
    aplicar_fonte(env, nome)
    if env.get("ROBOS_FONTE"):
        log("[%s] lendo e gravando pelo portal: %d base(s)" % (nome, len(env["ROBOS_BANCO_BASES"].split(","))))
    if nome == "boletos":
        try:
            atender_seguradas_pendentes()
        except Exception as e:             # emitir parcela segurada não tem volta; atrasar um dia tem
            log("[boletos] não emiti: não consegui ler os pedidos de segurar (%s)" % type(e).__name__)
            return 1
    for item in ROBOS[nome]:
        script = item if isinstance(item, str) else item[0]       # 06/11: item = texto ou [script, argumento...]
        argv = [sys.executable] + ([item] if isinstance(item, str) else list(item))
        env_item = dict(env, **env_do_robo_de_obras(nome, script))
        # 22/12: sem linha própria no log (o relatório da rodada contava como falha); vai no fim da linha do resultado
        pelo_banco = " (pelo banco)" if aplicar_copia(env_item, nome, script) else ""
        try:
            r = rodar_com_prazo(argv, PRAZO_ROBO_ANTIGO_S, cwd=RAIZ, env=env_item)
            codigo, fim = r.returncode, ((r.stdout or "").strip().splitlines() or [""])[-1]
            if codigo:
                fim = ((r.stderr or "").strip().splitlines() or [fim])[-1]
        except subprocess.TimeoutExpired as e:
            codigo, fim = 124, "passou de %d min" % (PRAZO_ROBO_ANTIGO_S // 60)
            try:            # 16/11: guarda o que o robô já tinha dito (antes a saída se perdia no prazo esgotado)
                def _txt(b):
                    return b.decode("utf-8", "replace") if isinstance(b, bytes) else (b or "")
                (LOGS / ("saida-%s.txt" % nome)).write_text("%s %s código 124 (passou de %d min)\n%s\n%s" % (
                    agora_iso(), script, PRAZO_ROBO_ANTIGO_S // 60, _txt(e.stdout)[-60000:], _txt(e.stderr)[-20000:]),
                    encoding="utf-8")
            except Exception:
                pass
        log("[%s] %s código %s %s%s" % (nome, script, codigo, str(fim)[:200], pelo_banco))
        try:                    # 04/11: a saída inteira da última rodada de cada robô (o log só guarda a última linha)
            if "r" in locals():
                (LOGS / ("saida-%s.txt" % nome)).write_text(
                    "%s %s código %s\n%s\n%s" % (agora_iso(), script, codigo, (r.stdout or "")[-60000:], (r.stderr or "")[-20000:]),
                    encoding="utf-8")
        except Exception:
            pass
        if env.get("DESCOBRIR") and "r" in locals():          # 03/11: na descoberta, mostra a saída inteira
            print((r.stdout or "") + (r.stderr or ""))
        pior = pior or codigo
    if nome == "medicoes" and not pior:
        try:
            log("[medicoes] site: %s" % publicar_medicoes(cfg))
        except Exception as e:
            log("[medicoes] publicar FALHOU %s: %s" % (type(e).__name__, str(e)[:200]))
            pior = 1
    if nome == "medidores" and not pior and not env.get("DESCOBRIR") and not env.get("SIMULAR"):
        try:
            hora = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
            log("[medidores] site: %s" % publicar_arquivo(cfg, ARQ_MEDIDORES, "Medidores MC %s (servidor) [skip ci]" % hora))
        except Exception as e:
            log("[medidores] publicar FALHOU %s: %s" % (type(e).__name__, str(e)[:200]))
            pior = 1
    if nome in ("boletos", "retratos"):   # 09/11: a página Boletos e Financeiro lê o que estas duas rodadas produzem
        try:
            sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
            import boletos_portal as BP
            BP.publicar(lambda m: log("[boletos] " + m))
        except Exception as e:             # a página atrasada não muda o resultado do robô
            log("[boletos] publicar FALHOU %s" % type(e).__name__)
    saude = json.loads(SAUDE.read_text(encoding="utf-8")) if SAUDE.exists() else {}
    saude.setdefault("robos", {})[nome] = {"em": agora_iso(), "codigo": pior}
    SAUDE.write_text(json.dumps(saude, ensure_ascii=False, indent=1), encoding="utf-8")
    return pior


def env_do_robo_de_obras(nome: str, script: str) -> dict:
    """03/12: variáveis do robo_mc_obras.py conforme quem chama. Na rodada das 06:23 (contas): só o prioritário.
    Na tarefa da noite (obras): tudo, em lotes, até 06:00, cedendo a vez a quem estiver esperando."""
    if script != "robo_mc_obras.py":
        return {}
    if nome == "contas":
        return {"OBRAS_MODO": "dia"}
    if nome == "obras":
        e = {"OBRAS_MODO": "noite", "OBRAS_LOTE": str(OBRAS_LOTE), "OBRAS_FEITAS": str(OBRAS_FEITAS),
             "ROBO_RODANDO_DIR": str(RODANDO), "OBRAS_DESDE": OBRAS_DESDE}
        if dentro_da_noite():
            e["OBRAS_ATE"] = OBRAS_ATE
        return e
    return {}


def dentro_da_noite(agora: dt.datetime | None = None) -> bool:
    a = (agora or dt.datetime.now()).strftime("%H:%M")
    return a >= OBRAS_DESDE or a < OBRAS_ATE


def _saida_obras() -> str:
    try:
        return (LOGS / "saida-obras.txt").read_text(encoding="utf-8")
    except Exception:
        return ""


def obras_noite(agora=dt.datetime.now, dormir=time.sleep, lote=None) -> int:
    """03/12 (PDF CORREÇÕES PORTAL, Obras item 1): das 22:00 às 06:00 o robô de obras confere TODAS as obras do MC,
    em lotes. Cada lote pega a vez no MC (na_vez) e devolve no fim; entre lotes há uma pausa de OBRAS_PAUSA_S para
    a fila e os outros robôs (prioridade) entrarem. Para quando a fila esvazia ou acaba a noite. Fora da noite
    (Rodar de novo no Escritório) roda um lote só."""
    lote = lote or (lambda: na_vez("obras", lambda: robo_antigo("obras")))
    if not dentro_da_noite(agora()):
        return lote()
    try:
        if OBRAS_FEITAS.exists() and (time.time() - OBRAS_FEITAS.stat().st_mtime) > 10 * 3600:
            OBRAS_FEITAS.unlink()          # nova noite: todas as obras voltam a valer
    except Exception:
        pass
    pior, n = 0, 0
    while dentro_da_noite(agora()):
        codigo = lote()
        n += 1
        pior = pior or codigo
        if "FILA VAZIA" in _saida_obras():
            log("[obras] noite: fila vazia depois de %d lote(s)" % n)
            break
        if n >= 200:                       # trava de segurança (8 h / 2 min)
            break
        dormir(OBRAS_PAUSA_S)
    else:
        log("[obras] noite: acabou o horário (%s) depois de %d lote(s)" % (OBRAS_ATE, n))
    return pior


def verificar() -> int:
    ok = True
    print("clone do portal:", RAIZ)
    print("config:", CONFIG, "existe" if CONFIG.exists() else "NÃO EXISTE")
    if CONFIG.exists():
        for fila in carregar():
            print(" fila %-9s base %s… pode gravar: %s" % (fila.nome, fila.db[:8], "SIM" if fila.pode_gravar else "não"))
            if fila.nome == "teste" and fila.pode_gravar:   # 05/11: a 3ª chave está ligada — lembrar de apagar
                print("   ATENÇÃO: a fila de teste GRAVA no Mais Controle (%s existe)" % TESTE_PODE_GRAVAR.name)
    sys.path.insert(0, str(RAIZ))
    from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    try:
        aba = AbaPorteiro.abrir()
        aba.fechar()
        print("porteiro: logado no Mais Controle (aba aberta e fechada)")
    except PorteiroErro as e:
        print("porteiro: PROBLEMA —", e)
        ok = False
    return 0 if ok else 1


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--indices", action="store_true")
    ap.add_argument("--verificar", action="store_true")
    ap.add_argument("--robo", choices=sorted(ROBOS))
    a = ap.parse_args(argv)
    if a.verificar:
        return verificar()
    if a.indices:
        return com_trava(lambda: na_vez("indices", indices), TRAVA_INDICES)
    if a.robo == "obras":               # 03/12: lotes das 22:00 às 06:00 (cada lote pega e solta a vez)
        return obras_noite()
    if a.robo:                          # sem a trava da fila (não usam a fila), mas um de cada vez no MC
        return na_vez(a.robo, lambda: robo_antigo(a.robo))
    # 18/11: a rodada da fila (a cada minuto) ficou parada das 11:37 às 12:57+ — sem pedido atendido, sem git pull e sem
    # Escritório (a tarefa não abre outra enquanto esta não termina). A rodada inteira tem prazo: passou, cai com os filhos.
    import threading
    vigia = threading.Timer(LIMITE_RODADA_S, _encerrar_por_prazo, args=("fila", LIMITE_RODADA_S))
    vigia.daemon = True
    vigia.start()
    inicio = time.monotonic()
    try:
        aplicar_fonte(os.environ, "fila")     # 13/12: a fila lê e marca os pedidos pelo portal (se ligada)
        toque = abrir_toque()                 # 16/12: escuta desde já; o aviso que chegar durante a rodada fica guardado
        codigo = com_trava(rodada)
        if toque is not None:
            toque.esperar(0)                  # o aviso de um pedido que a rodada acabou de atender não vale de novo
        atualizar_codigo()
        publicar_escritorio()
        cuidar_correcoes()
        garantir_tarefa_baixas()
        garantir_tarefa_documentos()
        cuidar_agente()
        cuidar_usuarios_mc()
        escutar(toque, inicio)
        return codigo
    finally:
        vigia.cancel()


def publicar_escritorio() -> None:
    """03/11/2026 — aba ESCRITÓRIO DE ROBÔS do portal: a cada 5 min (04/11: era 15; o dono quer saber logo se o porteiro caiu) (a fila roda de minuto em minuto) sobe o
    retrato das tarefas agendadas, rodadas e saúde da fila (servidor/escritorio_robos.py). Nunca atrapalha a fila."""
    try:
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import escritorio_robos
        if escritorio_robos.publicar_se_passou(5, lambda m: log("[escritorio] " + m)):
            publicar_problemas_agua((escritorio_robos.ULTIMO or {}).get("agua"))
            publicar_contas_agua()
    except Exception as e:
        log("[escritorio] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))


#: 03/12/2026: o robô de CORREÇÕES DE PROJETO (servidor/robo_correcoes.py) ficou sem rodar desde 30/11 — a tarefa das
#: 22h nunca foi criada (era um passo manual do SERVIDOR-CORRECOES.md). Agora a fila garante a tarefa (das 22h às
#: 06h, de 15 em 15 min, para o pedido que chega de noite também ser atendido) e, se o dono criar
#: _central\\CORRECOES_AGORA.txt, solta a tarefa na hora (o robô apaga o arquivo ao começar).
TAREFA_CORRECOES = "MoraisEng - Correcoes de projeto"
CORRECOES_AGORA = CENTRAL / "CORRECOES_AGORA.txt"
MARCA_TAREFA_CORRECOES = CENTRAL / "correcoes-tarefa-ok.txt"
MARCA_TAREFA_CORRECOES_FALHOU = CENTRAL / "correcoes-tarefa-falhou.txt"   # tenta de novo depois de 1 h (sem encher o log)
CONFERIR_TAREFA_H = 6


def _ps_texto(t: str) -> str:
    return "'" + str(t).replace("'", "''") + "'"


def script_tarefa_correcoes(python_exe: str, raiz: pathlib.Path) -> str:
    """PowerShell que registra a tarefa do jeito da pasta (registrar_tarefa.ps1): pythonw com caminho completo, conta
    de quem está logado, "só com o usuário conectado" (o Revit precisa da sessão), não abre duas ao mesmo tempo."""
    pyw = pathlib.Path(python_exe)
    if pyw.name.lower() == "python.exe" and (pyw.parent / "pythonw.exe").exists():
        pyw = pyw.parent / "pythonw.exe"
    robo = raiz / "servidor" / "robo_correcoes.py"
    return "\n".join([
        "$ErrorActionPreference = 'Stop'",
        "$g = New-ScheduledTaskTrigger -Daily -At 22:00",
        "$g.Repetition = (New-ScheduledTaskTrigger -Once -At 22:00 -RepetitionInterval (New-TimeSpan -Minutes 15) "
        "-RepetitionDuration (New-TimeSpan -Hours 8)).Repetition",
        "$a = New-ScheduledTaskAction -Execute %s -Argument %s -WorkingDirectory %s" % (
            _ps_texto(pyw), _ps_texto('"%s"' % robo), _ps_texto(raiz)),
        "$p = New-ScheduledTaskPrincipal -UserId \"$env:USERDOMAIN\\$env:USERNAME\" -LogonType Interactive",
        "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable "
        "-MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 9)",
        "Register-ScheduledTask -TaskName %s -Action $a -Trigger $g -Principal $p -Settings $s -Force | Out-Null"
        % _ps_texto(TAREFA_CORRECOES),
    ])


def garantir_tarefa_correcoes(rodar=subprocess.run, agora=time.time) -> str | None:
    """Cria a tarefa das correções se ela não existe (confere no máximo a cada CONFERIR_TAREFA_H horas)."""
    if os.name != "nt":
        return None
    try:
        if MARCA_TAREFA_CORRECOES.exists() and agora() - MARCA_TAREFA_CORRECOES.stat().st_mtime < CONFERIR_TAREFA_H * 3600:
            return None
        if MARCA_TAREFA_CORRECOES_FALHOU.exists() and agora() - MARCA_TAREFA_CORRECOES_FALHOU.stat().st_mtime < 3600:
            return "falhou"
        q = rodar(["schtasks", "/Query", "/TN", TAREFA_CORRECOES], capture_output=True, text=True, errors="replace",
                  timeout=60, creationflags=SEM_JANELA)
        if q.returncode == 0:
            MARCA_TAREFA_CORRECOES.write_text(dt.datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
            return "existe"
        import base64
        cod = base64.b64encode(script_tarefa_correcoes(sys.executable, RAIZ).encode("utf-16-le")).decode("ascii")
        r = rodar(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", cod], capture_output=True,
                  text=True, errors="replace", timeout=120, creationflags=SEM_JANELA)
        if r.returncode:
            msg = " ".join((r.stderr or r.stdout or "").split())[:300]
            log("[correcoes] FALHOU ao criar a tarefa %s: %s" % (TAREFA_CORRECOES, msg))
            MARCA_TAREFA_CORRECOES_FALHOU.write_text(msg, encoding="utf-8")
            return "falhou"
        MARCA_TAREFA_CORRECOES.write_text(dt.datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
        log("[correcoes] tarefa %s criada (22h às 6h, de 15 em 15 min)" % TAREFA_CORRECOES)
        return "criada"
    except Exception as e:
        log("[correcoes] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))
        return "falhou"


#: 29/12/2026: as BAIXAS AUTOMÁTICAS não rodaram na primeira manhã porque a tarefa era um passo manual que ninguém fez.
#: A fila cria a tarefa (todo dia 05:50) e solta a primeira rodada na hora. Tarefa que existe, mesmo desligada pelo
#: dono, não é mexida.
TAREFA_BAIXAS = "MoraisEng - Baixas automaticas"
MARCA_TAREFA_BAIXAS = CENTRAL / "baixas-tarefa-ok.txt"
MARCA_TAREFA_BAIXAS_FALHOU = CENTRAL / "baixas-tarefa-falhou.txt"
#: 29/12 (Felipe: "faz todas as correções"): o "documentos" (dossiê do imóvel) também nunca foi agendado. 04:30, com o MC
#: livre; a primeira rodada é a do horário, para não segurar a vez dos boletos e das medições durante o dia.
TAREFA_DOCUMENTOS = "MoraisEng - Documentos do Orçamento"
MARCA_TAREFA_DOCUMENTOS = CENTRAL / "documentos-tarefa-ok.txt"
MARCA_TAREFA_DOCUMENTOS_FALHOU = CENTRAL / "documentos-tarefa-falhou.txt"


def script_tarefa_robo(python_exe: str, raiz: pathlib.Path, robo: str, tarefa: str, hora: str) -> str:
    pyw = pathlib.Path(python_exe)
    if pyw.name.lower() == "python.exe" and (pyw.parent / "pythonw.exe").exists():
        pyw = pyw.parent / "pythonw.exe"
    return "\n".join([
        "$ErrorActionPreference = 'Stop'",
        "$g = New-ScheduledTaskTrigger -Daily -At %s" % hora,
        "$a = New-ScheduledTaskAction -Execute %s -Argument %s -WorkingDirectory %s" % (
            _ps_texto(pyw), _ps_texto('"%s" --robo %s' % (raiz / "servidor" / "robo_fila.py", robo)), _ps_texto(raiz)),
        "$p = New-ScheduledTaskPrincipal -UserId \"$env:USERDOMAIN\\$env:USERNAME\" -LogonType Interactive",
        "$s = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable "
        "-MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Hours 2)",
        "Register-ScheduledTask -TaskName %s -Action $a -Trigger $g -Principal $p -Settings $s | Out-Null"
        % _ps_texto(tarefa),
    ])


def garantir_tarefa_robo(robo, tarefa, hora, marca_ok, marca_falhou, na_hora, rodar, soltar, agora) -> str | None:
    """Cria a tarefa do robô se ela não existe (confere no máximo a cada CONFERIR_TAREFA_H horas; falhou, 1 h)."""
    if os.name != "nt":
        return None
    try:
        for marca, prazo in ((marca_ok, CONFERIR_TAREFA_H * 3600), (marca_falhou, 3600)):
            if marca.exists() and agora() - marca.stat().st_mtime < prazo:
                return None
        quando = dt.datetime.now().isoformat(timespec="seconds")
        q = rodar(["schtasks", "/Query", "/TN", tarefa], capture_output=True, text=True, errors="replace",
                  timeout=60, creationflags=SEM_JANELA)
        if q.returncode == 0:
            marca_ok.write_text(quando, encoding="utf-8")
            return "existe"
        import base64
        cod = base64.b64encode(script_tarefa_robo(sys.executable, RAIZ, robo, tarefa, hora).encode("utf-16-le")).decode("ascii")
        r = rodar(["powershell", "-NoProfile", "-NonInteractive", "-EncodedCommand", cod], capture_output=True,
                  text=True, errors="replace", timeout=120, creationflags=SEM_JANELA)
        if r.returncode:
            msg = " ".join((r.stderr or r.stdout or "").split())[:300]
            log("[%s] FALHOU ao criar a tarefa: %s" % (robo, msg), tela=False)
            marca_falhou.write_text(msg, encoding="utf-8")
            return "falhou"
        marca_ok.write_text(quando, encoding="utf-8")
        fim = ""
        if na_hora:
            ok, msg = (soltar or rodar_tarefa)(tarefa)
            fim = "; primeira rodada: %s" % ("solta agora" if ok else "FALHOU " + msg)
        log("[%s] tarefa criada (todo dia %s)%s" % (robo, hora, fim), tela=False)
        return "criada"
    except Exception as e:
        log("[%s] FALHOU %s: %s" % (robo, type(e).__name__, str(e)[:150]), tela=False)
        return "falhou"


def garantir_tarefa_baixas(rodar=subprocess.run, soltar=None, agora=time.time) -> str | None:
    return garantir_tarefa_robo("baixas", TAREFA_BAIXAS, "05:50", MARCA_TAREFA_BAIXAS, MARCA_TAREFA_BAIXAS_FALHOU, True, rodar, soltar, agora)


def garantir_tarefa_documentos(rodar=subprocess.run, soltar=None, agora=time.time) -> str | None:
    return garantir_tarefa_robo("documentos", TAREFA_DOCUMENTOS, "04:30", MARCA_TAREFA_DOCUMENTOS, MARCA_TAREFA_DOCUMENTOS_FALHOU, False, rodar, soltar, agora)


#: 03/12: a memória do Analista de Projetos aprende com cada pedido de correção assim que ele chega
#: (servidor/analista_aprende.py). Confere no máximo a cada ANALISTA_A_CADA_S; um pedido por vez.
MARCA_ANALISTA = CENTRAL / "analista-ultima.txt"
MARCA_ANALISTA_PUBLICADO = CENTRAL / "analista-publicado.txt"
ANALISTA_A_CADA_S = 120


def alimentar_analista(agora=time.time) -> str | None:
    try:
        if MARCA_ANALISTA.exists() and agora() - MARCA_ANALISTA.stat().st_mtime < ANALISTA_A_CADA_S:
            return None
        CENTRAL.mkdir(parents=True, exist_ok=True)
        MARCA_ANALISTA.write_text(dt.datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        import analista_aprende as A
        import robo_correcoes as C
        import correcoes_motor as M
        cfg = C.ler_config()
        r = A.rodada(C.Supa(cfg["_supa_url"], cfg["_supa_key"]), cfg, log=lambda m: log(m, tela=False),
                     chamar_ia=lambda k, corpo: M.chamar_ia(k, corpo, tentativas=2))
        if r["mudou"] or not MARCA_ANALISTA_PUBLICADO.exists():
            A.escrever_dist()
            robos = json.loads(CONFIG.read_text(encoding="utf-8-sig")).get("robos") or {}
            pub = publicar_arquivo(robos, A.ARQ_DIST, "Memória do Analista de Projetos %s (servidor) [skip ci]"
                                   % dt.datetime.now().strftime("%Y-%m-%d %H:%M"))
            if pub in ("publicado", "sem mudança"):
                MARCA_ANALISTA_PUBLICADO.write_text(dt.datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
            log("[analista] memória: %s (%d pedido(s) lido(s), regras novas: %s)" % (pub, r["lidos"], r["novas"] or "-"), tela=False)
            return pub
        return "em dia"
    except Exception as e:
        log("[analista] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]), tela=False)
        return "falhou"


#: 10/12/2026 (fase 3 do Agente de Projetos): a análise do Analista roda no servidor. A página manda o PDF; a tarefa fica
#: em agente_tarefa (modo 'analisar', 'na fila'). A cada minuto, se houver análise esperando e nenhum trabalhador vivo,
#: abre servidor/agente_morais/trabalhador.py em segundo plano (ele atende uma por vez e sai sozinho quando a fila esvazia).
def analises_na_fila() -> int:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    from agente_morais import base as AB
    cfg = AB.ler_config()
    if not cfg.get("ligado", True):
        return 0
    return len(AB.Supa(cfg["_supa_url"], cfg["_supa_key"]).rest(
        "GET", "agente_tarefa?select=id&modo=eq.analisar&situacao=eq.na%20fila") or [])


def cuidar_agente(abrir=subprocess.Popen, vivo=None, na_fila=None) -> str | None:
    try:
        sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
        from agente_morais import trabalhador as T
        if (vivo or T.esta_vivo)():
            return "vivo"
        n = (na_fila or analises_na_fila)()
        if not n:
            return None
        exe = pathlib.Path(sys.executable)
        if exe.name.lower() == "python.exe" and (exe.parent / "pythonw.exe").exists():
            exe = exe.parent / "pythonw.exe"
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        abrir([str(exe), "-m", "agente_morais.trabalhador"], cwd=str(pathlib.Path(__file__).resolve().parent),
              creationflags=flags, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        log("[agente] %d análise(s) na fila: trabalhador aberto" % n, tela=False)
        return "aberto"
    except Exception as e:
        log("[agente] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]), tela=False)
        return "falhou"


#: 16/12: usuários do Mais Controle ligados ao portal. Pedido pendente (o portal cortou ou devolveu um acesso) = abre o
#: robô na hora (ele espera a vez no MC); sem pedido, só renova o retrato das contas a cada USUARIOS_RETRATO_S.
USUARIOS_RETRATO_S = 2 * 60 * 60
USUARIOS_ULTIMA = CENTRAL / "usuarios-mc-ultima.txt"


def cuidar_usuarios_mc(abrir=subprocess.Popen, pendentes=None, rodando=None, agora=time.time) -> str | None:
    try:
        if "usuarios" in (rodando or quem_esta_rodando)():
            return "rodando"
        try:
            ultima = float(USUARIOS_ULTIMA.read_text(encoding="utf-8").strip() or 0)
        except (OSError, ValueError):
            ultima = 0.0
        if pendentes is None:
            sys.path.insert(0, str(RAIZ))
            import robo_mc_usuarios as RU
            if not RU.credencial():
                # 16/12: sem o token de serviço no cofre o robô não fala com o portal; avisa a cada USUARIOS_RETRATO_S
                if agora() - ultima < USUARIOS_RETRATO_S:
                    return None
                USUARIOS_ULTIMA.write_text(str(agora()), encoding="utf-8")
                log("[usuarios] sem o token de serviço do portal (cofre 'portal-acesso'): robô não aberto", tela=False)
                return "sem_token"
            n = int((RU.portal("GET", "?contar=1", timeout=20) or {}).get("pendentes") or 0)
        else:
            n = pendentes()
        if not n and agora() - ultima < USUARIOS_RETRATO_S:
            return None
        USUARIOS_ULTIMA.write_text(str(agora()), encoding="utf-8")
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        abrir([sys.executable, str(pathlib.Path(__file__).resolve()), "--robo", "usuarios"], cwd=str(RAIZ),
              creationflags=flags, close_fds=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        log("[usuarios] %s: robô aberto" % ("%d pedido(s)" % n if n else "retrato das contas"), tela=False)
        return "aberto"
    except (Exception, SystemExit) as e:
        log("[usuarios] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]), tela=False)
        return "falhou"


#: 03/12: "Rodar de novo agora" no portal (o botão que era "Pedir de novo") — pedido NA FILA cujo último passo do
#: histórico é "pediu de novo" há menos de AGORA_PRAZO_MIN roda na hora, de dia também.
AGORA_PRAZO_MIN = 30


def pedido_de_agora(historico: list, agora: dt.datetime | None = None) -> bool:
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import robo_correcoes as C
    return C.pedido_de_agora(historico, agora, AGORA_PRAZO_MIN)


def correcoes_para_agora() -> int:
    """Quantos pedidos NA FILA rodam agora (uma consulta curta ao Supabase). 29/12/26 (c35): com "na_hora" (padrão)
    é todo pedido NA FILA — o robô sai em até 1 min depois do anexo, de dia também; sem ele, só o "Rodar de novo agora"."""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import robo_correcoes as C
    cfg = C.ler_config()
    linhas = C.Supa(cfg["_supa_url"], cfg["_supa_key"]).rest(
        "GET", "correcoes_projeto?select=id,historico&situacao=eq.NA%20FILA") or []
    if C.a_qualquer_hora(cfg):
        return len(linhas)
    return sum(1 for l in linhas if pedido_de_agora(l.get("historico")))


def cuidar_correcoes(rodar=subprocess.run, soltar=None, para_agora=None) -> str | None:
    """Garante a tarefa e atende o "rodar agora" do dono (arquivo) ou do portal ("Rodar de novo agora")."""
    alimentar_analista()
    try:
        if not CORRECOES_AGORA.exists():
            try:
                n = (para_agora or correcoes_para_agora)()
            except Exception as e:
                n = 0
                log("[correcoes] não consegui ver a fila no Supabase: %s" % str(e)[:150], tela=False)
            if n:
                CORRECOES_AGORA.write_text("Rodar de novo agora (portal)", encoding="utf-8")
                log("[correcoes] %d pedido(s) para rodar agora" % n, tela=False)
        estado = garantir_tarefa_correcoes(rodar)
        if CORRECOES_AGORA.exists() and estado != "falhou":
            ok, msg = (soltar or rodar_tarefa)(TAREFA_CORRECOES)
            log("[correcoes] rodar agora (pedido do dono): %s%s" % ("tarefa solta" if ok else "FALHOU", "" if ok else " — " + msg))
            return "solta" if ok else "falhou"
        return estado
    except Exception as e:
        log("[correcoes] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))
        return None


#: 05/11: o servidor só recebia código novo quando alguém clicava num .bat — o PR #103 ficou 13 h sem chegar. Agora a
#: fila (de minuto em minuto) faz o git pull sozinha a cada ATUALIZAR_MIN, só com o clone limpo e nenhum robô do MC
#: rodando (quem já está rodando termina com o código com que começou).
ATUALIZAR_MIN = 15
MARCA_PULL = CENTRAL / "ultimo-git-pull.txt"
URL_REPO = "https://github.com/DEVMoraisEng/PORTAL-MORAIS.git"


def ambiente_git(cfg: dict | None = None) -> dict | None:
    """26/12: o repositório do portal vai ficar privado. O git usa a MESMA chave que já publica as medições
    (github_token_arquivo), passada pelo ambiente: não fica no .git/config, na linha de comando nem no log.
    None = sem chave (baixa como antes, só com o repositório público)."""
    import base64
    try:
        if cfg is None:
            cfg = json.loads(CONFIG.read_text(encoding="utf-8")).get("robos") or {}
        tok = pathlib.Path(cfg["github_token_arquivo"]).read_text(encoding="utf-8").strip()
    except Exception:
        return None
    if not tok:
        return None
    cab = base64.b64encode(("x-access-token:" + tok).encode()).decode()
    return dict(os.environ, GIT_CONFIG_COUNT="1", GIT_CONFIG_KEY_0="http.https://github.com/.extraheader",
                GIT_CONFIG_VALUE_0="AUTHORIZATION: basic " + cab, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="never")


def puxar(rodar):
    """git pull com a chave; se falhar, tenta sem ela (repositório público). Devolve (resultado, "com chave" | "sem chave")."""
    cmd = ["git", "pull", "--ff-only", URL_REPO, "main"]
    amb = ambiente_git()
    if amb:
        r = rodar(cmd, cwd=RAIZ, capture_output=True, text=True, timeout=180, env=amb)
        if not r.returncode:
            # git anterior ao 2.31 ignora a chave do ambiente sem avisar: só diz "com chave" se ele a enxergou
            viu = rodar(["git", "config", "--get", amb["GIT_CONFIG_KEY_0"]], cwd=RAIZ, capture_output=True, text=True, timeout=60, env=amb)
            return r, "com chave" if not viu.returncode else "SEM CHAVE: atualizar o git deste servidor"
        log("[atualizar] git pull com a chave FALHOU (tento sem): %s" % (
            (r.stderr or r.stdout or "").strip().splitlines() or [""])[-1][:200])
    sem = dict(os.environ, GIT_TERMINAL_PROMPT="0", GCM_INTERACTIVE="never")     # privado sem chave: falha, não fica esperando
    return rodar(cmd, cwd=RAIZ, capture_output=True, text=True, timeout=180, env=sem), "sem chave"


def atualizar_codigo(agora=time.time, rodar=subprocess.run) -> str | None:
    try:
        if MARCA_PULL.exists() and agora() - MARCA_PULL.stat().st_mtime < ATUALIZAR_MIN * 60:
            return None
        CENTRAL.mkdir(parents=True, exist_ok=True)
        # 05/11: com os anexos rodando o dia inteiro, "nenhum robô rodando" quase nunca acontecia e o código novo não
        # chegava. Quem já está rodando carregou o código dele; só espera quem COMEÇOU agora (pode estar importando).
        try:
            for x in RODANDO.glob("*.json"):
                if agora() - x.stat().st_mtime < 90:
                    return "robô começando agora — tento no próximo minuto"
        except Exception:
            pass
        MARCA_PULL.write_text(dt.datetime.now().isoformat(timespec="seconds"), encoding="utf-8")
        st = rodar(["git", "status", "--porcelain", "-uno"], cwd=RAIZ, capture_output=True, text=True, timeout=60)
        if (st.stdout or "").strip():
            log("[atualizar] clone com mudança local, não puxei: %s" % (st.stdout or "").strip().replace("\n", " | ")[:200])
            return "clone sujo"
        antes = rodar(["git", "rev-parse", "--short", "HEAD"], cwd=RAIZ, capture_output=True, text=True, timeout=60)
        r, como = puxar(rodar)
        depois = rodar(["git", "rev-parse", "--short", "HEAD"], cwd=RAIZ, capture_output=True, text=True, timeout=60)
        if r.returncode:
            log("[atualizar] git pull FALHOU: %s" % ((r.stderr or r.stdout or "").strip().splitlines() or [""])[-1][:200])
            return "falhou"
        if (antes.stdout or "").strip() != (depois.stdout or "").strip():
            log("[atualizar] código novo: %s → %s (%s)" % (
                (antes.stdout or "").strip(), (depois.stdout or "").strip(), como))
            return "atualizado"
        return "em dia"
    except Exception as e:
        log("[atualizar] FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))
        return "falhou"


ARQ_PROBLEMAS_AGUA = "dist/agua_problemas.json"


def publicar_problemas_agua(sala) -> str | None:
    """04/11: a aba PROBLEMAS COM AS LIGAÇÕES (ligacoes.html) — pendências e repetidas da rodada da água, sem valores
    nem CPF. Sobe pela API do GitHub só quando muda (a rodada é uma vez por dia; o resto das vezes "sem mudança")."""
    try:
        import sala_agua
        doc = sala_agua.problemas_publicos(sala)
        if not doc.get("ok"):
            return None
        comparar = dict(doc, updated_at=None)
        marca = CENTRAL / "agua-problemas-publicado.json"
        try:
            if json.loads(marca.read_text(encoding="utf-8")) == comparar:
                return "sem mudança"
        except Exception:
            pass
        cfg = json.loads(CONFIG.read_text(encoding="utf-8")).get("robos") or {}
        arq = RAIZ / ARQ_PROBLEMAS_AGUA
        arq.parent.mkdir(parents=True, exist_ok=True)
        arq.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        res = publicar_arquivo(cfg, ARQ_PROBLEMAS_AGUA,
                               "Problemas das ligações %s (servidor) [skip ci]" % dt.datetime.now().strftime("%Y-%m-%d %H:%M"))
        if res in ("publicado", "sem mudança"):
            marca.write_text(json.dumps(comparar, ensure_ascii=False), encoding="utf-8")
        log("[escritorio] problemas das ligações: %s (%d pendência(s), %d repetida(s))" % (
            res, len(doc["itens"]), len(doc["duplicadas"])))
        return res
    except Exception as e:
        log("[escritorio] problemas das ligações FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))
        return None


ARQ_CONTAS_AGUA = "dist/agua_contas.json"


def publicar_contas_agua() -> str | None:
    """09/11: a aba CONTROLE DE CONTAS VENCIDAS (ligacoes.html) — STATUS de cada UC e o que o robô de água e energia
    fez nela (lançou, REF e link; ou por que não lançou). Sem CPF, valor ou nome de cliente. Só sobe quando muda."""
    try:
        import sala_agua
        doc = sala_agua.contas_publicas()
        if not doc.get("ok"):
            return None
        comparar = dict(doc, updated_at=None)
        marca = CENTRAL / "agua-contas-publicado.json"
        try:
            if json.loads(marca.read_text(encoding="utf-8")) == comparar:
                return "sem mudança"
        except Exception:
            pass
        cfg = json.loads(CONFIG.read_text(encoding="utf-8")).get("robos") or {}
        arq = RAIZ / ARQ_CONTAS_AGUA
        arq.parent.mkdir(parents=True, exist_ok=True)
        arq.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        res = publicar_arquivo(cfg, ARQ_CONTAS_AGUA,
                               "Contas de água e energia %s (servidor) [skip ci]" % dt.datetime.now().strftime("%Y-%m-%d %H:%M"))
        if res in ("publicado", "sem mudança"):
            marca.write_text(json.dumps(comparar, ensure_ascii=False), encoding="utf-8")
        log("[escritorio] contas de água e energia: %s (%d UC(s))" % (res, len(doc["contas"])))
        return res
    except Exception as e:
        log("[escritorio] contas de água e energia FALHOU %s: %s" % (type(e).__name__, str(e)[:150]))
        return None


if __name__ == "__main__":
    sys.exit(main())
