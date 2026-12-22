"""Monta o que ainda vai para o endereço antigo (GitHub Pages, devmoraiseng.github.io/PORTAL-MORAIS), que não tem login.

  python nuvem/montar_antigo.py <portal> <saida>

22/12/2026: até aqui o pacote levava o repositório inteiro e todo o dist/ (vendas, documentos com CPF nas opções de uma
coluna, obras, análises), aberto a quem soubesse a URL. Agora vão só:
  - as telas: o redirecionamento para o endereço novo mora nelas, e o aparelho com fila presa no antigo ainda precisa da
    tela para enviar; as páginas dos corretores e do campo (servicos, demandas, venda-corretor, leads-ipes) também;
  - os JSON de MANTER e o recorte de dist/ligacoes.json (três campos), que o robô dos medidores lê sem credencial.
JSON novo NUNCA vai para o endereço antigo sem alguém acrescentar aqui. O portal novo não passa por este arquivo.
"""
import json
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import montar_site as ms  # noqa: E402

NOME = "PORTAL-MORAIS"
MANTER = {"manifest.json", "virada.json",
          "dist/mapa_vendas.json",      # mapa de vendas público
          "dist/obras_sinc.json"}       # retrato só com hash, lido pelo sincronizar_obras.py na rodada seguinte
DADO = {".json", ".csv", ".txt", ".xlsx"}
LIGACOES = "dist/ligacoes.json"
CAMPOS_LIGACOES = ("STATUS", "FEZ A SOLICITAÇÃO?")      # o que robo_mc_medidores.obras_da_aba usa, além da obra


# "comCliente" do mapa é só sim/não (casa tem comprador), sem nome: qualquer outro valor para a publicação
def conferir_mapa(site):
    f = site / "dist/mapa_vendas.json"
    if not f.is_file():
        return
    d = json.loads(f.read_text(encoding="utf-8"))
    if any(not isinstance(r.get("comCliente", False), bool) for r in d.get("rows") or []):
        raise SystemExit("dist/mapa_vendas.json: comCliente deixou de ser sim/não")



def recortar_ligacoes(d):
    return {"ok": d.get("ok"), "updated_at": d.get("updated_at"),
            "ligacoes": [{"id": x.get("id"), "obra": x.get("obra"), "status": x.get("status"),
                          "v": {k: v for k, v in (x.get("v") or {}).items() if k.strip() in CAMPOS_LIGACOES}}
                         for x in d.get("ligacoes") or []]}


def montar_antigo(portal, saida):
    portal, saida = Path(portal), Path(saida)
    tmp = saida.parent / (saida.name + ".montando")
    for p in (tmp, saida):
        shutil.rmtree(p, ignore_errors=True)
    try:
        ms.montar(portal, NOME, tmp)
        site = tmp / NOME
        for f in [p for p in site.rglob("*") if p.is_file()]:
            if f.suffix.lower() in DADO and f.relative_to(site).as_posix() not in MANTER:
                f.unlink()
        if (portal / LIGACOES).is_file():
            rec = recortar_ligacoes(json.loads((portal / LIGACOES).read_text(encoding="utf-8")))
            (site / LIGACOES).parent.mkdir(parents=True, exist_ok=True)
            (site / LIGACOES).write_text(json.dumps(rec, ensure_ascii=False), encoding="utf-8")
        conferir_mapa(site)
        ms.EXCECOES.setdefault("dist/mapa_vendas.json", set()).add("comCliente")
        ms.conferir_publico(site)
        site.rename(saida)
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    return sum(1 for p in saida.rglob("*") if p.is_file())


if __name__ == "__main__":
    print(montar_antigo(*sys.argv[1:]), "arquivos no endereço antigo")
