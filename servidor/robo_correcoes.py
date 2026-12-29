# -*- coding: utf-8 -*-
"""Robô do SERVIDOR: CORREÇÕES DE PROJETO (30/11/2026, pedido do Morais).

A equipe pede no portal (correcoes-projeto.html) a correção que a prefeitura devolveu: obra, prefeitura e o
despacho anexado. O pedido fica na tabela correcoes_projeto do Supabase (situação NA FILA). Depois das 22h este
robô pega a fila, um pedido por vez:

  1. baixa os anexos (despacho, escritura) para _central\\correcoes\\<id>\\entrada;
  2. acha a pasta do projeto na pasta PROJETO do OneDrive (pelo título da obra) e o .rvt da arquitetura;
  3. copia o .rvt para <pasta>\\ARQ\\_backup\\AAAA-MM-DD_HHMM\\ antes de qualquer mudança;
  4. roda o MOTOR (servidor/correcoes_motor.py: IA lê o despacho, Revit corrige e confere cada item, exporta o
     PDF de aprovação). FASE 1: o motor ainda não existe — o pedido termina como CONFERIDO, com o relatório do
     que foi achado (pasta, .rvt, PDF atual), para provar o caminho portal → servidor → e-mail;
  5. sobe o PDF e o relatório para o bucket correcoes-projeto (<id>/saida/...), grava o resultado na tabela e
     manda o e-mail com os arquivos para os endereços da configuração.

Uso (Agendador de Tarefas, todo dia às 22:00):
    python servidor\\robo_correcoes.py              # atende a fila (só entre 22h e 6h)
    python servidor\\robo_correcoes.py --agora      # atende agora, fora do horário (teste)
    python servidor\\robo_correcoes.py --id <uuid>  # um pedido só (com --agora fora do horário)
    python servidor\\robo_correcoes.py --verificar  # confere configuração, Supabase, pastas e e-mail; não roda nada

03/12/2026 (c11): quem chama este robô é a FILA do servidor (servidor/robo_fila.py, de minuto em minuto): dentro da
janela da noite, com pedido NA FILA, ela abre este robô em segundo plano — não depende de tarefa agendada própria.
O arquivo _central\\CORRECOES_AGORA.txt (o dono cria) faz a fila abrir o robô na hora, fora da janela (teste).
A trava é do Windows (msvcrt.locking): processo morto solta a trava sozinho, e todo pedido RODANDO que sobrar
quando o robô consegue a trava é de uma rodada que morreu — volta para a fila na hora (antes ficava 4 h preso).

Configuração (FORA do repositório): C:\\AUTOMAÇÕES MAIS CONTROLE\\_central\\robos-portal.json
    "robos": {... "vars": {"SUPABASE_URL": "..."}, "supabase_key_arquivo": "..."}     (já existe: o do escritório)
    "correcoes": {
        "projetos_raiz": ["C:\\\\Users\\\\<usuario>\\\\OneDrive\\\\MORAIS ENGENHARIA\\\\PROJETO"],
        "email_usuario": "moraisengdev@gmail.com",
        "email_senha_arquivo": "C:\\\\AUTOMAÇÕES MAIS CONTROLE\\\\_chaves\\\\gmail-robo.txt",
        "email_para": ["felipebercan@gmail.com", "jcmorais.eng@gmail.com"],
        "inicio": "22:00", "fim": "06:00",
        "motor_ligado": false
    }
A senha de app do Gmail e as chaves o dono cola nos arquivos; o robô só lê.
Log curto em _central\\logs\\correcoes-AAAA-MM-DD.log (sem nome de cliente nem CPF)."""
from __future__ import annotations

import argparse
import datetime as dt
import html
import json
import mimetypes
import os
import pathlib
import re
import shutil
import smtplib
import subprocess
import sys
import time
import traceback
import unicodedata
import urllib.parse
import urllib.request
from email.message import EmailMessage

