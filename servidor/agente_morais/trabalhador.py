# -*- coding: utf-8 -*-
"""TRABALHADOR do agente (fase 3): atende a fila agente_tarefa (modo 'analisar') no servidor.

Quem abre é a fila do servidor (servidor/robo_fila.py, de minuto em minuto: cuidar_agente) quando há análise NA FILA e
nenhum trabalhador vivo. Ele pega uma tarefa por vez (função agente_pegar, que nunca entrega a mesma duas vezes),
grava o andamento a cada passo e, sem nada na fila por OCIOSO_MIN, sai sozinho.
11/12/2026: atende VAGAS análises ao mesmo tempo, fica ligado OCIOSO_MIN (carregar a biblioteca do Claude leva de 20 s
a 3 min) e escreve no andamento de quem espera a posição na fila — a página só desiste quando ninguém responde.
Uso:
    python -m agente_morais.trabalhador              # atende a fila (a fila do servidor chama assim)
    python -m agente_morais.trabalhador --verificar  # confere chave, Supabase e SDK; não roda nada
"""
from __future__ import annotations

import concurrent.futures as cf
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
OCIOSO_MIN = 180          # 11/12: era 10 min; ligar de novo custava até 3 min e a página desistia em 2
ESPERA_S = 5
VAGAS = 2                 # análises ao mesmo tempo ("vagas" no bloco do agente muda)
AVISO_S = 20              # de quanto em quanto tempo atualiza a posição de quem espera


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


def avisar_fila(supa, texto) -> int:
    """Escreve no andamento de cada análise NA FILA (em ordem) o texto texto(posição). Só mexe em quem ainda está
    na fila: se o trabalhador pegou no meio, o filtro não acha e nada é sobrescrito."""
    try:
        fila = supa.rest("GET", "%s?select=id&modo=eq.analisar&situacao=eq.na%%20fila&order=pedido_em" % base.TABELA) or []
    except Exception:
        return 0
    for i, t in enumerate(fila, 1):
        try:
            supa.rest("PATCH", "%s?id=eq.%s&situacao=eq.na%%20fila" % (base.TABELA, t["id"]),
                      {"progresso": texto(i)[:300], "atualizado_em": base.agora_iso()}, "return=minimal")
        except Exception:
            pass
    return len(fila)


def texto_espera(ocupadas: int):
    quem = "outra análise" if ocupadas == 1 else "%d análises" % ocupadas
    return lambda i: "na fila: %dª da vez; o servidor está terminando %s (cada uma leva de 5 a 10 minutos)" % (i, quem)


def laco(supa, cliente, cfg: dict, relogio=time.monotonic, dormir=time.sleep, ocioso_s: float | None = None) -> int:
    """Pega da fila enquanto houver vaga; sai quando fica ocioso_s sem nada rodando nem na fila."""
    if ocioso_s is None:
        ocioso_s = float(cfg.get("ocioso_min") or OCIOSO_MIN) * 60
    vagas = max(1, int(cfg.get("vagas") or VAGAS))
    feitas, desde, aviso = 0, relogio(), None
    rodando: list = []
    with cf.ThreadPoolExecutor(max_workers=vagas) as ex:
        while True:
            for f in [f for f in rodando if f.done()]:
                rodando.remove(f)
                feitas += 1
                desde = relogio()
                if f.exception() is not None:
                    base.log("trabalhador: análise quebrou fora do atender: %s" % f.exception())
            t = None
            if len(rodando) < vagas:
                try:
                    t = pegar(supa)
                except Exception as e:
                    base.log("trabalhador: não consegui ver a fila (%s)" % type(e).__name__)
            if t:
                rodando.append(ex.submit(atender, supa, cliente, cfg, t))
                desde = relogio()
                continue
            if not rodando and relogio() - desde >= ocioso_s:
                break
            if rodando and (aviso is None or relogio() - aviso >= AVISO_S):
                avisar_fila(supa, texto_espera(len(rodando)))
                aviso = relogio()
            dormir(ESPERA_S)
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
        avisar_fila(supa, lambda i: "na fila: %dª da vez; o servidor está ligando (até 3 minutos)" % i)
        feitas = laco(supa, novo_cliente(cfg), cfg)
        base.log("trabalhador: saiu ocioso depois de %d análise(s)" % feitas)
    return 0


if __name__ == "__main__":
    sys.exit(main())
