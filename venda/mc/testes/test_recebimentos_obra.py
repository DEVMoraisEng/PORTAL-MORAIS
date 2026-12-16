# 16/12: a lista de parcelas de venda pode vir só da obra (onlyWork/workId), em páginas de 500, sempre completa.
from venda.mc.erp import Erp


def _erp(paginas):
    e = Erp.__new__(Erp)
    e.pedidos = []

    def pedir(metodo, rota, params=None, **kw):
        e.pedidos.append(dict(params))
        return paginas[len(e.pedidos) - 1]
    e.pedir = pedir
    return e


def test_so_a_obra_e_paginas_de_500():
    e = _erp([{"content": [{"id": 1}], "last": False}, {"content": [{"id": 2}], "last": True}])
    assert [x["id"] for x in e.recebimentos(obra_id="obra-1")] == [1, 2]
    assert e.pedidos[0]["onlyWork"] == "true" and e.pedidos[0]["workId"] == "obra-1"
    assert e.pedidos[0]["size"] == 500 and e.pedidos[1]["page"] == 1


def test_sem_obra_pede_a_empresa_como_antes():
    e = _erp([{"content": [], "last": True}])
    assert e.recebimentos() == []
    assert "workId" not in e.pedidos[0]


def test_filtro_recusado_volta_a_empresa_inteira():
    from venda.mc.erp import ErpErro
    e = Erp.__new__(Erp)
    e.pedidos = []

    def pedir(metodo, rota, params=None, **kw):
        p = dict(params)
        e.pedidos.append(p)
        if "workId" in p:
            raise ErpErro("400")
        return {"content": [{"id": 9}], "last": True}
    e.pedir = pedir
    assert [x["id"] for x in e.recebimentos(obra_id="o")] == [9]
    assert "workId" not in e.pedidos[-1]