VERSAO = "c35"   # c35 (29/12/26): pedido novo roda NA HORA, a qualquer hora (a fila solta o robô em até 1 min depois do anexo); a janela das 22h às 6h só vale com "na_hora": false. c34 (29/12/26): volume da fachada frontal já oculto numa rodada anterior sai "já estava oculto" (FEITO), sem pedir conferência. c33 (29/12/26): numeração da prancha — projeto de uma folha só vira FOLHA ÚNICA (regra do Morais); várias folhas, NN/TT. c32 (29/12/26): planejador compara pelo sentido (na dúvida, rotina); rotinas novas indicar_fachadas_cortes, largura_calcada_situacao, numero_prancha; volume_fachada_frontal pega "fachada incompatível com a planta"; recuo pedido na fachada vai na planta e sai CONFERIR. c31 (21/12/26): rodar de novo não estraga o que já foi feito — o texto da telha com a inclinação fica, e a cota do recuo posta por fora do muro é reconhecida (não duplica). c30 (21/12/26): rotina volume_fachada_frontal (oculta na fachada frontal o volume por cima da garagem, ao lado do volume alto, e fecha o canto com linha de detalhe). c29 (20/12/26): rotina medidas_terreno_certidao (área e cotas do lote na situação pela certidão anexada; sem certidão, pede); cota do recuo sem o texto RECUO e sem tapar texto. c28 (20/12/26): CALHA e RUFO nos cortes só onde o corte pega a peça do modelo, com seta; resumo/e-mail contam o item que mexeu no modelo e saiu CONFERIR. c27 (20/12/26): rotinas novas — elementos de cobertura nos cortes (telha + inclinação, calha, rufo, laje), cota da altura total nos cortes, cota do recuo frontal na planta; LAJE só na laje cortada (não na da casa vista ao fundo). c26 (15/12/26): IA limitada ao Opus (claude-opus-5-5, esforço high); o Fable saiu do padrão e qualquer outro modelo na config é trocado. c25 (15/12/26): carimbo edita a linha do sócio errado (não escreve por cima); cortes trocam também o MATERIAL da anotação CALHAS; duas pastas com o nome da obra (PROJETO em dois lugares do OneDrive) → usa a única que tem o .rvt. c24 (15/12/26): conferência de sobreposição antes/depois de cada rotina (vista, texto, cota; a vista mexida vai para lugar livre), rotina nova da projeção da vaga, cortes com o tipo de telha no telhado e LAJE na laje (nunca "TELHA + LAJE"), representante pelo nome do proprietário quando a obra não está ligada ao cadastro. c23 (11/12/26): c23 (11/12/26): rotinas novas — representante no carimbo, piso tátil, fachada lateral, texto dos cortes. c22 (11/12/26): OneDrive parado na leitura (OSError 22) também reinicia. c21: baixa da nuvem só o que vai editar.
# c20 (10/12/26): fase 4 do Agente de Projetos — regras aprovadas no plano e registro em agente_tarefa
AQUI = pathlib.Path(__file__).resolve().parent
CENTRAL = pathlib.Path(os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central")
CONFIG = CENTRAL / "robos-portal.json"
TRAVA = CENTRAL / "correcoes.trava"
AGORA = CENTRAL / "CORRECOES_AGORA.txt"      # 03/12: o dono cria para rodar já (fora da janela); o robô apaga
RODANDO = CENTRAL / "rodando"                # a marca que o Escritório de Robôs lê (mesma do robo_fila)
TRABALHO = CENTRAL / "correcoes"
SAUDE = CENTRAL / "correcoes-saude.json"
LOGS = CENTRAL / "logs"
BUCKET = "correcoes-projeto"
TABELA = "correcoes_projeto"
MAX_TENTATIVAS = 2            # depois disso vira ERRO (não fica rodando toda noite o mesmo pedido quebrado)
MAX_ANEXO_EMAIL = 20 * 1024 * 1024
RE_ID = re.compile(r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")
RE_BACKUP_RVT = re.compile(r"\.\d{4}\.rvt$", re.I)     # cópias automáticas do Revit (ARQ - X.0001.rvt)


# ------------------------------------------------------------------ apoio
def agora_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def limpo(t) -> str:
    """Texto que sempre pode ser gravado em UTF-8 (o erro que vem do Revit/IronPython às vezes traz caractere quebrado)."""
    return str(t).encode("utf-8", "replace").decode("utf-8")


def log(msg: str) -> None:
    LOGS.mkdir(parents=True, exist_ok=True)
    linha = "%s %s" % (dt.datetime.now().strftime("%H:%M:%S"), msg)
    with open(LOGS / ("correcoes-%s.log" % dt.date.today().isoformat()), "a", encoding="utf-8", errors="replace") as f:
        f.write(limpo(linha) + "\n")
    try:
        print(linha, flush=True)
    except Exception:
        pass


def nz(s: str) -> str:
    """Maiúsculo, sem acento, número sem zero à esquerda, separadores viram espaço: "TB 19 QD 50 LT 09 (DIREITA)"
    e "tb 19 - qd 50 - lt 9" ficam iguais no começo."""
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s)
    s = re.sub(r"\b0+(\d)", r"\1", s)
    return " ".join(s.split())


def dentro_da_janela(agora: dt.datetime, inicio: str = "22:00", fim: str = "06:00") -> bool:
    """Horário em que o servidor está livre. Janela que vira a noite (22:00 → 06:00) vale dos dois lados."""
    hi, mi = (int(x) for x in inicio.split(":"))
    hf, mf = (int(x) for x in fim.split(":"))
    t, a, b = agora.hour * 60 + agora.minute, hi * 60 + mi, hf * 60 + mf
    return (a <= t < b) if a < b else (t >= a or t < b)


PADRAO = {   # 30/11: o robô se configura sozinho; o bloco "correcoes" do robos-portal.json só precisa existir para mudar algo
    "email_usuario": "moraisengdev@gmail.com",
    "email_senha_arquivo": r"C:\AUTOMAÇÕES MAIS CONTROLE\_chaves\gmail-robo.txt",
    "email_para": ["felipebercan@gmail.com", "jcmorais.eng@gmail.com"],
    "ia_chave_arquivo": r"C:\AUTOMAÇÕES MAIS CONTROLE\_chaves\anthropic-correcoes.txt",
    # 03/12 (c11): motor LIGADO por padrão. No modo "rotinas" quem mexe no modelo são as rotinas prontas e testadas;
    # item sem rotina não é tocado (vira CONFERIR). Para desligar: "motor_ligado": false no bloco "correcoes".
    "inicio": "22:00", "fim": "06:00", "motor_ligado": True,
    # 29/12/26 (c35, pedido do Morais): o servidor aguenta — pedido novo roda NA HORA, de dia também (a fila solta o
    # robô em até 1 min). A janela inicio/fim só volta a valer com "na_hora": false no bloco "correcoes".
    "na_hora": True,
}


def a_qualquer_hora(cfg: dict) -> bool:
    """c35: True = atende pedido novo na hora, sem esperar a janela da noite."""
    return bool((cfg or {}).get("na_hora", True))


def achar_raiz_projeto(env=None, casa=None) -> list[str]:
    r"""Pasta PROJETO do OneDrive desta máquina. Procura em %OneDrive% (e variantes) e em toda pasta "OneDrive*" da
    pasta do usuário (ex.: "OneDrive - Morais Engenharia"): ...\MORAIS ENGENHARIA\PROJETO, ...\PROJETO, ou
    ...\<qualquer pasta com MORAIS no nome>\PROJETO."""
    env = os.environ if env is None else env
    casa = pathlib.Path.home() if casa is None else pathlib.Path(casa)
    bases: list[pathlib.Path] = [pathlib.Path(b) for b in (env.get("OneDrive"), env.get("OneDriveCommercial"),
                                                            env.get("OneDriveConsumer")) if b]
    try:
        bases += [d for d in sorted(casa.iterdir()) if d.is_dir() and d.name.upper().startswith("ONEDRIVE")]
    except OSError:
        pass
    achou: list[str] = []
    for base in bases:
        cands = [base / "MORAIS ENGENHARIA" / "PROJETO", base / "PROJETO"]
        try:
            cands += [d / "PROJETO" for d in sorted(base.iterdir()) if d.is_dir() and "MORAIS" in nz(d.name)]
        except OSError:
            pass
        for p in cands:
            if p.is_dir() and str(p) not in achou:
                achou.append(str(p))
                break
    return achou


def ler_config() -> dict:
    cfg = json.loads(CONFIG.read_text(encoding="utf-8-sig"))
    c = dict(PADRAO)
    c.update(cfg.get("correcoes") or {})
    if not c.get("projetos_raiz"):
        c["projetos_raiz"] = achar_raiz_projeto()
    robos = cfg.get("robos") or {}
    c["_supa_url"] = str((robos.get("vars") or {}).get("SUPABASE_URL") or os.environ.get("SUPABASE_URL") or "").rstrip("/")
    c["_notion_arq"] = robos.get("notion_token_arquivo") or ""      # 11/12: cadastro de proprietários (carimbo)
    # 23/12: o cadastro vem do banco quando a fila do servidor já está nele ("fonte_banco"), salvo "_cadastro_banco": false
    c.setdefault("_cadastro_banco", bool((cfg.get("fonte_banco") or {}).get("fila")))
    arq = robos.get("supabase_key_arquivo")
    c["_supa_key"] = pathlib.Path(arq).read_text(encoding="utf-8").strip() if arq and pathlib.Path(arq).exists() \
        else os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
    return c


# ------------------------------------------------------------------ Supabase
class Supa:
    def __init__(self, url: str, chave: str):
        if not (url and chave):
            raise RuntimeError("falta SUPABASE_URL / supabase_key_arquivo em robos-portal.json › robos")
        self.url, self.chave = url, chave

    def _h(self, extra=None) -> dict:
        h = {"apikey": self.chave, "Authorization": "Bearer " + self.chave}
        h.update(extra or {})
        return h

    def rest(self, metodo: str, caminho: str, corpo=None, prefer: str = "") -> list | dict | None:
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
        req = urllib.request.Request("%s/storage/v1/object/%s/%s" % (self.url, BUCKET, urllib.parse.quote(caminho)),
                                     headers=self._h())
        with urllib.request.urlopen(req, timeout=120) as r:
            return r.read()

    def subir(self, caminho: str, dados: bytes, tipo: str) -> None:
        req = urllib.request.Request("%s/storage/v1/object/%s/%s" % (self.url, BUCKET, urllib.parse.quote(caminho)),
                                     data=dados, method="POST",
                                     headers=self._h({"Content-Type": tipo, "x-upsert": "true"}))
        urllib.request.urlopen(req, timeout=300).read()


# ------------------------------------------------------------------ pasta e arquivos do projeto
def achar_pastas(raizes: list, titulo: str, profundidade: int = 3) -> list[pathlib.Path]:
    """Pastas cujo nome COMEÇA pelo título da obra (comparação nz). Ex.: obra "TB 19 QD 50 LT 09" acha
    ".RES TERRA BELLA\\TB 19 QD 50 LT 09 (DIREITA) - JOÃO MARCOS". Não entra nas pastas achadas nem em _backup."""
    alvo = nz(titulo)
    if not alvo:
        return []
    achou: list[pathlib.Path] = []

    def andar(p: pathlib.Path, nivel: int) -> None:
        try:
            filhos = sorted(x for x in p.iterdir() if x.is_dir())
        except OSError:
            return
        for d in filhos:
            n = nz(d.name)
            if n == alvo or n.startswith(alvo + " "):
                achou.append(d)
            elif nivel < profundidade and not d.name.startswith("_"):
                andar(d, nivel + 1)

    for r in raizes:
        rp = pathlib.Path(r)
        if rp.is_dir():
            andar(rp, 1)
    return achou


def pasta_informada(raizes: list, texto: str) -> pathlib.Path | None:
    """A pasta digitada no portal, sempre DENTRO de uma das raízes (nada de C:\\Windows)."""
    texto = str(texto or "").strip().strip('"')
    if not texto:
        return None
    for r in raizes:
        rp = pathlib.Path(r).resolve()
        cand = pathlib.Path(texto)
        cand = (cand if cand.is_absolute() else rp / cand).resolve()
        if (cand == rp or rp in cand.parents) and cand.is_dir():
            return cand
    return None


def achar_rvt(pasta: pathlib.Path) -> tuple[pathlib.Path | None, list[str]]:
    """O .rvt da arquitetura: primeiro em <pasta>\\ARQ, depois na própria pasta e um nível abaixo. Ignora as cópias
    automáticas (.0001.rvt) e o que estiver em _backup. Mais de um: o mais recente, com aviso."""
    avisos: list[str] = []
    lugares = [pasta / "ARQ", pasta] + [d for d in sorted(pasta.iterdir()) if d.is_dir() and d.name.upper() != "ARQ"
                                         and not d.name.startswith("_")] if pasta.is_dir() else []
    for lugar in lugares:
        if not lugar.is_dir():
            continue
        cands = [f for f in lugar.glob("*.rvt") if not RE_BACKUP_RVT.search(f.name)]
        arq = [f for f in cands if nz(f.name).startswith("ARQ")]
        cands = arq or cands
        if cands:
            cands.sort(key=lambda f: f.stat().st_mtime, reverse=True)
            if len(cands) > 1:
                avisos.append("Mais de um .rvt em %s; usei o mais recente: %s" % (lugar.name, cands[0].name))
            return cands[0], avisos
    return None, avisos


def achar_pdf_aprovacao(rvt: pathlib.Path) -> pathlib.Path | None:
    fora = ("ERRADO", "ANTIGO", "VELHO", "OLD", "COPIA", "ROBO PDF")   # 01/12: havia "… - ERRADO.pdf" na pasta
    cands = [f for f in rvt.parent.glob("*.pdf") if nz(f.name).startswith("ARQ APROVACAO")
             and not any(x in nz(f.name) for x in fora)]
    cands.sort(key=lambda f: f.stat().st_mtime, reverse=True)
    return cands[0] if cands else None


# ------------------------------------------------------------------ OneDrive: baixar só o que vai editar
# 11/12/2026: a pasta PROJETO é grande demais para ficar toda baixada no servidor; os .rvt ficam "só online"
# (espaço reservado do OneDrive). O robô baixa o modelo e o PDF na hora de editar e, no fim, devolve para "só
# online" o que estava assim (as cópias de segurança também). Na noite de 10/12 o OneDrive estava travado e a
# leitura deu WinError 362 ("o provedor do arquivo de nuvem não está em execução"): o robô reinicia o OneDrive
# uma vez e tenta de novo (decisão do dono, 11/12); se ainda falhar, ERRO com o motivo claro.
ATRIB_NUVEM = 0x400000 | 0x40000 | 0x1000   # RECALL_ON_DATA_ACCESS | RECALL_ON_OPEN | OFFLINE
ERRO_NUVEM_PARADA = 362
ONEDRIVE_EXE = pathlib.Path(os.environ.get("LOCALAPPDATA") or "") / "Microsoft" / "OneDrive" / "OneDrive.exe"


def _atributos(arq: pathlib.Path) -> int:
    return int(getattr(arq.stat(), "st_file_attributes", 0) or 0)


def so_na_nuvem(arq: pathlib.Path | None) -> bool:
    """O arquivo é um espaço reservado do OneDrive (o conteúdo ainda não está neste computador)."""
    if not arq:
        return False
    try:
        return bool(_atributos(arq) & ATRIB_NUVEM)
    except OSError:
        return False


def _ler_inteiro(arq: pathlib.Path) -> None:
    """Ler o arquivo todo faz o OneDrive baixá-lo agora (e esperar terminar)."""
    with open(arq, "rb") as f:
        while f.read(8 * 1024 * 1024):
            pass


def _attrib(*args: str) -> None:
    subprocess.run(["attrib", *args], capture_output=True, timeout=120,
                   creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))


