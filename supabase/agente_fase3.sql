-- Agente de Projetos — FASE 3 (10/12/2026): a análise do Analista roda no SERVIDOR.
-- A página manda o PDF (pelo Apps Script) para o depósito privado "agente-projetos" e cria uma linha em
-- agente_tarefa (modo 'analisar', situação 'na fila'). O servidor (servidor/agente_morais) pega uma por vez pela
-- função agente_pegar, grava o andamento em "progresso" e, no fim, o laudo em "resultado".
-- Rodar uma vez no SQL Editor do Supabase (pode rodar de novo: não duplica nada).

alter table public.agente_tarefa add column if not exists progresso text;
alter table public.agente_tarefa add column if not exists atualizado_em timestamptz;

-- depósito privado dos PDFs mandados para análise (só a service key lê e grava)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agente-projetos', 'agente-projetos', false, 52428800, array['application/pdf'])
on conflict (id) do nothing;

-- Entrega a tarefa mais antiga NA FILA do modo pedido e já a marca como RODANDO (duas cópias do servidor nunca
-- pegam a mesma: for update skip locked).
create or replace function public.agente_pegar(p_modo text)
returns setof public.agente_tarefa
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  select id into v_id from public.agente_tarefa
   where situacao = 'na fila' and modo = p_modo
   order by pedido_em
   for update skip locked
   limit 1;
  if v_id is null then
    return;
  end if;
  return query
    update public.agente_tarefa
       set situacao = 'rodando', iniciado_em = now(), atualizado_em = now(), progresso = 'o servidor pegou a análise'
     where id = v_id
    returning *;
end;
$$;

revoke all on function public.agente_pegar(text) from public, anon, authenticated;
grant execute on function public.agente_pegar(text) to service_role;
