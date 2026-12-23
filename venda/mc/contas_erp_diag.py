# -*- coding: utf-8 -*-
"""Diagnóstico temporário, só LÊ: parcelas e recibos de uma venda. Sem nomes (log público)."""
from .erp import do_ambiente
from .recebimentos import recebido, recibos, tipo_da_parcela

erp = do_ambiente()
v = erp.ler_venda("9736bc77-240b-46bb-a03b-85db1f8d81f7")
ps = (v.get("tradeReceivable") or {}).get("installments") or []
print("achou", bool(v.get("id")), "parcelas", len(ps))
for p in ps[:5]:
    print("parcela vale2000", abs(float(p.get("plannedValue") or 0) - 2000) < 0.01, "recebido2000", abs(recebido(p) - 2000) < 0.01,
          "recebidoZero", recebido(p) == 0, "recibos", len(recibos(p)), [str(r.get("data")) for r in recibos(p)],
          "tipoSinal", tipo_da_parcela(p))