def reiniciar_onedrive(espera_s: int = 90) -> None:
    """Fecha e abre o OneDrive desta conta (o robô roda na sessão do usuário)."""
    if not ONEDRIVE_EXE.exists():
        return
    try:
        subprocess.run([str(ONEDRIVE_EXE), "/shutdown"], capture_output=True, timeout=60)
    except Exception:
        pass
    time.sleep(10)
    subprocess.Popen([str(ONEDRIVE_EXE), "/background"], close_fds=True,
                     creationflags=getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0))
    time.sleep(espera_s)


def baixar_da_nuvem(arquivos: list, log=None, reiniciar=None) -> list[pathlib.Path]:
    """Baixa agora os arquivos que estão "só online". Devolve os que estavam assim (para devolver no fim)."""
    nuvem = [pathlib.Path(a) for a in arquivos if a and so_na_nuvem(pathlib.Path(a))]
    reiniciar = reiniciar or reiniciar_onedrive
    for tentativa in (1, 2):
        try:
            for a in nuvem:
                _ler_inteiro(a)
            return nuvem
        except OSError as e:
            # 11/12: a cópia (shutil) traz WinError 362; a leitura direta de um espaço reservado com o OneDrive
            # parado chega como OSError(22, "Invalid argument") sem winerror (medido no servidor).
            w = getattr(e, "winerror", None)
            parado = w == ERRO_NUVEM_PARADA or (w is None and e.errno == 22)
            if parado and tentativa == 1:
                if log:
                    log("correções: OneDrive não entregou o arquivo (WinError 362); reiniciando o OneDrive")
                reiniciar()
                continue
            raise RuntimeError(
                "O OneDrive deste servidor não baixou %s (%s). Abra o OneDrive no servidor, confira se está "
                "conectado à conta (sem aviso de erro) e peça de novo." % (a.name, limpo(e)[:120])) from e
    return nuvem


