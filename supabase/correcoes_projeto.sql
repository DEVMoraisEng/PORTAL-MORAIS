-- =====================================================================
-- correcoes_projeto · PORTAL-MORAIS — 30/11/2026
-- CORREÇÕES DE PROJETO (correcoes-projeto.html, grupo AUTOMAÇÕES): a equipe anexa
-- o despacho da prefeitura, o robô do SERVIDOR (servidor/robo_correcoes.py, depois
-- das 22h) abre o Revit, corrige, exporta o PDF e devolve PDF + relatório aqui e
-- por e-mail.
-- Rodar UMA vez no SQL Editor do projeto Supabase ORÇADO/REALIZADO (o mesmo do
-- orc_previas e do diario_curso).
-- Quem lê e grava: o Apps Script do portal (apps-script/CorrecoesProjeto.gs, projeto
-- PORTAL-LEITURA) e o robô do servidor, os dois com a service key. RLS ligado e SEM
-- política: o navegador não acessa nada direto, nem a tabela nem os arquivos.
-- =====================================================================

create table if not exists public.correcoes_projeto (
  id            uuid primary key default gen_random_uuid(),
  obra_id       text not null,                  -- id da obra na (EMP) Projeto 2.0, sem traços
  obra          text not null,                  -- título da obra (ex.: TB 19 QD 50 LT 09)
  cidade        text,
  prefeitura    text not null check (prefeitura in ('SC','GYN')),
  obs           text not null default '',       -- observações de quem pediu (o robô lê junto com o despacho)
  pasta         text not null default '',       -- opcional: pasta do projeto, quando o robô não acha sozinho
  anexos        jsonb not null default '[]',    -- [{nome, caminho, tipo, bytes}] no bucket correcoes-projeto
  situacao      text not null default 'NA FILA'
                check (situacao in ('NA FILA','RODANDO','FEITO','PARCIAL','ERRO','CANCELADO','CONFERIDO')),
  pedido_por    text not null,                  -- login do portal
  pedido_nome   text,
  pedido_em     timestamptz not null default now(),
  iniciado_em   timestamptz,
  concluido_em  timestamptz,
  tentativas    integer not null default 0,
  resultado     jsonb,                          -- {resumo, itens:[...], arquivos:[{nome, caminho, tipo}], avisos:[...]}
  historico     jsonb not null default '[]'     -- [{acao, por, em}] (enviou, cancelou, refazer)
);
create index if not exists correcoes_projeto_situacao on public.correcoes_projeto (situacao, pedido_em);
create index if not exists correcoes_projeto_obra on public.correcoes_projeto (obra_id, pedido_em desc);
alter table public.correcoes_projeto enable row level security;

-- Bucket PRIVADO: <id>/entrada/... (despacho, escritura) e <id>/saida/... (PDF corrigido, relatório, imagens).
insert into storage.buckets (id, name, public, file_size_limit)
values ('correcoes-projeto', 'correcoes-projeto', false, 52428800)
on conflict (id) do nothing;
