# -*- coding: utf-8 -*-
"""Diagnóstico temporário, só LÊ: o FORMATO (dígitos viram 9) da conta Buritis Sicoob. Sem valores."""
import re

from .erp import do_ambiente

erp = do_ambiente()
for c in erp.contas_bancarias():
    n = str(c.get("name")).upper()
    if "SICOOB" in n and "BURITIS" in n:
        d = erp.conta_bancaria(c["id"])
        f = lambda v: re.sub(r"\d", "9", str(v or ""))
        print("formato", {k: f(d.get(k)) for k in ("bankCode", "agency", "agencyDigit", "account", "accountDigit")})
