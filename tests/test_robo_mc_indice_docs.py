# -*- coding: utf-8 -*-
"""robo_mc_indice_docs.py: lista os arquivos das obras sem baixar nem contar nomes no log. Nomes inventados."""
import json
import pathlib
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]
import robo_fila as F  # noqa: E402
import robo_mc_anexos as A  # noqa: E402
import robo_mc_indice_docs as I  # noqa: E402


def u(i):
    return "%08d-0000-0000-0000-000000000000" % i


class Erp:
    def __init__(self, arquivos, falha=()):
        self.arquivos, self.falha, self.pedidos = arquivos, falha, []

    def pedir(self, metodo, caminho, corpo=None, params=None):
        self.pedidos.append((metodo, caminho))
        if caminho == "/managements":
            return {"content": [{"workId": u(k), "planningId": u(k + 50), "name": "OBRA QD %d LT 1" % k} for k in self.arquivos], "totalPages": 1}
        k = next(k for k in self.arquivos if u(k) == params["id"])
        if k in self.falha:
            raise RuntimeError("HTTP 500")
        return [{"id": "p", "name": "DOCUMENTOS", "files": self.arquivos[k]}]

    def fechar(self):
        pass


ALV, HAB = {"id": "a1", "name": "Alvara Fulano.pdf", "createdAt": "2026-12-01T09:00:00"}, {"id": "a2", "name": "Habite-se", "extension": "pdf"}


def test_primeira_carga_novo_e_falha():
    erp = Erp({1: [ALV], 2: [HAB]})
    antes, n, campos = I.rodada(A.LeitorMC(erp), {}, "2026-12-28")
    assert (n["lidas"], n["arquivos"], n["novos"], n["com_data"]) == (2, 2, 0, 1) and "createdAt" in campos
    assert antes[u(1)]["arquivos"] == [{"f": "a1", "nome": "Alvara Fulano.pdf", "pasta": "DOCUMENTOS", "data": "2026-12-01", "visto": ""}]
    dep, n, _ = I.rodada(A.LeitorMC(Erp({1: [ALV, HAB], 2: []}, falha=(2,))), antes, "2026-12-29")
    assert [a["visto"] for a in dep[u(1)]["arquivos"]] == ["", "2026-12-29"]
    assert n["falhas"] == 1 and dep[u(2)] == antes[u(2)], "obra que falhou fica como estava"
    de_novo, _, _ = I.rodada(A.LeitorMC(Erp({1: [ALV, HAB]})), dep, "2026-12-30")
    assert de_novo[u(1)]["arquivos"][1]["visto"] == "2026-12-29", "o dia em que apareceu não muda"
    assert all(m == "GET" for m, _ in erp.pedidos) and not any("get-url" in c for _, c in erp.pedidos), "não baixa"


def test_tempo_acabou_guarda_o_anterior():
    antes = {u(1): {"nome": "X", "lida": "2026-12-27", "arquivos": []}}
    t = iter([0, 10 ** 6, 10 ** 6])
    dep, n, _ = I.rodada(A.LeitorMC(Erp({1: [ALV], 2: [HAB]})), antes, "2026-12-28", relogio=lambda: next(t))
    assert n["sem_tempo"] == 2 and dep == antes


def test_main_sem_nome_no_log(monkeypatch, capsys):
    import venda.mc.erp as E
    guardou = []
    monkeypatch.setattr(A, "SUPABASE_URL", "https://x"), monkeypatch.setattr(A, "SUPABASE_KEY", "k")
    monkeypatch.setattr(E, "pelo_porteiro", lambda: True), monkeypatch.setattr(E, "do_ambiente", lambda: Erp({1: [ALV]}))
    monkeypatch.setattr(I, "ler_anterior", lambda: {}), monkeypatch.setattr(A, "sb_subir", lambda *a: guardou.append(a))
    assert I.main() == 0
    s = capsys.readouterr().out
    assert "Fulano" not in s and "OBRA QD" not in s and "arquivos 1" in s
    assert guardou[0][0] == "documentos/indice.json" and json.loads(guardou[0][1])["obras"][u(1)]["arquivos"]
    monkeypatch.setattr(E, "do_ambiente", lambda: Erp({1: [ALV]}, falha=(1,)))
    assert I.main() == 1 and len(guardou) == 1, "nada lido não apaga a lista boa"


def test_roda_no_robo_das_baixas():
    assert F.ROBOS["baixas"] == ["robo_mc_indice_docs.py", "robo_mc_baixas.py"]


class ErpVazia(Erp):
    """Como o Mais Controle: a pasta vazia vem sem arquivos e abrir a pasta dá erro."""
    def __init__(self, arquivos, total, codigo=500):
        super().__init__(arquivos)
        self.total, self.codigo = total, codigo

    def pedir(self, metodo, caminho, corpo=None, params=None):
        if caminho == "/folder/count-files":
            return self.total
        if caminho == "/folder/vazia":
            raise RuntimeError("GET /folder -> HTTP %d: Fulano" % self.codigo)
        r = super().pedir(metodo, caminho, corpo, params)
        return r if caminho == "/managements" else r + [{"id": "vazia", "name": "MANUAL DE USO", "files": []}]


def test_pasta_vazia_nao_derruba_a_obra(capsys):
    for total in (1, "1", {"count": 1}):
        dep, n, _ = I.rodada(A.LeitorMC(ErpVazia({1: [ALV]}, total)), {}, "2026-12-29")
        assert (n["lidas"], n["falhas"]) == (1, 0) and len(dep[u(1)]["arquivos"]) == 1
    for total in (2, None, {"a": 1, "b": 1}, True):      # falta arquivo ou não deu para conferir: continua falhando
        _, n, _ = I.rodada(A.LeitorMC(ErpVazia({1: [ALV]}, total)), {}, "2026-12-29")
        assert (n["lidas"], n["falhas"]) == (0, 1), total
    s = capsys.readouterr().out
    assert "/folder/{id} HTTP 500 = 1 obra(s)" in s and "Fulano" not in s
