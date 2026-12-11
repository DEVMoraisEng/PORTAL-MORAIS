-- Cadastro em portal_api.base_leitura (PORTAL-API, migration 0006) das bases que o app.js lê por GET /api/base/<apelido>
-- quando a chave da tela manda (GET /api/portal/<tela>/modo, PORTAL-API migration 0009). NÃO APLICADO.
-- Rodar no SQL Editor do Supabase do portal-api, DEPOIS das migrations 0006, 0009 e 0010 (a 0010 traz o esquema, o
-- resumo das colunas escondidas e os títulos de relation, sem os quais os conversores recusam e a tela lê o dist/).
--
-- Tudo entra INATIVO (ativo = false): a rota continua respondendo 404 até alguém conferir as colunas e ligar, uma a uma:
--   update portal_api.base_leitura set ativo = true where apelido = 'documentos';
-- E só então a tela pode ir para teste:
--   update portal_api.portal_tela set modo = 'teste', alterado_em = now() where tela = 'vendas';
--
-- Colunas que nunca saem, em três camadas: colunas_ocultas abaixo; o piso do SQL e do Worker (SENHA + sensíveis de
-- vendas: CPF, CNPJ, CLIENTE, TELEFONE...); e o próprio conversor do app.js, que só monta o formato do dist/.
-- Das escondidas sai só o NOME, o TIPO e, por página, "tem valor?" (lista = quantos) — o mesmo que o dist/ já publica
-- ("sensivel": true / "sens"); SENHA nem isso. Anexos (tipo files) ficam ocultos onde o dist/ também os oculta
-- (OCULTAR_ANEXOS do fetch_*.py); no Pós Obra o dist/ publica o NOME do anexo, então lá eles não entram na lista
-- (a URL de arquivo hospedado o espelho já não guarda). Os nomes saem do esquema da base no espelho, na hora do insert.
-- Reaplicar não mexe numa linha já cadastrada (on conflict do nothing).
--
-- Arquivo do dist/ (tela que lê)                  -> rota(s)                                          acesso
--   documentos.json (vendas.html)                 -> /api/base/documentos                             VENDAS
--   schema.json (ligacoes.html)                   -> /api/base/vendas (só o esquema é usado)          VENDAS
--   mapa_vendas.json (vendas.html)                -> /api/vendas/dados (0005) + /api/base/tipos_casa  VENDAS
--   ligacoes.json (ligacoes, index, obras)        -> /api/base/ligacoes                               LIGAÇÕES
--   docs.json (documentos, index, atividades)     -> /api/base/docs + /api/base/docs_atv              DOCUMENTOS
--   pos_obra.json e pos_obra/<id>.json (pos-obra) -> /api/base/pos_obra + /api/base/pos_obra_atv      PÓS OBRA
--   portal.json (index.html)                     -> /api/vendas/dados + /api/base/documentos + /api/base/metas  VENDAS
--   vendas.json -> /api/vendas/dados (0005, não usa base_leitura). Quem não tem o acesso da linha recebe 403 e lê o dist/.
-- Fora (sem conversor): data_vendas.json (lido direto pelo vendas.html e casas-vendidas.html), obras*.json, analise_dados.json e os do ERP/robôs (ver app.js).