def devolver_a_nuvem(arquivos: list) -> None:
    """Volta para "só online" (libera o espaço depois de o OneDrive subir as mudanças). Falha aqui não é erro."""
    for a in arquivos:
        try:
            if a and pathlib.Path(a).exists():
                _attrib("-P", "+U", str(a))
        except Exception:
            pass


def _arquivos_do_backup(rvt: pathlib.Path) -> set:
    try:
        return {f for f in (rvt.parent / "_backup").rglob("*") if f.is_file()}
    except OSError:
        return set()


def fazer_backup(rvt: pathlib.Path, quando: dt.datetime) -> pathlib.Path:
    destino = rvt.parent / "_backup" / quando.strftime("%Y-%m-%d_%H%M")
    destino.mkdir(parents=True, exist_ok=True)
    alvo = destino / rvt.name
    shutil.copy2(rvt, alvo)
    if alvo.stat().st_size != rvt.stat().st_size:
        raise RuntimeError("a cópia de segurança do .rvt saiu com tamanho diferente")
    return alvo


# ------------------------------------------------------------------ resultado
def situacao_final(itens: list[dict], motor_ligado: bool) -> str:
    """FEITO só quando todo item de projeto foi feito; algum feito e algum não = PARCIAL; nenhum = ERRO.
    Sem motor (fase 1) = CONFERIDO. 03/12: nada falhou, só ficou item para a equipe fazer/conferir (sem rotina,
    item de documento) = PARCIAL — o robô cumpriu a parte dele, não é erro."""
    if not motor_ligado:
        return "CONFERIDO"
    de_projeto = [i for i in itens if str(i.get("status")).upper() not in ("NAO_E_PROJETO", "IGNORADO")]
    feitos = [i for i in de_projeto if str(i.get("status")).upper() == "FEITO"]
    if de_projeto and len(feitos) == len(de_projeto):
        return "FEITO"
    if feitos:
        return "PARCIAL"
    falhou = [i for i in de_projeto if str(i.get("status")).upper() in ("FALHOU", "PENDENTE", "")]
    if itens and not falhou:
        return "PARCIAL"
    return "ERRO"


ROTULO = {"FEITO": "Feito", "FALHOU": "Não deu", "CONFERIR": "Conferir", "NAO_E_PROJETO": "Não é projeto",
          "IGNORADO": "Ignorado", "PENDENTE": "Pendente"}


def relatorio_html(ped: dict, res: dict, situacao: str) -> str:
    e = html.escape
    linhas = "".join("<tr><td>%s</td><td><b>%s</b></td><td>%s</td></tr>" % (
        e(str(i.get("pedido") or "")), e(ROTULO.get(str(i.get("status")).upper(), str(i.get("status") or ""))),
        e(str(i.get("feito") or i.get("motivo") or ""))) for i in res.get("itens") or [])
    passos = "".join("<li>%s</li>" % e(str(p)) for p in res.get("passos") or [])
    avisos = "".join("<li>%s</li>" % e(str(a)) for a in res.get("avisos") or [])
    return """<!DOCTYPE html><html lang="pt-BR"><head><meta charset="utf-8"><title>Correção %s</title>
<style>body{font-family:Arial,sans-serif;font-size:14px;color:#1a3347;max-width:900px;margin:20px auto;padding:0 14px}
h1{font-size:20px;margin:0 0 4px}table{border-collapse:collapse;width:100%%}td,th{border:1px solid #b8d0da;padding:6px 8px;
text-align:left;vertical-align:top}th{background:#dceaef}.s{display:inline-block;padding:3px 8px;border-radius:6px;
background:#dceaef;font-weight:bold}.av{background:#fff4d6;padding:8px 12px;border-radius:8px}</style></head><body>
<h1>Correção de projeto · %s</h1>
<p>%s · pedido por %s em %s · <span class="s">%s</span></p>
<p>%s</p>
%s
%s
%s
<p style="color:#5a8099;font-size:12px">Robô de correções %s · servidor da Morais Engenharia</p></body></html>""" % (
        e(ped.get("obra") or ""), e(ped.get("obra") or ""),
        "Senador Canedo" if ped.get("prefeitura") == "SC" else "Goiânia",
        e(ped.get("pedido_nome") or ped.get("pedido_por") or ""), e(str(ped.get("pedido_em") or "")[:16].replace("T", " ")),
        e(situacao), e(res.get("resumo") or ""),
        ("<h2>Itens do despacho</h2><table><tr><th>Pedido da prefeitura</th><th>Situação</th><th>O que o robô fez</th></tr>%s</table>"
         % linhas) if linhas else "",
        ("<h2>Avisos</h2><ul class='av'>%s</ul>" % avisos) if avisos else "",
        ("<h2>Passo a passo</h2><ol>%s</ol>" % passos) if passos else "", VERSAO)


