-- Cadastro em portal_api.base_leitura (PORTAL-API, migration 0006) das bases que o app.js lê por GET /api/base/<apelido>
-- quando a chave da tela manda (GET /api/portal/<tela>/modo, PORTAL-API migration 0009). NÃO APLICADO.
-- Rodar no SQL Editor do Supabase do portal-api, DEPOIS das migrations 0006 e 0009.
--
-- Entra INATIVO (ativo = false): a rota continua respondendo 404 até alguém conferir as colunas e ligar:
--   update portal_api.base_leitura set ativo = true where apelido = 'documentos';
-- E só então a tela pode ir para teste:
--   update portal_api.portal_tela set modo = 'teste', alterado_em = now() where tela = 'vendas';
--
-- Colunas que nunca saem, em três camadas: colunas_ocultas abaixo; o piso do SQL e do Worker (SENHA + sensíveis de
-- vendas: CPF, CNPJ, CLIENTE, TELEFONE...); e o próprio conversor do app.js, que só usa as colunas do documentos.json.
-- Anexos (tipo files) ficam ocultos como no dist/ (OCULTAR_ANEXOS do fetch_*.py): os nomes saem do esquema da base
-- no espelho, na hora do insert. Reaplicar não mexe numa linha já cadastrada (on conflict do nothing).
--
-- Bases das telas, e por que só uma está aqui:
--   documentos.json (vendas.html)            -> DOCUMENTOS OBRAS por /api/base/documentos       (este arquivo)
--   vendas.json (vendas.html, ligacoes.html) -> VENDAS por /api/vendas/dados (migration 0005)   (não usa base_leitura)
--   demais dist/*.json: ainda sem conversor no app.js (precisam do esquema com opções, de títulos de relation ou de
--   fontes fora do Notion), então nenhuma base delas é cadastrada.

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

-- Conferência antes de ligar (o que vai ficar escondido e o que vai sair):
--   select apelido, ativo, colunas_ocultas from portal_api.base_leitura where apelido = 'documentos';
--   select e.key, coalesce(e.value->>'tipo', e.value #>> '{}') as tipo
--   from notion.base b, jsonb_each(b.esquema) e where b.id = '32fc5ab532d380a0900dd7f4bfc619bd' order by 1;
