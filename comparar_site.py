"""Gera o dist duas vezes (Notion e banco) e compara. Só caminhos de campo e contagens no log. SÓ TESTE."""
import collections
import json
import os
import pathlib
import re
import shutil
import subprocess
import sys

RAIZ = pathlib.Path.cwd()
PAI = RAIZ.parent
ANALISE = """import json, pathlib
import fetch_analise_dados as f
def guarda(c):
    pathlib.Path('dist/analise_dados.json').write_text(c if isinstance(c, str) else json.dumps(c), encoding='utf-8')
f.gravar_supabase = guarda
f.main()
"""
PASSOS = ["fetch_vendas.py", "fetch_pos_obra.py", "fetch_documentos.py", "_analise.py", "fetch_obras.py"]


def preparar(nome):
    d = PAI / nome
    shutil.copytree(RAIZ, d, ignore=shutil.ignore_patterns(".git"))
    (d / "_analise.py").write_text(ANALISE, encoding="utf-8")
    return d


def rodar(d, banco):
    env = dict(os.environ)
    for k in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY"):
        env.pop(k, None)
    if banco:
        env.pop("NOTION_TOKEN", None)
        env.update(ROBOS_FONTE="banco", ROBOS_SO_LEITURA="1")
    else:
        env.pop("PORTAL_ROBOS_ID", None)
        env.pop("PORTAL_ROBOS_SEGREDO", None)
    cmd = " ; ".join("python %s || echo '@@FALHOU %s'" % (p, p) for p in PASSOS)
    return subprocess.Popen(["bash", "-c", cmd], cwd=d, env=env, stdout=open(PAI / (d.name + ".log"), "w"),
                            stderr=subprocess.STDOUT)


IGN = {"updated_at", "url", "gerado", "gerado_em", "atualizado_em"}


def vz(v):
    return "-vazio" if v in (None, "", [], {}, False, 0) else ""


def dif(x, y, p, out):
    if isinstance(x, dict) and isinstance(y, dict):
        for k in set(x) | set(y):
            if k in IGN:
                continue
            kk = "*" if re.fullmatch(r"[0-9a-f-]{32,36}", str(k)) else str(k)
            if k not in x:
                out[p + "." + kk + " (só banco)"] += 1
            elif k not in y:
                out[p + "." + kk + " (só notion)"] += 1
            else:
                dif(x[k], y[k], p + "." + kk, out)
    elif isinstance(x, list) and isinstance(y, list):
        if x and y and all(isinstance(i, dict) and i.get("id") for i in x + y):
            dx = {i["id"].replace("-", ""): i for i in x}
            dy = {i["id"].replace("-", ""): i for i in y}
            if list(dx) != list(dy) and set(dx) == set(dy):
                out[p + " (ordem)"] += 1
            for k in set(dx) | set(dy):
                if k not in dx:
                    out[p + "[] (linha só banco)"] += 1
                elif k not in dy:
                    out[p + "[] (linha só notion)"] += 1
                else:
                    dif(dx[k], dy[k], p + "[]", out)
        elif x != y:
            sx = sorted(json.dumps(i, sort_keys=True) for i in x)
            sy = sorted(json.dumps(i, sort_keys=True) for i in y)
            if sx == sy:
                out[p + " (ordem)"] += 1
            elif len(x) == len(y):
                for i, j in zip(x, y):
                    dif(i, j, p + "[]", out)
            else:
                out[p + " (tamanho %d x %d)" % (len(x), len(y))] += 1
    elif x != y:
        out[p + " (%s%s x %s%s)" % (type(x).__name__, vz(x), type(y).__name__, vz(y))] += 1


a, b = preparar("n"), preparar("b")
pa, pb = rodar(a, False), rodar(b, True)
pa.wait()
pb.wait()
for nome in ("n", "b"):
    L = (PAI / (nome + ".log")).read_text(encoding="utf-8", errors="replace").splitlines()
    print("== saída", nome)
    print("\n".join(x[:200] for x in L if re.search(
        r"^OK|-> dist|FALHOU|rror|!|obras\.json|ANÁLISE DE DADOS:|Banco:|nomes resolvidos", x))[:3500])
ja = {f.relative_to(a / "dist").as_posix() for f in (a / "dist").rglob("*.json")}
jb = {f.relative_to(b / "dist").as_posix() for f in (b / "dist").rglob("*.json")}
print("arquivos", len(ja), len(jb), "só notion", len(ja - jb), "só banco", len(jb - ja))
tot = collections.defaultdict(collections.Counter)
for f in sorted(ja & jb):
    x = json.loads((a / "dist" / f).read_text(encoding="utf-8"))
    y = json.loads((b / "dist" / f).read_text(encoding="utf-8"))
    dif(x, y, "", tot["pos_obra/*" if f.startswith("pos_obra/") else f])
for f, c in tot.items():
    print("##", f, "IGUAL" if not c else dict(c.most_common(25)))