# ------------------------------------------------------------------ e-mail
def mandar_email(cfg: dict, assunto: str, corpo_html: str, anexos: list[pathlib.Path]) -> str:
    """Gmail com senha de app (a da conta do robô). Devolve "" se foi, ou o motivo de não ter ido."""
    para = [x for x in (cfg.get("email_para") or []) if "@" in str(x)]
    usuario = str(cfg.get("email_usuario") or "")
    arq = cfg.get("email_senha_arquivo")
    if not (para and usuario and arq and pathlib.Path(arq).exists()):
        return "e-mail não configurado (email_usuario / email_senha_arquivo / email_para)"
    msg = EmailMessage()
    msg["Subject"], msg["From"], msg["To"] = assunto, "Robô de correções · Morais <%s>" % usuario, ", ".join(para)
    msg.set_content("Abra este e-mail num leitor com HTML para ver o relatório.")
    msg.add_alternative(corpo_html, subtype="html")
    total = 0
    for a in anexos:
        if not a or not a.exists():
            continue
        tam = a.stat().st_size
        if total + tam > MAX_ANEXO_EMAIL:
            continue                     # o arquivo grande fica só no portal (o relatório diz)
        tipo = (mimetypes.guess_type(a.name)[0] or "application/octet-stream").split("/")
        msg.add_attachment(a.read_bytes(), maintype=tipo[0], subtype=tipo[1], filename=a.name)
        total += tam
    try:
        with smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=60) as s:
            s.login(usuario, pathlib.Path(arq).read_text(encoding="utf-8").strip())
            s.send_message(msg)
        return ""
    except Exception as e:
        return "e-mail não foi: %s" % type(e).__name__


# ------------------------------------------------------------------ um pedido
def pegar(supa: Supa, ped: dict) -> dict | None:
    """Marca RODANDO só se ainda estiver NA FILA (ninguém cancelou nem pegou no meio)."""
    r = supa.rest("PATCH", "%s?id=eq.%s&situacao=eq.%s" % (TABELA, ped["id"], urllib.parse.quote("NA FILA")),
                  {"situacao": "RODANDO", "iniciado_em": agora_iso(), "tentativas": int(ped.get("tentativas") or 0) + 1},
                  prefer="return=representation")
    return r[0] if r else None


def atender(supa: Supa, cfg: dict, ped: dict) -> str:
    pid = ped["id"]
    pasta_trab = TRABALHO / pid
    entrada, saida = pasta_trab / "entrada", pasta_trab / "saida"
    entrada.mkdir(parents=True, exist_ok=True)
    saida.mkdir(parents=True, exist_ok=True)
    try:
        (saida / "diagnostico.txt").unlink()       # o de uma rodada anterior não vale para esta
    except OSError:
        pass
    res: dict = {"itens": [], "avisos": [], "passos": [], "arquivos": []}
    motor_ligado = bool(cfg.get("motor_ligado"))
    t0, iniciado, uso = time.time(), agora_iso(), None
    pdf_novo: pathlib.Path | None = None
    situacao = "ERRO"
    rvt_usado: pathlib.Path | None = None
    da_nuvem: list = []
    backup_antes: set = set()
    try:
        # 1. anexos
        for a in ped.get("anexos") or []:
            nome = pathlib.Path(str(a.get("caminho") or "")).name
            if not nome:
                continue
            (entrada / nome).write_bytes(supa.baixar(a["caminho"]))
        res["passos"].append("%d anexo(s) baixado(s) do portal." % len(ped.get("anexos") or []))

        # 2. pasta e .rvt
        raizes = cfg.get("projetos_raiz") or []
        pasta = pasta_informada(raizes, ped.get("pasta") or "")
        if ped.get("pasta") and not pasta:
            res["avisos"].append("A pasta informada no pedido não existe dentro da pasta PROJETO; procurei pelo nome da obra.")
        if not pasta:
            achadas = achar_pastas(raizes, ped.get("obra") or "")
            if not achadas:
                raise RuntimeError("Não achei a pasta da obra %s dentro da pasta PROJETO. Informe a pasta no pedido e peça de novo."
                                   % ped.get("obra"))
            if len(achadas) > 1:
                # 15/12: o OneDrive passou a ter PROJETO em dois lugares (OneDrive\\PROJETO e MORAIS ENGENHARIA\\PROJETO);
                # a cópia que ainda não baixou fica com a pasta da obra vazia. Fica a que tem o modelo.
                com_modelo = []
                for p in achadas:
                    try:
                        if achar_rvt(p)[0]:
                            com_modelo.append(p)
                    except OSError:
                        pass
                if len(com_modelo) == 1:
                    res["passos"].append("Achei %d pastas com o nome da obra; usei a única que tem o modelo (.rvt): %s"
                                         % (len(achadas), com_modelo[0]))
                    achadas = com_modelo
            if len(achadas) > 1:
                raise RuntimeError("Achei %d pastas para %s (%s). Informe qual é no campo Pasta do projeto e peça de novo."
                                   % (len(achadas), ped.get("obra"), "; ".join(p.name for p in achadas[:4])))
            pasta = achadas[0]
        res["passos"].append("Pasta do projeto: %s" % pasta.name)
        rvt, av = achar_rvt(pasta)
        res["avisos"] += av
        if not rvt:
            raise RuntimeError("Não achei o .rvt da arquitetura em %s (procurei em ARQ e na própria pasta)." % pasta.name)
        mb = rvt.stat().st_size / 1048576
        res["passos"].append("Modelo: %s (%.0f MB, salvo em %s)" % (
            rvt.name, mb, dt.datetime.fromtimestamp(rvt.stat().st_mtime).strftime("%d/%m/%Y %H:%M")))
        pdf_atual = achar_pdf_aprovacao(rvt)
        res["passos"].append("PDF de aprovação atual: %s" % (pdf_atual.name if pdf_atual else "não achei"))

        # 3 e 4. baixar da nuvem + backup + motor
        if motor_ligado:
            backup_antes = _arquivos_do_backup(rvt)
            rvt_usado = rvt
            da_nuvem = baixar_da_nuvem([rvt, pdf_atual], log=log)
            if da_nuvem:
                res["passos"].append("Baixei do OneDrive para editar: %s" % ", ".join(a.name for a in da_nuvem))
            bk = fazer_backup(rvt, dt.datetime.now())
            res["passos"].append("Cópia de segurança: %s" % str(bk.relative_to(pasta)))
            import correcoes_motor          # servidor/correcoes_motor.py (fase 2)
            ultimo = [0.0]

            def progresso(texto: str, passos: list) -> None:
                """O portal mostra em que passo o robô está (no máximo uma gravação a cada 20 s)."""
                if time.time() - ultimo[0] < 20:
                    return
                ultimo[0] = time.time()
                marcar_rodando("correção %s: %s" % (ped.get("obra") or "", limpo(texto)[:80]))
                try:
                    supa.rest("PATCH", "%s?id=eq.%s&situacao=eq.RODANDO" % (TABELA, pid),
                              {"resultado": {"resumo": "Trabalhando: " + limpo(texto)[:200], "passos": res["passos"] + [limpo(p) for p in passos[-25:]],
                                             "itens": [], "avisos": res["avisos"], "arquivos": [],
                                             "atualizado_em": agora_iso()}}, prefer="return=minimal")
                except Exception:
                    pass

            m = correcoes_motor.rodar(ped=ped, cfg=cfg, rvt=rvt, entrada=entrada, saida=saida, log=log, progresso=progresso)
            res["itens"] = m.get("itens") or []
            res["avisos"] += m.get("avisos") or []
            res["passos"] += m.get("passos") or []
            pdf_novo = pathlib.Path(m["pdf"]) if m.get("pdf") else None
            uso = m.get("uso")
        else:
            res["itens"] = [{"pedido": "Correção no Revit", "status": "PENDENTE",
                             "motivo": "Motor do Revit ainda não ligado (fase 1): o robô só conferiu o pedido, a pasta e o modelo."}]
        situacao = situacao_final(res["itens"], motor_ligado)
    except Exception as e:
        situacao = "ERRO"
        res["avisos"].append(limpo(e)[:500])
        log("correções %s: ERRO %s — %s" % (pid[:8], type(e).__name__, limpo(e)[:200]))
        try:
            (pasta_trab / "erro.txt").write_text(limpo(traceback.format_exc()), encoding="utf-8", errors="replace")
        except Exception:
            pass

    if rvt_usado is not None:   # 11/12 (c21): o que era "só online" volta a ser, e as cópias de segurança novas também
        devolver_a_nuvem(da_nuvem + sorted(_arquivos_do_backup(rvt_usado) - backup_antes))
    if motor_ligado:     # 10/12 (c20): antes da entrega, que fica sendo a última gravação do pedido
        registrar_agente(supa, cfg, ped, res, situacao, iniciado, int(time.time() - t0), uso)
    try:
        _entregar(supa, cfg, ped, res, situacao, saida, pdf_novo)
    except Exception as e:
        log("correções %s: falhou ao entregar — %s" % (pid[:8], limpo(e)[:200]))
        try:   # o pedido nunca fica preso em RODANDO
            supa.rest("PATCH", "%s?id=eq.%s" % (TABELA, pid),
                      {"situacao": situacao, "concluido_em": agora_iso(),
                       "resultado": json.loads(json.dumps(res, default=str, ensure_ascii=True))}, prefer="return=minimal")
        except Exception:
            pass
    return situacao


