# -*- coding: utf-8 -*-
"""rodar_orcamento.py — SERVIDOR do escritório (17/11/2026) · atende o "Enviar ao Mais Controle" do orçamento da obra.

Fica numa pasta própria, FORA do GitHub e FORA do clone (como o catálogo):  C:\\AUTOMAÇÕES MAIS CONTROLE\\orcamento-mc\\
    rodar_orcamento.py      este arquivo (a tarefa agendada roda ele a cada 2 minutos)
    robo_mc_orcamento.py    o robô (etapa 1: só LÊ o MC — acha o orçamento da obra, guarda cópia e compara)

O que este arquivo faz — sem mexer em NADA do clone do portal (o robo_fila.py faz git pull sozinho e travaria se o
clone tivesse arquivo alterado):
  1. acha o clone do portal e importa o robo_fila.py de lá só para usar as chaves do robos-portal.json (chave "robos":
     supabase_key_arquivo e vars.SUPABASE_URL, as mesmas dos robôs de anexos, OCs e catálogo) e a VEZ no Mais Controle;
  2. olha no Supabase se há pedido (algum item de orc_previas.envio travado e "NA FILA": o orçamento ou um contrato —
     um envio por item desde 17/11). Sem pedido, sai na hora — nem abre o MC;
  3. com pedido, espera a vez no MC e roda o robo_mc_orcamento.py desta pasta; saída em _central\\logs\\saida-orcamento.txt;
     cópias de segurança dos orçamentos do MC em _central\\backups\\orcamento-mc\\.

Uso:
    python rodar_orcamento.py                  atende o próximo pedido (o normal; tarefa a cada 2 min); sem pedido,
                                               sincroniza portal ⇄ MC as obras ligadas que precisam (01/12/2026)
    python rodar_orcamento.py --obra <id>      lê o orçamento de UMA obra no MC e mostra (não mexe no pedido)
    python rodar_orcamento.py --descobrir      igual, imprimindo os tipos/campos do GraphQL do orçamento
    python rodar_orcamento.py --esquema        só lê o ESQUEMA do GraphQL do orçamento (mutations e tipos) e salva em
                                               _central\\logs\\esquema-orcamento-mc.json — não chama nenhuma mutation
Código de saída: 0 ok (inclusive "nada na fila") · 1 falhou · 2 configuração errada.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import pathlib
import subprocess
import sys
import urllib.parse
import urllib.request

PORTAL_CLONE = r"C:\AUTOMAÇÕES MAIS CONTROLE\_portal"
PROCURAR_EM = [r"C:\AUTOMAÇÕES MAIS CONTROLE\_portal", r"C:\AUTOMAÇÕES MAIS CONTROLE\PORTAL-MORAIS", r"C:\AUTOMAÇÕES MAIS CONTROLE\portal-morais",
               r"C:\AUTOMAÇÕES MAIS CONTROLE\Porteiro\PORTAL-MORAIS", r"C:\PORTAL-MORAIS"]
AQUI = pathlib.Path(__file__).resolve().parent
ROBO = AQUI / "robo_mc_orcamento.py"
PRAZO_S = 30 * 60        # o robô se encerra sozinho em 25 min; isto é a rede de baixo (o robo_fila dá 45 min à vez)


def _e_clone(p: pathlib.Path) -> bool:
    try:
        return (p / "servidor" / "robo_fila.py").exists() and (p / "venda" / "mc" / "porteiro.py").exists()
    except OSError:
        return False


def candidatos() -> list:
    """16/11 (1ª instalação): o caminho digitado com "Ç/Õ" chegou estragado e não bateu. Por isso o 1º lugar é a
    pasta-mãe DESTE arquivo (C:\\AUTOMAÇÕES MAIS CONTROLE, vinda do próprio Windows, sem digitar nada): _portal e
    qualquer subpasta dela que seja o clone. Depois as variáveis e a lista fixa."""
    mae = AQUI.parent
    lista = [mae / "_portal"]
    try:
        lista += sorted(x for x in mae.iterdir() if x.is_dir())
    except OSError:
        pass
    lista += [pathlib.Path(c) for c in [os.environ.get("PORTAL_CLONE", ""), PORTAL_CLONE] + PROCURAR_EM if c]
    return lista


def achar_clone() -> pathlib.Path | None:
    for p in candidatos():
        if _e_clone(p):
            return p
    return None


def _get(env: dict, caminho: str):
    url = env.get("SUPABASE_URL", "").rstrip("/")
    req = urllib.request.Request(url + caminho, headers={"apikey": env["SUPABASE_SERVICE_KEY"], "Accept": "application/json",
                                                         "Authorization": "Bearer " + env["SUPABASE_SERVICE_KEY"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode("utf-8") or "[]")


def tem_planilha(env: dict, obra: str) -> bool | None:
    """17/11: o --obra conferia a planilha só DEPOIS de esperar a vez no MC (esperou 4 min para dizer "sem planilha")."""
    try:
        oid = "".join(c for c in obra.lower() if c in "0123456789abcdef")
        return bool(_get(env, "/rest/v1/orc_previas?select=obra_id&obra_id=eq.%s&limit=1" % oid))
    except Exception:
        return None


def matar_arvore_local(pid: int) -> None:
    if os.name == "nt":
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(pid)], capture_output=True)
    else:
        try:
            os.kill(pid, 9)
        except Exception:
            pass


def rodar_com_prazo_local(argv: list, prazo_s: float, **kw) -> subprocess.CompletedProcess:
    """Cópia do robo_fila.rodar_com_prazo (PR #228, 18/11) para clone que ainda não tem."""
    pr = subprocess.Popen(argv, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                          encoding="utf-8", errors="replace", **kw)
    try:
        out, err = pr.communicate(timeout=prazo_s)
        return subprocess.CompletedProcess(argv, pr.returncode, out, err)
    except subprocess.TimeoutExpired:
        matar_arvore_local(pr.pid)
        try:
            out, err = pr.communicate(timeout=30)
        except subprocess.TimeoutExpired:
            out, err = "", ""
        raise subprocess.TimeoutExpired(argv, prazo_s, output=out, stderr=err) from None


def tem_pedido(env: dict) -> bool | None:
    """Há item de envio travado e "NA FILA"? None = não deu para saber (aí roda o robô, que diz o motivo)."""
    try:
        url = env.get("SUPABASE_URL", "").rstrip("/")
        q = ("/rest/v1/orc_previas?select=obra_id&or=(envio->>tem_fila.eq.true,envio->>situacao.eq.%s)&limit=1"
             % urllib.parse.quote("NA FILA"))
        req = urllib.request.Request(url + q, headers={"apikey": env["SUPABASE_SERVICE_KEY"], "Accept": "application/json",
                                                       "Authorization": "Bearer " + env["SUPABASE_SERVICE_KEY"]})
        with urllib.request.urlopen(req, timeout=30) as r:
            return bool(json.loads(r.read().decode("utf-8") or "[]"))
    except Exception as e:
        print("não consegui olhar a fila no Supabase (%s) — rodo o robô assim mesmo" % type(e).__name__)
        return None


SYNC_MC_MIN = 10       # igual ao robô (ORC_SYNC_MC_MIN): de quantos em quantos minutos ele relê o MC de cada obra


def _quando(s) -> float:
    try:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


def precisa_sincronizar(env: dict) -> int | None:
    """01/12/2026 (dono): a sincronização portal ⇄ MC tem de rodar sozinha. Sem pedido na fila, conta as obras ligadas
    (envio.sync.ligado) com planilha salva no portal depois da última passada ou com o MC sem reler há SYNC_MC_MIN.
    Só aí chama o robô (que sem pedido vai direto para a sincronização). None = não deu para saber."""
    try:
        regs = _get(env, "/rest/v1/orc_previas?select=obra_id,versao,envio&envio->sync->>ligado=eq.true&limit=200")
    except Exception as e:
        print("não consegui olhar as obras sincronizadas no Supabase (%s)" % type(e).__name__)
        return None
    minutos = int(os.environ.get("ORC_SYNC_MC_MIN") or SYNC_MC_MIN)
    agora_s = dt.datetime.now(dt.timezone.utc).timestamp()
    n = 0
    for r in regs:
        sy = ((r.get("envio") or {}).get("sync")) or {}
        if str(sy.get("versao_portal")) != str(r.get("versao")) or agora_s - _quando(sy.get("mc_lido_em")) >= minutos * 60:
            n += 1
    return n


def main() -> int:
    args = sys.argv[1:]
    obra = args[args.index("--obra") + 1] if "--obra" in args and len(args) > args.index("--obra") + 1 else ""
    descobrir = "--descobrir" in args
    esquema = "--esquema" in args          # 17/11: só lê o esquema do GraphQL do orçamento (para escrever a etapa 2)
    clone = achar_clone()
    if clone is None:
        print("FALHOU: não achei o clone do portal (servidor\\robo_fila.py e venda\\mc\\porteiro.py). Procurei em:")
        for p in candidatos():
            print("   %s %s" % (p, "(existe, mas não é o clone)" if p.exists() else "(não existe)"))
        return 2
    if not ROBO.exists():
        print("FALHOU: falta %s" % ROBO)
        return 2
    sys.path.insert(0, str(clone / "servidor"))
    import robo_fila as F          # só leitura: chaves do robos-portal.json, a vez no MC, a pasta de logs

    cfg = F.json.loads(F.CONFIG.read_text(encoding="utf-8")).get("robos")
    if not cfg:
        print("FALHOU: sem a chave \"robos\" em %s" % F.CONFIG)
        return 2
    env = F.env_robos(cfg)
    if not env.get("SUPABASE_SERVICE_KEY") or not env.get("SUPABASE_URL"):
        print("FALHOU: o robos-portal.json não tem supabase_key_arquivo / vars.SUPABASE_URL na chave \"robos\"")
        return 2
    if obra and tem_planilha(env, obra) is False:
        print("FALHOU: obra %s sem planilha salva no portal (nem pedi a vez no MC)" % obra)
        return 1
    if not obra and not descobrir and not esquema and tem_pedido(env) is False:
        n = precisa_sincronizar(env)
        if not n:
            print("OK: nada na fila")   # o caso de quase todas as rodadas: não abre o MC, não pega a vez
            return 0
        print("sem pedido; %d obra(s) para sincronizar portal ⇄ MC" % n)
    print("clone do portal: %s" % clone)
    env["PORTAL_CLONE"] = str(clone)
    env["PYTHONPATH"] = str(clone) + os.pathsep + env.get("PYTHONPATH", "")
    env["ORC_BACKUP_DIR"] = str(F.CENTRAL / "backups" / "orcamento-mc")
    if descobrir:
        env["DESCOBRIR"] = "1"
    argv = [sys.executable, str(ROBO)] + (["--esquema"] if esquema else ["--obra", obra] if obra else [])

    # 18/11: prazo DE VERDADE. O subprocess.run(timeout=) no Windows mata só o python do robô; com o node do Playwright
    # vivo segurando a saída, a espera nunca terminava e a vez no MC ficou presa 18 h. Usa o rodar_com_prazo do
    # robo_fila.py (PR #228: Popen + communicate e, no estouro, taskkill /F /T na árvore do robô — não toca no Chrome
    # do porteiro); clone ainda sem ele → a cópia local abaixo, igual.
    rodar_prazo = getattr(F, "rodar_com_prazo", None) or rodar_com_prazo_local

    def rodar() -> int:
        try:
            r = rodar_prazo(argv, PRAZO_S, cwd=str(clone), env=env)
            codigo, saida, erro = r.returncode, r.stdout or "", r.stderr or ""
        except subprocess.TimeoutExpired as e:
            codigo = 124
            saida = e.output if isinstance(e.output, str) else (e.output or b"").decode("utf-8", "replace")
            erro = (e.stderr if isinstance(e.stderr, str) else (e.stderr or b"").decode("utf-8", "replace")) + \
                "\npassou de %d min — derrubei o robô e os filhos dele" % (PRAZO_S // 60)
        print(saida + erro)
        try:
            F.LOGS.mkdir(parents=True, exist_ok=True)
            (F.LOGS / "saida-orcamento.txt").write_text("%s código %s\n%s\n%s" % (
                dt.datetime.now().isoformat(timespec="seconds"), codigo, saida[-60000:], erro[-20000:]), encoding="utf-8")
        except Exception:
            pass
        return codigo

    return F.na_vez("orcamento", rodar)


if __name__ == "__main__":
    sys.exit(main())
