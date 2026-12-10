# -*- coding: utf-8 -*-
"""TRABALHADOR do agente (fase 3): atende a fila agente_tarefa (modo 'analisar') no servidor.

Quem abre é a fila do servidor (servidor/robo_fila.py, de minuto em minuto: cuidar_agente) quando há análise NA FILA e
nenhum trabalhador vivo. Ele pega uma tarefa por vez (função agente_pegar, que nunca entrega a mesma duas vezes),
grava o andamento a cada passo e, sem nada na fila por OCIOSO_S, sai sozinho.
Uso:
    python -m agente_morais.trabalhador              # atende a fila (a fila do servidor chama assim)
    python -m agente_morais.trabalhador --verificar  # confere chave, Supabase e SDK; não roda nada
"""
from __future__ import annotations

import datetime as dt
import pathlib
import sys
import time

if __package__ in (None, ""):
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
    __package__ = "agente_morais"

from agente_morais import analisar as A          # noqa: E402
from agente_morais import base                   # noqa: E402

TRAVA = base.CENTRAL / "agente.trava"
OCIOSO_S = 600
ESPERA_S = 5


def _travar(f) -> bool:
    try:
        import msvcrt
        f.seek(0)
        msvcrt.locking(f.fileno(), msvcrt.LK_NBLCK, 1)
        return True
    except ImportError:                       # fora do Windows (testes)
        import fcntl
        try:
            fcntl.flock(f.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
            return True
        except OSError:
            return False
    except OSError:
        return False


def esta_vivo(arq: pathlib.Path = TRAVA) -> bool:
    """Há um trabalhador segurando a trava? (a trava do Windows some sozinha se o processo morrer)"""
    if not arq.exists():
        return False
    try:
        with open(arq, "a+") as f:
            if _travar(f):
                try:
                    import msvcrt
                    f.seek(0)
                    msvcrt.locking(f.fileno(), msvcrt.LK_UNLCK, 1)
                except Exception:
                    pass
                return False
            return True
    except OSError:
        return True


def gravar(supa, tid: str, campos: dict) -> None:
    campos = dict(campos)
    campos["atualizado_em"] = base.agora_iso()
    supa.rest("PATCH", "%s?id=eq.%s" % (base.TABELA, tid), campos, "return=minimal")


def soltar_presos(supa) -> int:
    """Tarefa RODANDO quando o trabalhador consegue a trava é de um que morreu: vira erro (a página faz do jeito antigo)."""
    presas = supa.rest("GET", "%s?select=id&modo=eq.analisar&situacao=eq.rodando" % base.TABELA) or []
    for t in presas:
        gravar(supa, t["id"], {"situacao": "erro", "concluido_em": base.agora_iso(),
                               "resultado": {"erro": "SERVIDOR_REINICIOU", "detalhe": "o servidor parou no meio da análise"}})
    return len(presas)


def atender(supa, cliente, cfg: dict, tarefa: dict, analise_cls=A.Analise) -> str:
    tid = tarefa["id"]
    t0 = time.monotonic()
    modelo = tarefa.get("modelo") or base.modelo_da_tarefa(tid, cfg.get("modelo_fixo") or "")
    ultimo = [0.0]

    def progresso(txt: str) -> None:
        agora = time.monotonic()
        if agora - ultimo[0] < 2 and not txt.startswith(("cruzando", "lendo")):
            return
        ultimo[0] = agora
        try:
            gravar(supa, tid, {"progresso": str(txt)[:300]})
        except Exception:
            pass

    an = analise_cls(dict(tarefa, modelo=modelo), supa, cliente, cfg, progresso=progresso)
    try:
        res = an.rodar()
        situacao, campos = "feito", {"resultado": res, "progresso": "laudo pronto"}
        base.log("analisar %s: feito (%s, %s, %d leituras com falha, %d zoom, US$ %.4f)" % (
            tid[:8], res.get("p"), modelo, res.get("falhas") or 0, res.get("zooms") or 0, an.uso.usd()))
    except A.Falha as e:
        situacao = "erro"
        campos = {"resultado": {"erro": e.codigo, "detalhe": e.detalhe[:300], "fatal": e.codigo in A.FATAIS, "uso": an.uso.resumo()},
                  "progresso": "não deu: %s" % e.codigo}
        base.log("analisar %s: erro %s %s" % (tid[:8], e.codigo, e.detalhe[:150]))
    except Exception as e:                                   # defeito do código: a página faz do jeito antigo
        situacao = "erro"
        campos = {"resultado": {"erro": "ERRO_SERVIDOR", "detalhe": "%s: %s" % (type(e).__name__, str(e)[:250]), "uso": an.uso.resumo()},
                  "progresso": "não deu: erro no servidor"}
        base.log("analisar %s: ERRO_SERVIDOR %s: %s" % (tid[:8], type(e).__name__, str(e)[:200]))
    campos.update({"situacao": situacao, "modelo": modelo, "esforco": cfg.get("esforco_laudo") or "high",
                   "custo_usd": an.uso.usd(), "segundos": int(time.monotonic() - t0), "concluido_em": base.agora_iso()})
    gravar(supa, tid, campos)
    return situacao


def pegar(supa):
    r = supa.rest("POST", "rpc/agente_pegar", {"p_modo": "analisar"}) or []
    return r[0] if isinstance(r, list) and r else None


def novo_cliente(cfg: dict):
    import anthropic
    chave = base.chave_claude(cfg)
    if not chave:
        raise RuntimeError("falta a chave do Claude (%s)" % cfg.get("chave_arquivo"))
    return anthropic.Anthropic(api_key=chave, max_retries=4, timeout=900)


def laco(supa, cliente, cfg: dict, relogio=time.monotonic, dormir=time.sleep, ocioso_s: float = OCIOSO_S) -> int:
    feitas, desde = 0, relogio()
    while relogio() - desde < ocioso_s:
        t = pegar(supa)
        if not t:
            dormir(ESPERA_S)
            continue
        atender(supa, cliente, cfg, t)
        feitas += 1
        desde = relogio()
    return feitas


def verificar() -> int:
    cfg = base.ler_config()
    ok = True
    try:
        import anthropic
        print("SDK anthropic", anthropic.__version__)
    except ImportError:
        print("FALTA: pip install anthropic"); ok = False
    try:
        from agente_morais import prancha
        prancha._fitz()
        print("PyMuPDF ok")
    except ImportError:
        print("FALTA: pip install pymupdf"); ok = False
    print("chave do Claude:", "achada" if base.chave_claude(cfg) else "FALTA (%s)" % cfg.get("chave_arquivo"))
    try:
        supa = base.Supa(cfg["_supa_url"], cfg["_supa_key"])
        n = supa.rest("GET", "%s?select=id&modo=eq.analisar&situacao=eq.na%%20fila" % base.TABELA) or []
        print("Supabase ok · %d análise(s) na fila" % len(n))
    except Exception as e:
        print("Supabase FALHOU:", type(e).__name__, str(e)[:150]); ok = False
    print("ligado:", cfg.get("ligado"))
    return 0 if ok else 1


def main(argv=None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if "--verificar" in argv:
        return verificar()
    cfg = base.ler_config()
    if not cfg.get("ligado", True):
        return 0
    base.CENTRAL.mkdir(parents=True, exist_ok=True)
    with open(TRAVA, "a+") as f:
        if not _travar(f):
            return 0                                     # já tem um trabalhador
        supa = base.Supa(cfg["_supa_url"], cfg["_supa_key"])
        n = soltar_presos(supa)
        if n:
            base.log("trabalhador: %d análise(s) presa(s) de uma rodada que morreu → erro" % n)
        base.log("trabalhador: começou (%s)" % dt.datetime.now().strftime("%H:%M"))
        feitas = laco(supa, novo_cliente(cfg), cfg)
        base.log("trabalhador: saiu ocioso depois de %d análise(s)" % feitas)
    return 0


if __name__ == "__main__":
    sys.exit(main())
