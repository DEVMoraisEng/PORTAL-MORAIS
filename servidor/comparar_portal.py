# -*- coding: utf-8 -*-
"""Antigo × novo dos robôs (13/12/2026): a mesma base lida pelo Notion (como os robôs leem hoje) e pelo portal
(notion_portal, ROBOS_FONTE=banco). Só LÊ. Mostra quantas páginas e colunas batem e as diferenças (sem valores:
só id curto e nome da coluna, porque a base pode ter CPF/valores).

  python servidor\\comparar_portal.py <id da base> [<id da base> ...]

Token do Notion: NOTION_TOKEN ou o arquivo notion_token_arquivo da 1ª fila do _central\\robos-portal.json (lido, nunca
mostrado). Token do portal: o mesmo do notion_portal (cofre do Windows).
Código de saída 0 = tudo bate; 1 = diferença; 2 = erro."""
import json, os, pathlib, sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
CENTRAL = pathlib.Path(os.environ.get("MC_CENTRAL") or r"C:\AUTOMAÇÕES MAIS CONTROLE\_central")


def tokens_notion():
    """Os tokens que os robôs usam (o dos robôs e o de cada fila), na ordem; lidos, nunca mostrados."""
    if (os.environ.get("NOTION_TOKEN") or "").strip():
        return [os.environ["NOTION_TOKEN"].strip()]
    cfg = json.loads((CENTRAL / "robos-portal.json").read_text(encoding="utf-8"))
    arqs = [cfg["robos"].get("notion_token_arquivo")] + [f.get("notion_token_arquivo") for f in reversed(cfg["filas"])]
    out = []
    for a in arqs:
        if a and pathlib.Path(a).exists():
            t = pathlib.Path(a).read_text(encoding="utf-8").strip()
            if t and t not in out:
                out.append(t)
    return out


def ler_notion(base):
    import fetch_vendas
    for t in tokens_notion():
        fetch_vendas.TOKEN = t
        try:
            return fetch_vendas.ler_banco(base, "Notion")
        except SystemExit as e:
            if "404" not in str(e):
                raise
    raise RuntimeError("nenhum token do Notion dos robôs enxerga a base %s" % base[:8])


def normal(paginas):
    import notion_portal as NP
    out = {}
    for p in paginas:
        props = {}
        for k, v in (p.get("properties") or {}).items():
            t = (v or {}).get("type")
            if t in ("files", "people", "created_by", "last_edited_by", "button", "formula", "rollup",
                     "last_edited_time", "created_time", "unique_id", "verification"):
                continue           # calculadas/arquivos: o espelho guarda diferente de propósito
            x = NP._simples(v)
            if isinstance(x, str):
                x = x.strip()
            if x in ("", []):
                x = None
            if t == "date" and x:
                x = str(x)[:16]
            props[k] = x
        out[NP._limpo(p["id"])] = props
    return out


def comparar(base):
    os.environ.pop("ROBOS_FONTE", None)
    antigo = normal(ler_notion(base))
    import notion_portal as NP
    novo = normal(NP.Portal().ler(base))
    so_a, so_n = set(antigo) - set(novo), set(novo) - set(antigo)
    dif = {}
    for pid in set(antigo) & set(novo):
        for col in set(antigo[pid]) & set(novo[pid]):
            if antigo[pid][col] != novo[pid][col]:
                dif.setdefault(col, []).append(pid[:8])
    print("base %s: Notion %d páginas, portal %d; só no Notion %d, só no portal %d"
          % (base[:8], len(antigo), len(novo), len(so_a), len(so_n)))
    for col, ids in sorted(dif.items()):
        print("  coluna %r difere em %d página(s): %s" % (col, len(ids), ", ".join(ids[:5])))
    if so_a:
        print("  só no Notion:", ", ".join(sorted(x[:8] for x in so_a)[:8]))
    if so_n:
        print("  só no portal:", ", ".join(sorted(x[:8] for x in so_n)[:8]))
    ok = not (so_a or so_n or dif)
    print("  => %s" % ("BATE" if ok else "DIFERENTE"))
    return ok


if __name__ == "__main__":
    try:
        r = all([comparar(b.replace("-", "")) for b in sys.argv[1:]])
    except Exception as e:  # noqa: BLE001
        print("erro: %s" % str(e)[:200])
        sys.exit(2)
    sys.exit(0 if r else 1)
