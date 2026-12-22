# -*- coding: utf-8 -*-
"""Diagnóstico temporário, só LÊ: das contas com SICOOB e BURITIS no nome, quais campos vêm preenchidos. Sem valores."""
from .erp import do_ambiente

erp = do_ambiente()
lista = erp.contas_bancarias()
alvo = [c for c in lista if "SICOOB" in str(c.get("name")).upper() and "BURITIS" in str(c.get("name")).upper()]
print("contas:", len(lista), "| Buritis Sicoob:", len(alvo))
for i, c in enumerate(alvo, 1):
    d = erp.conta_bancaria(c["id"])
    n = str(c.get("name"))
    print(i, "nome tem dígitos:", any(x.isdigit() for x in n),
          {k: bool(d.get(k)) for k in ("bankCode", "agency", "agencyDigit", "account", "accountDigit")})
cheias = sum(1 for c in lista if (lambda d: d.get("agency") and d.get("account"))(erp.conta_bancaria(c["id"])))
print("contas com agência e conta preenchidas:", cheias)
