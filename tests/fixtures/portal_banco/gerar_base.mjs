// Gera as respostas de GET /api/base/<apelido> a partir das bases fictícias cruas, com o código de VERDADE do PORTAL-API:
//   espelho  = worker/src/simplificar.js pagina() (cópia JS do espelho/simplificar.py) + esquema() abaixo (idem ao Python)
//   banco    = migrations 0000, 0001, 0006 e 0010 num Postgres de verdade (PGlite) + o cadastro deste repositório
//              (supabase/portal_base_leitura.sql), com todas as linhas ligadas SÓ aqui (ativo = true)
//   Worker   = worker/src/base.js montarBase (2ª camada: piso + colunas_ocultas)
// Uso (depois de "python tests/fixtures/portal_banco/bases_ficticias.py"):
//   node tests/fixtures/portal_banco/gerar_base.mjs <clone do PORTAL-API> <PGLITE_DIR>
// Grava api_base.json ({apelido: resposta}) e documentos_api_base.json (a resposta de "documentos", formato antigo).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const RAIZ = path.resolve(AQUI, '..', '..', '..');
const [api, pgdir] = process.argv.slice(2);
if (!api || !pgdir) { console.error('uso: node gerar_base.mjs <PORTAL-API> <PGLITE_DIR>'); process.exit(2); }
const imp = (p) => import(pathToFileURL(p).href);
const { pagina } = await imp(path.join(api, 'worker', 'src', 'simplificar.js'));
const { montarBase } = await imp(path.join(api, 'worker', 'src', 'base.js'));
const { PGlite } = await imp(path.join(pgdir, 'node_modules', '@electric-sql', 'pglite', 'dist', 'index.js'));

// espelho/simplificar.py esquema(): nome -> {tipo, opcoes?} (opções na ordem do Notion), sem SENHA/PASSWORD
function esquema(schema) {
  const out = {};
  for (const [n, p] of Object.entries(schema || {})) {
    if (['senha', 'password'].includes(n.trim().toLowerCase())) continue;
    const t = p.type, item = { tipo: t };
    if (['select', 'status', 'multi_select'].includes(t)) item.opcoes = ((p[t] || {}).options || []).map((o) => o.name);
    out[n] = item;
  }
  return out;
}
const VARREDURA = { documentos_atv: '2026-12-10T12:00:00+00:00', pos_obra_atv: '2026-12-10T12:30:00.5+00:00' };

const { bases } = JSON.parse(fs.readFileSync(path.join(AQUI, 'bases_notion.json'), 'utf8'));
const db = new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role;');
for (const m of ['0000_controle.sql', '0001_notion_espelho.sql', '0006_base_leitura.sql', '0012_base_esquema.sql'])
  await db.exec(fs.readFileSync(path.join(api, 'supabase', 'migrations', m), 'utf8'));
for (const [apelido, b] of Object.entries(bases)) {
  await db.query('insert into notion.base (id, titulo, esquema, ultima_varredura) values ($1, $2, $3, $4)',
    [b.id, b.titulo, JSON.stringify(esquema(b.schema)), VARREDURA[apelido] || '2026-12-10T13:04:05.123456+00:00']);
  for (const p of b.paginas)
    await db.query('insert into notion.pagina (id, base_id, props, criado_em, editado_em, arquivada) values ($1,$2,$3,$4,$5,$6)',
      [p.id.replace(/-/g, ''), b.id, JSON.stringify(pagina(p)), p.created_time, p.last_edited_time, !!(p.archived || p.in_trash)]);
}
await db.exec(fs.readFileSync(path.join(RAIZ, 'supabase', 'portal_base_leitura.sql'), 'utf8'));
await db.exec('update portal_api.base_leitura set ativo = true');      // só no gerador: lá elas entram inativas
const linhas = (await db.query('select apelido, colunas_ocultas from portal_api.base_leitura order by apelido')).rows;
const saida = {};
for (const { apelido, colunas_ocultas } of linhas) {
  const d = (await db.query('select public.portal_base_dados($1) as d', [apelido])).rows[0].d;
  saida[apelido] = montarBase(apelido, d, colunas_ocultas);
}
const origem = 'Gerado por gerar_base.mjs de bases_notion.json com o código do PORTAL-API (simplificar.js, migrations 0006+0012, '
  + 'base.js montarBase) e o cadastro supabase/portal_base_leitura.sql. Não editar à mão.';
fs.writeFileSync(path.join(AQUI, 'api_base.json'), JSON.stringify({ _origem: origem, respostas: saida }, null, 1) + '\n');
fs.writeFileSync(path.join(AQUI, 'documentos_api_base.json'), JSON.stringify({ _origem: origem, resposta: saida.documentos }, null, 1) + '\n');
console.log('ok:', Object.keys(saida).join(', '));