def registrar_agente(supa, cfg: dict, ped: dict, res: dict, situacao: str, iniciado: str, segundos: int, uso) -> None:
    """10/12/2026 (fase 4 do Agente de Projetos): cada correção vira uma linha em agente_tarefa (modo 'corrigir'), com
    modelo, custo e tempo — o mesmo registro das análises, para medir acerto e gasto. Nunca atrapalha o pedido."""
    try:
        import uuid
        import correcoes_motor
        itens = [{"pedido": limpo(i.get("pedido"))[:300], "status": i.get("status"), "rotina": i.get("rotina") or ""}
                 for i in res.get("itens") or []]
        supa.rest("POST", "agente_tarefa", {
            "id": str(uuid.uuid4()), "modo": "corrigir",
            "entrada": {"pedido": ped.get("id"), "prefeitura": ped.get("prefeitura"), "obra": limpo(ped.get("obra"))[:120]},
            "situacao": "erro" if situacao == "ERRO" else "feito",
            "resultado": {"situacao": situacao, "itens": itens, "avisos": [limpo(a)[:300] for a in (res.get("avisos") or [])][:20],
                          "uso": uso},
            "modelo": correcoes_motor.modelo_ia(cfg), "esforco": "high",
            "custo_usd": (uso or {}).get("usd"), "segundos": segundos, "pedido_por": ped.get("pedido_por"),
            "pedido_em": ped.get("pedido_em") or iniciado, "iniciado_em": iniciado, "concluido_em": agora_iso()},
            prefer="return=minimal")
    except Exception as e:
        log("correções %s: não registrei em agente_tarefa (%s)" % (str(ped.get("id"))[:8], type(e).__name__))


def _entregar(supa, cfg, ped, res, situacao, saida, pdf_novo) -> None:
    pid = ped["id"]
    n_feitos = sum(1 for i in res["itens"] if str(i.get("status")).upper() == "FEITO")
    # 20/12 (LT 15): item que mexeu no modelo mas saiu CONFERIR também conta — o resumo/e-mail dizia "nenhum item
    # tinha rotina pronta, o modelo não foi mexido" com 3 correções feitas no Revit e PDF novo.
    n_mexidos = sum(1 for i in res["itens"] if str(i.get("status")).upper() == "CONFERIR" and i.get("mudou"))
    res["resumo"] = {
        "CONFERIDO": "Pedido conferido: pasta e modelo achados. A correção no Revit entra na fase 2 do robô.",
        "FEITO": "Todos os %d itens de projeto foram corrigidos e conferidos. PDF novo anexado." % n_feitos,
        "PARCIAL": ("%s; os outros precisam de você (veja abaixo).%s" % (
            " e ".join(x for x in ("%d item(ns) corrigido(s) no Revit" % n_feitos if n_feitos else "",
                                   "%d item(ns) corrigido(s) no Revit para você conferir" % n_mexidos if n_mexidos else "") if x),
            " PDF novo anexado para conferir." if pdf_novo else " O PDF não foi refeito.")
            if n_feitos or n_mexidos else "Nenhum item tinha rotina pronta: o modelo e o PDF não foram mexidos. Veja abaixo o que fazer."),
        "ERRO": "O robô não conseguiu corrigir. Veja o motivo abaixo.",
    }.get(situacao, "")

    # 5. arquivos de saída, tabela e e-mail
    rel = saida / ("RELATORIO - %s.html" % re.sub(r'[\\/:*?"<>|]+', "", ped.get("obra") or "obra"))
    rel.write_text(limpo(relatorio_html(ped, res, situacao)), encoding="utf-8", errors="replace")
    subir = [(rel, "text/html")] + ([(pdf_novo, "application/pdf")] if pdf_novo and pdf_novo.exists() else [])
    diag = saida / "diagnostico.txt"          # conversa completa da IA com o Revit (para achar a causa de um erro)
    if diag.exists():
        subir.append((diag, "text/plain"))
    subir += [(png, "image/png") for png in sorted(saida.glob("*.png"))[:12]]   # c10: imagem de cada vista mexida
    for arq, tipo in subir:
        caminho = "%s/saida/%s" % (pid, re.sub(r"[^A-Za-z0-9 ._-]+", "", unicodedata.normalize("NFD", arq.name)
                                              .encode("ascii", "ignore").decode()).replace(" ", "_"))
        try:
            supa.subir(caminho, arq.read_bytes(), tipo)
            res["arquivos"].append({"nome": arq.name, "caminho": caminho, "tipo": tipo})
        except Exception as e:
            res["avisos"].append("%s não subiu para o portal (%s)." % (arq.name, type(e).__name__))
    assunto = "[%s] Correção %s · %s" % (situacao, "SC" if ped.get("prefeitura") == "SC" else "GYN", ped.get("obra"))
    falha_email = mandar_email(cfg, assunto, rel.read_text(encoding="utf-8"),
                               [x for x in (pdf_novo, rel, diag if diag.exists() else None) if x])
    if falha_email:
        res["avisos"].append(falha_email)
    supa.rest("PATCH", "%s?id=eq.%s" % (TABELA, pid),
              {"situacao": situacao, "concluido_em": agora_iso(), "resultado": res}, prefer="return=minimal")
    log("correções %s: %s (%d itens, %d feitos)%s" % (pid[:8], situacao, len(res["itens"]), n_feitos,
                                                     " · e-mail não foi" if falha_email else ""))


