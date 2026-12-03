/* 03/12/2026 — PDF CORREÇÕES PORTAL (Ligações 1 e 2): protocolos logo antes da vistoria e data da conferência da Ana. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const P = require("../painel-casa.js");
const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("protocolos de transferência vêm logo antes da vistoria e entrega", () => {
  const g = P.porEtapaPainel(["TEM PROTOCOLO DE TRANS. ÁGUA", "TEM NUMERO DE CADASTRO?", "CASA APTA PARA A VISTORIA", "DEVOLVEU NO BANCO?"]);
  assert.deepEqual(g.map(x => x.etapa), ["PREFEITURA, ITBI E CARTÓRIO", "PROTOCOLOS DE TRANSFERÊNCIA (ÁGUA E ENERGIA)",
    "VISTORIA E ENTREGA DA CASA", "DEVOLUÇÃO E RECEBIMENTO DO BANCO"]);
});

test("painel mostra a última conferência da Ana embaixo de Água e energia", () => {
  const v = fs.readFileSync(path.join(RAIZ, "vendas.html"), "utf8");
  assert.match(v, /Última conferência da Ana/);
  assert.match(v, /DATA DA CONFERÊNCIA \(TRANSFERÊNCIA\)/);
});