-- DOCUMENTOS OBRAS para o documentos.json do vendas.html
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'documentos',
       '32fc5ab532d380a0900dd7f4bfc619bd',          -- DOCUMENTOS OBRAS (ID_DOCUMENTOS_PADRAO do fetch_vendas.py)
       'VENDAS',                                    -- a tela que lê é o vendas.html (podeAcessar "VENDAS")
       array['SENHA', 'CPF/CNPJ', 'CPF/CNPJ-AUTO']
         || coalesce(array(select e.key from notion.base b, jsonb_each(b.esquema) e
                           where b.id = '32fc5ab532d380a0900dd7f4bfc619bd'
                             and coalesce(e.value->>'tipo', e.value #>> '{}') = 'files'
                           order by e.key), '{}'),
       false
on conflict (apelido) do nothing;

-- a mesma base para o docs.json da documentos.html (acesso DOCUMENTOS); fetch_documentos.py esconde CPF/CNPJ/RG e anexos
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'docs',
       '32fc5ab532d380a0900dd7f4bfc619bd',          -- BASE DE DADOS DOCUMENTOS (ID_DOCS_PADRAO do fetch_documentos.py)
       'DOCUMENTOS',
       array['SENHA', 'CPF/CNPJ', 'CPF/CNPJ-AUTO']
         || coalesce(array(select e.key from notion.base b, jsonb_each(b.esquema) e
                           where b.id = '32fc5ab532d380a0900dd7f4bfc619bd'
                             and coalesce(e.value->>'tipo', e.value #>> '{}') = 'files'
                           order by e.key), '{}'),
       false
on conflict (apelido) do nothing;

-- ATIVIDADES CONTROLE DE DOCUMENTAÇÕES (docs.json: atividades em aberto + schemaAtv)
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'docs_atv',
       '330c5ab532d38009b6c2d5d6b77b6926',          -- ID_ATV_PADRAO do fetch_documentos.py
       'DOCUMENTOS',
       array['SENHA']
         || coalesce(array(select e.key from notion.base b, jsonb_each(b.esquema) e
                           where b.id = '330c5ab532d38009b6c2d5d6b77b6926'
                             and coalesce(e.value->>'tipo', e.value #>> '{}') = 'files'
                           order by e.key), '{}'),
       false
on conflict (apelido) do nothing;

-- VENDAS para o schema.json (o conversor só usa esquema + ocultas; os valores já saem por /api/vendas/dados)
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'vendas',
       '33cc5ab532d38047ae3aee8b87ac1f4d',          -- ID_VENDAS_PADRAO do fetch_vendas.py
       'VENDAS',
       array['SENHA']
         || coalesce(array(select e.key from notion.base b, jsonb_each(b.esquema) e
                           where b.id = '33cc5ab532d38047ae3aee8b87ac1f4d'
                             and coalesce(e.value->>'tipo', e.value #>> '{}') = 'files'
                           order by e.key), '{}'),
       false
on conflict (apelido) do nothing;

-- LIGAÇÕES DE ÁGUA E ENERGIA (ligacoes.json)
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'ligacoes',
       '313c5ab532d3801e974ced0bb656c9d5',          -- ID_LIGACOES_PADRAO do fetch_vendas.py
       'LIGAÇÕES',
       array['SENHA']
         || coalesce(array(select e.key from notion.base b, jsonb_each(b.esquema) e
                           where b.id = '313c5ab532d3801e974ced0bb656c9d5'
                             and coalesce(e.value->>'tipo', e.value #>> '{}') = 'files'
                           order by e.key), '{}'),
       false
on conflict (apelido) do nothing;

-- PÓS OBRA (uma linha por obra/casa); CLIENTES e TELEFONE já caem no piso
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'pos_obra', '3c9c5ab532d380a0b78bdb2f421bc9f5', 'PÓS OBRA', array['SENHA'], false   -- ID_POS_OBRA_PADRAO
on conflict (apelido) do nothing;

-- ATIVIDADES PÓS OBRA (chamados)
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'pos_obra_atv', '3c9c5ab532d3800f8261fdab1e4ff621', 'PÓS OBRA', array['SENHA'], false   -- ID_ATIVIDADES_PADRAO
on conflict (apelido) do nothing;

-- TIPOS DE CASA (MAPA DE VENDAS): o id não é fixo no código (o fetch_vendas.py acha pela busca do título). Sem a base no
-- espelho, nada é inserido.
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'tipos_casa', b.id, 'VENDAS',
       array['SENHA']
         || coalesce(array(select e.key from jsonb_each(b.esquema) e
                           where coalesce(e.value->>'tipo', e.value #>> '{}') = 'files' order by e.key), '{}'),
       false
from notion.base b
where upper(btrim(b.titulo)) = 'TIPOS DE CASA (MAPA DE VENDAS)'
order by b.visto_em desc
limit 1
on conflict (apelido) do nothing;

-- METAS (portal.json do index.html: ANO e META DE CASAS). Mesma base do CONFIG.DB.METAS do Code.gs.
insert into portal_api.base_leitura (apelido, base_id, acesso, colunas_ocultas, ativo)
select 'metas', '358c5ab532d3804fbcbfebc3656b1220', 'VENDAS', array['SENHA'], false   -- ID_METAS_PADRAO do fetch_vendas.py
on conflict (apelido) do nothing;

-- Conferência antes de ligar (o que vai ficar escondido e o que vai sair):
--   select apelido, base_id, acesso, ativo, colunas_ocultas from portal_api.base_leitura order by apelido;
--   select e.key, coalesce(e.value->>'tipo', e.value #>> '{}') as tipo
--   from notion.base b, jsonb_each(b.esquema) e where b.id = '<base_id>' order by 1;