# ------------------------------------------------------------------ fila
def soltar_presos(supa: Supa) -> int:
    """Chamado só COM a trava na mão: nenhum outro robô de correções está vivo, então todo pedido RODANDO é de uma
    rodada que morreu no meio (queda de energia, janela fechada, processo derrubado). 03/12: o RR 03 QD 03 LT 05
    ficou RODANDO de 30/11 20:22 até 03/12 — sem rodada nova, nada o soltava e o portal não deixava pedir de novo.
    Volta para a fila; depois de MAX_TENTATIVAS vira ERRO (com o motivo) e a equipe usa "Rodar de novo agora"."""
    presos = supa.rest("GET", "%s?select=id,tentativas,resultado&situacao=eq.RODANDO" % TABELA) or []
    for p in presos:
        res = p.get("resultado") or {}
        if not isinstance(res, dict):
            res = {}
        if int(p.get("tentativas") or 0) >= MAX_TENTATIVAS:
            res.setdefault("avisos", []).append(
                "O robô parou no meio desta correção (%d tentativa(s)). Use \"Rodar de novo agora\" no portal para tentar outra vez."
                % int(p.get("tentativas") or 0))
            res["resumo"] = "O robô parou no meio e não terminou esta correção."
            supa.rest("PATCH", "%s?id=eq.%s&situacao=eq.RODANDO" % (TABELA, p["id"]),
                      {"situacao": "ERRO", "concluido_em": agora_iso(), "resultado": res}, prefer="return=minimal")
        else:
            supa.rest("PATCH", "%s?id=eq.%s&situacao=eq.RODANDO" % (TABELA, p["id"]),
                      {"situacao": "NA FILA", "iniciado_em": None}, prefer="return=minimal")
    return len(presos)


def _travar_arquivo(f) -> bool:
    """Trava do sistema (solta sozinha quando o processo morre). Windows: msvcrt; resto: fcntl."""
    try:
        import msvcrt
        try:
            f.seek(0)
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


class Trava:
    """Um robô de correções por vez. `with Trava() as t: if t.ok: ...`"""

    def __init__(self, arq: pathlib.Path | None = None):
        self.arq = arq or TRAVA
        self.f = None
        self.ok = False

    def __enter__(self):
        try:
            self.arq.parent.mkdir(parents=True, exist_ok=True)
            self.f = open(self.arq, "a+")
            self.ok = _travar_arquivo(self.f)
        except OSError:
            self.ok = False
        return self

    def __exit__(self, *a):
        if self.f:
            try:
                if self.ok:
                    try:
                        import msvcrt
                        self.f.seek(0)
                        msvcrt.locking(self.f.fileno(), msvcrt.LK_UNLCK, 1)
                    except ImportError:
                        import fcntl
                        fcntl.flock(self.f.fileno(), fcntl.LOCK_UN)
            except OSError:
                pass
            self.f.close()
        return False


def esta_rodando(arq: pathlib.Path | None = None) -> bool:
    """Outro processo está com a trava (usado pela fila do servidor antes de abrir o robô)."""
    arq = arq or TRAVA
    if not arq.exists():
        return False
    with Trava(arq) as t:
        return not t.ok


def marcar_rodando(fase: str | None) -> None:
    """_central/rodando/correcoes.json — o Escritório de Robôs mostra "trabalhando" (mesmo formato do robo_fila)."""
    try:
        arq = RODANDO / "correcoes.json"
        if fase is None:
            arq.unlink(missing_ok=True)
            return
        RODANDO.mkdir(parents=True, exist_ok=True)
        antes = {}
        try:
            antes = json.loads(arq.read_text(encoding="utf-8"))
        except Exception:
            pass
        arq.write_text(json.dumps({"robo": "correcoes", "fase": limpo(fase)[:120], "pid": os.getpid(),
                                   "desde": antes.get("desde") or agora_iso(), "fase_em": agora_iso()},
                                  ensure_ascii=False), encoding="utf-8")
    except Exception:
        pass


def pedido_de_agora(historico: list, agora: dt.datetime | None = None, prazo_min: int = 30) -> bool:
    """03/12: "Rodar de novo agora" no portal = último passo do histórico "pediu de novo" há menos de prazo_min."""
    try:
        ult = (historico or [])[-1]
        if str(ult.get("acao") or "") != "pediu de novo":
            return False
        quando = dt.datetime.fromisoformat(str(ult.get("em") or "").replace("Z", "+00:00"))
        agora = agora or dt.datetime.now(dt.timezone.utc)
        return dt.timedelta(0) <= agora - quando <= dt.timedelta(minutes=prazo_min)
    except Exception:
        return False


