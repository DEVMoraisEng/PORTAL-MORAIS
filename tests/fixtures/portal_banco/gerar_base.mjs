// Uso: node tests/fixtures/portal_banco/gerar_base.mjs <clone do PORTAL-API> documentos_notion.json documentos_api_base.json
// Gera a resposta de GET /api/base/documentos a partir do fixture cru, com o código do PORTAL-API (main bb07b68):
// simplificar.pagina (o que o espelho guarda) + montarBase (o que o Worker devolve; piso = o mesmo do SQL 0006).
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
const [api, entrada, saida] = process.argv.slice(2);
const { pagina } = await import(pathToFileURL(api + '/worker/src/simplificar.js').href);
const { montarBase } = await import(pathToFileURL(api + '/worker/src/base.js').href);
const cru = JSON.parse(fs.readFileSync(entrada, 'utf8'));
const espelho = { ultima_varredura: '2026-12-10T13:04:05.123456+00:00',
  paginas: cru.paginas.map((p) => ({ id: p.id.replace(/-/g, ''), editado_em: p.last_edited_time, props: pagina(p) })) };
const r = montarBase('documentos', espelho, []);
fs.writeFileSync(saida, JSON.stringify({ _origem: 'Resposta de GET /api/base/documentos gerada de documentos_notion.json pelo código do PORTAL-API (main bb07b68): worker/src/simplificar.js (espelho) + worker/src/base.js montarBase (piso igual ao SQL 0006). Não editar à mão.', resposta: r }, null, 1));
