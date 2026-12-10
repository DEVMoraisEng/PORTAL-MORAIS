-- =====================================================================
-- agente_conhecimento · PORTAL-MORAIS — 10/12/2026
-- AGENTE DE PROJETOS, fase 1: base de conhecimento (regras por prefeitura,
-- histórico, normas, precedentes, feedback, propostas) e a fila/registro de
-- tarefas do agente (agente_tarefa: cada laudo fica gravado com modelo e custo,
-- para o teste A/B Opus 5.5 x Sonnet 5.5).
-- Rodar UMA vez no SQL Editor do projeto Supabase ORÇADO/REALIZADO (o mesmo do
-- correcoes_projeto). Depois rodar supabase/agente_regras_iniciais.sql.
-- Todas as tabelas têm o prefixo agente_ para não colidir com outras do projeto.
-- Quem lê e grava: o Apps Script (apps-script/AnalistaProjetos.gs) e o servidor,
-- com a service key. RLS ligado e SEM política: o navegador não acessa direto.
-- Não mexe nas tabelas da aba Correções.
-- =====================================================================

-- Prefeituras: GYN (Goiânia), SC (Senador Canedo), EXE (executivo, conferência interna)
create table if not exists public.agente_prefeitura (
  codigo text primary key,
  nome   text not null,
  leis   text
);

-- Regras: o que o agente confere. Nunca se apaga: desativa.
create table if not exists public.agente_regra (
  id           text primary key,              -- ex.: G-CAR-1, C-IMP-3, E-FOS-1
  prefeitura   text not null references public.agente_prefeitura(codigo),
  grupo        text,                          -- Carimbo, Implantação e áreas, ...
  texto        text not null,
  recorrencia  int  not null default 1,       -- 1 pontual, 2 média, 3 alta (como hoje)
  vezes_vista  int  not null default 0,       -- quantos pareceres pediram isso
  norma_ref    text,                          -- ex.: "LC 364/2023 art. 87"
  status       text not null default 'ativa' check (status in ('ativa','desativada')),
  versao       int  not null default 1,
  criada_em    timestamptz not null default now(),
  alterada_em  timestamptz not null default now(),
  alterada_por text
);

-- Histórico de cada versão de regra (para ver quem mudou e voltar atrás)
create table if not exists public.agente_regra_historico (
  id         bigserial primary key,
  regra_id   text not null references public.agente_regra(id),
  versao     int  not null,
  texto      text not null,
  status     text not null,
  motivo     text,
  por        text,
  em         timestamptz not null default now()
);

-- Normas: PDM, código de obras, decretos. O PDF fica no Storage do Supabase.
create table if not exists public.agente_norma (
  id            bigserial primary key,
  prefeitura    text references public.agente_prefeitura(codigo),   -- null = federal/ABNT
  titulo        text not null,                         -- ex.: "LC 364/2023 – Código de Obras de Goiânia"
  vigente_desde date,
  revogada_em   date,
  arquivo_path  text not null,                         -- caminho no Storage
  anthropic_file_id text,                              -- id na Files API do Claude, para não reenviar o PDF
  enviada_por   text,
  enviada_em    timestamptz not null default now()
);

-- Precedentes: cada item de parecer que a prefeitura já devolveu
create table if not exists public.agente_precedente (
  id          bigserial primary key,
  prefeitura  text not null references public.agente_prefeitura(codigo),
  obra        text,
  pedido_id   text,                 -- id do pedido da aba Correções, se veio de lá
  data_parecer date,
  texto       text not null,        -- frase fiel ao parecer
  tipo        text check (tipo in ('projeto','documento')),
  regra_id    text references public.agente_regra(id),   -- a que regra o agente ligou (pode ser null)
  criado_em   timestamptz not null default now()
);

-- Feedback da equipe sobre um item de laudo ou relatório
create table if not exists public.agente_feedback (
  id          bigserial primary key,
  origem      text not null check (origem in ('analista','correcao')),
  referencia  text,                 -- id do laudo ou do pedido
  tarefa_id   uuid,                 -- agente_tarefa.id, para o teste A/B saber qual modelo foi avaliado
  regra_id    text references public.agente_regra(id),
  tipo        text not null check (tipo in ('errou','obsoleta','faltou','certo')),
  explicacao  text,
  por         text not null,
  em          timestamptz not null default now(),
  tratado     boolean not null default false
);

-- Propostas do agente: nada muda na base sem passar por aqui
create table if not exists public.agente_proposta (
  id           bigserial primary key,
  acao         text not null check (acao in ('nova','editar','desativar','reativar')),
  regra_id     text references public.agente_regra(id),     -- null quando é nova
  prefeitura   text not null references public.agente_prefeitura(codigo),
  texto_novo   text,
  justificativa text not null,
  origem_tipo  text not null check (origem_tipo in ('parecer','feedback','norma')),
  origem_ref   text,                          -- precedente.id, feedback.id ou norma.id
  situacao     text not null default 'pendente' check (situacao in ('pendente','aprovada','recusada')),
  decidida_por text,
  decidida_em  timestamptz,
  motivo_recusa text,
  criada_em    timestamptz not null default now()
);

-- Fila de tarefas do agente (portal -> Apps Script -> aqui -> servidor)
create table if not exists public.agente_tarefa (
  id          uuid primary key default gen_random_uuid(),
  modo        text not null check (modo in ('analisar','corrigir','aprender')),
  entrada     jsonb not null,
  situacao    text not null default 'na fila' check (situacao in ('na fila','rodando','feito','erro','cancelado')),
  resultado   jsonb,
  modelo      text,                          -- teste A/B: claude-opus-5-5 ou claude-sonnet-5-5 (sorteado)
  esforco     text,                          -- effort usado (low/medium/high)
  custo_usd   numeric(8,4),                  -- soma do usage da API, para acompanhar gasto
  segundos    int,                           -- tempo total da tarefa
  pedido_por  text,
  pedido_em   timestamptz not null default now(),
  iniciado_em timestamptz,
  concluido_em timestamptz
);

create index if not exists agente_regra_pref_status on public.agente_regra(prefeitura, status);
create index if not exists agente_precedente_pref on public.agente_precedente(prefeitura);
create index if not exists agente_proposta_situacao on public.agente_proposta(situacao);
create index if not exists agente_tarefa_fila on public.agente_tarefa(situacao, modo, pedido_em);

-- RLS ligado, sem política (só a service key passa)
alter table public.agente_prefeitura enable row level security;
alter table public.agente_regra enable row level security;
alter table public.agente_regra_historico enable row level security;
alter table public.agente_norma enable row level security;
alter table public.agente_precedente enable row level security;
alter table public.agente_feedback enable row level security;
alter table public.agente_proposta enable row level security;
alter table public.agente_tarefa enable row level security;
