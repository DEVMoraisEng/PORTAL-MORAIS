-- =====================================================================
-- escritorio_resolvidos · PORTAL-MORAIS — 30/11/2026
-- Botão "Resolvido" nas pendências da água e energia do Escritório de Robôs (pedido da Paula).
-- Rodar UMA vez no SQL Editor do projeto Supabase ORÇADO/REALIZADO (o mesmo do bucket "analise").
--
-- Quem escreve: o Apps Script do portal (EscritorioRobos.gs, ações escritorioResolver / escritorioReabrir),
--   só para ADM/MASTER, com a service key.
-- Quem lê: o Apps Script (escritorioBoot) e o servidor (escritorio_robos.baixar_marcas), que grava
--   _central\escritorio-resolvidos.json para o robô da água montar o relatório.
-- Nenhuma política de RLS: só a service key (servidor e Apps Script) lê e grava.
-- =====================================================================
create table if not exists public.escritorio_resolvidos (
  id         text primary key,                 -- tipo|CONC|chave|AAAA-MM (o id da pendência)
  tipo       text,
  casa       text,
  por        text not null,                    -- usuário do portal que marcou
  em         timestamptz not null default now(),
  voltar_em  date,                             -- opcional: volta a aparecer nesta data
  nota       text
);

alter table public.escritorio_resolvidos enable row level security;