def rodar(args) -> int:
    try:
        cfg = ler_config()
    except Exception as e:
        log("correções: FALHOU ao ler a configuração (%s) — %s" % (CONFIG, limpo(e)[:200]))
        return 1
    if getattr(args, "motor", False):
        cfg["motor_ligado"] = True
    agora_pedido = AGORA.exists()
    so_do_portal = False
    if agora_pedido:
        try:      # criado pela fila por causa do "Rodar de novo agora": fora da janela, só esses pedidos
            so_do_portal = "(portal)" in AGORA.read_text(encoding="utf-8", errors="replace")
        except OSError:
            pass
        args.agora = True
        try:
            AGORA.unlink()        # um pedido do dono vale para UMA rodada (se cair, não fica rodando de novo e de novo)
        except OSError:
            pass
    janela = (cfg.get("inicio", "22:00"), cfg.get("fim", "06:00"))
    if a_qualquer_hora(cfg):
        args.agora, so_do_portal = True, False      # c35: na hora, todos os pedidos da fila
    if not args.agora and not dentro_da_janela(dt.datetime.now(), *janela):
        log("correções: fora do horário (%s–%s); nada a fazer" % janela)
        return 0
    with Trava() as trava:
        if not trava.ok:
            log("correções: outra rodada ainda está rodando (trava)")
            return 0
        try:
            TRAVA.with_suffix(".pid").write_text(str(os.getpid()), encoding="utf-8")
        except OSError:
            pass
        saude = {"versao": VERSAO, "inicio": agora_iso(), "pedidos": [], "motor": bool(cfg.get("motor_ligado"))}
        marcar_rodando("conferindo a fila")
        try:
            supa = Supa(cfg["_supa_url"], cfg["_supa_key"])
            soltos = soltar_presos(supa)
            if soltos:
                log("correções: %d pedido(s) que estavam RODANDO de uma rodada que morreu foram soltos" % soltos)
            filtro = "&id=eq.%s" % args.id if args.id else ""
            fila = supa.rest("GET", "%s?select=*&situacao=eq.%s%s&order=pedido_em.asc"
                             % (TABELA, urllib.parse.quote("NA FILA"), filtro)) or []
            if so_do_portal and not dentro_da_janela(dt.datetime.now(), *janela):
                fila = [p for p in fila if pedido_de_agora(p.get("historico"))]
            log("correções %s: %d pedido(s) na fila%s" % (VERSAO, len(fila), " (pedido do dono: rodar agora)" if agora_pedido else ""))
            for ped in fila:
                if not args.agora and not dentro_da_janela(dt.datetime.now(), *janela):
                    log("correções: a janela da noite acabou; o resto fica para amanhã")
                    break
                pego = pegar(supa, ped)
                if not pego:
                    continue
                marcar_rodando("correção %s" % (pego.get("obra") or ""))
                try:
                    sit = atender(supa, cfg, pego)
                except Exception as e:      # nunca derruba a fila inteira
                    sit = "ERRO"
                    log("correções %s: caiu — %s" % (pego["id"][:8], limpo(e)[:200]))
                saude["pedidos"].append({"id": pego["id"][:8], "situacao": sit})
            return 0
        except Exception as e:
            saude["erro"] = limpo(e)[:300]
            log("correções: FALHOU %s — %s" % (type(e).__name__, limpo(e)[:200]))
            return 1
        finally:
            marcar_rodando(None)
            saude["fim"] = agora_iso()
            try:
                SAUDE.write_text(json.dumps(saude, ensure_ascii=False), encoding="utf-8")
            except OSError:
                pass


def verificar() -> int:
    ok = True
    try:
        cfg = ler_config()
    except Exception as e:
        print("Configuração: NÃO LIDA (%s)" % e)
        return 1
    print("Robô de correções %s" % VERSAO)
    print("Janela: %s às %s" % (cfg.get("inicio", "22:00"), cfg.get("fim", "06:00")))
    try:
        supa = Supa(cfg["_supa_url"], cfg["_supa_key"])
        n = supa.rest("GET", "%s?select=id&situacao=eq.%s" % (TABELA, urllib.parse.quote("NA FILA"))) or []
        print("Supabase: ok (%d na fila)" % len(n))
    except Exception as e:
        ok = False
        print("Supabase: FALHOU (%s)" % type(e).__name__)
    for r in cfg.get("projetos_raiz") or []:
        print("Pasta PROJETO %s: %s" % (r, "ok" if pathlib.Path(r).is_dir() else "NÃO EXISTE"))
        ok = ok and pathlib.Path(r).is_dir()
    if not cfg.get("projetos_raiz"):
        ok = False
        print("Pasta PROJETO: NÃO ACHEI (o OneDrive desta máquina ainda não tem MORAIS ENGENHARIA\\PROJETO sincronizada)")
    arq = cfg.get("email_senha_arquivo")
    print("E-mail: %s → %s" % (cfg.get("email_usuario") or "FALTA email_usuario",
                               ", ".join(cfg.get("email_para") or []) or "FALTA email_para"))
    print("Senha de app do Gmail: %s" % ("arquivo ok" if arq and pathlib.Path(arq).exists() else "FALTA o arquivo %s" % arq))
    ia = cfg.get("ia_chave_arquivo")
    print("Chave de IA (fase 2): %s" % ("arquivo ok" if ia and pathlib.Path(ia).exists() else "falta o arquivo %s" % ia))
    print("Motor do Revit: %s" % ("LIGADO" if cfg.get("motor_ligado") else "desligado (fase 1: só confere o pedido)"))
    # fase 2: o que o motor precisa nesta máquina
    exe = pathlib.Path(cfg.get("revit_exe") or r"C:\Program Files\Autodesk\Revit 2025\Revit.exe")
    print("Revit: %s" % ("ok" if exe.exists() else "NÃO ACHEI %s (revit_exe)" % exe))
    ext = AQUI / "revit" / "MoraisRobo.extension" / "startup.py"
    print("Extensão MoraisRobo: %s" % ("ok (%s)" % ext.parent.parent if ext.exists() else "NÃO ACHEI"))
    for mod, pip in (("pymupdf", "pymupdf"), ("PIL", "pillow")):
        try:
            __import__(mod)
            print("Python %s: ok" % pip)
        except ImportError:
            print("Python %s: FALTA (pip install %s)" % (pip, pip))
    return 0 if ok else 1


def testar_revit() -> int:
    """Abre o Revit, confere as rotas da extensão MoraisRobo e fecha. Não abre nenhum projeto."""
    import correcoes_motor as M
    cfg = ler_config()
    rv = M.Revit(cfg, log=print)
    try:
        rv.garantir()
        st = rv.chamar("status", tempo=30)
        print("Rotas MoraisRobo: %s · Revit %s" % ("ok" if st.get("ok") else "FALHOU %s" % st, st.get("revit")))
        return 0 if st.get("ok") else 1
    except Exception as e:
        print("Rotas MoraisRobo: FALHOU (%s)" % e)
        return 1
    finally:
        rv.fechar()


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(description="Robô de correções de projeto (servidor)")
    ap.add_argument("--agora", action="store_true", help="atende fora do horário da noite")
    ap.add_argument("--id", help="um pedido só (uuid)")
    ap.add_argument("--verificar", action="store_true")
    ap.add_argument("--motor", action="store_true", help="liga o motor do Revit só nesta rodada (piloto)")
    ap.add_argument("--testar-revit", action="store_true", help="abre o Revit, confere as rotas MoraisRobo e fecha")
    args = ap.parse_args(argv)
    if args.id and not RE_ID.match(args.id.lower()):
        print("id inválido")
        return 2
    if args.id:
        args.id = args.id.lower()
    if args.verificar:
        return verificar()
    if args.testar_revit:
        return testar_revit()
    return rodar(args)


if __name__ == "__main__":
    sys.exit(main())
