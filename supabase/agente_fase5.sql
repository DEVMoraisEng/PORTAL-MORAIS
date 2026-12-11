-- Agente de Projetos — aprender sozinho com trava (11/12/2026, pedido do dono).
-- Rodar UMA vez no SQL Editor do Supabase ORÇADO/REALIZADO, depois de agente_fase2.sql. Pode rodar de novo.
--
-- O que faz:
--   1. agente_feedback aceita o tipo 'parcial' (botão "Parcial": o que ficou bom / o que melhorar).
--   2. agente_proposta guarda em que obras a proposta apareceu (obras) e se foi aprovada sozinha (automatica).
--   3. agente_proposta_obra: anota a obra numa proposta pendente; quando a mesma proposta (com texto) aparece em
--      2 obras DIFERENTES, aprova sozinha (agente_decidir, por "robô (aprendeu sozinho)").
--   4. agente_desfazer: ADM/MASTER desfaz o que o robô aprovou sozinho — regra nova fica desativada; regra
--      editada volta ao texto da versão anterior. Tudo vai para o histórico.

begin;

alter table public.agente_feedback drop constraint if exists agente_feedback_tipo_check;
alter table public.agente_feedback add constraint agente_feedback_tipo_check
  check (tipo in ('errou','obsoleta','faltou','certo','parcial'));

alter table public.agente_proposta
  add column if not exists obras      text[]  not null default '{}',
  add column if not exists automatica boolean not null default false,
  add column if not exists desfeita   boolean not null default false,
  add column if not exists texto_antes text,      -- texto da regra antes de o robô mudar sozinho (para desfazer)
  add column if not exists status_antes text;

-- ---------------------------------------------------------------- agente_proposta_obra
create or replace function public.agente_proposta_obra(p_id bigint, p_obra text, p_minimo int default 2)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  pr agente_proposta%rowtype;
  v_obra text := nullif(lower(btrim(coalesce(p_obra, ''))), '');
  v_n int;
  r jsonb;
begin
  select * into pr from agente_proposta where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'PROPOSTA_NAO_EXISTE'); end if;
  if v_obra is not null and not (v_obra = any(pr.obras)) then
    update agente_proposta set obras = array_append(obras, v_obra) where id = p_id returning * into pr;
  end if;
  v_n := coalesce(array_length(pr.obras, 1), 0);
  if pr.situacao <> 'pendente' or v_n < greatest(coalesce(p_minimo, 2), 2)
     or pr.acao not in ('nova', 'editar') or nullif(btrim(coalesce(pr.texto_novo, '')), '') is null then
    return jsonb_build_object('ok', true, 'obras', v_n, 'aprovada', false);
  end if;
  if pr.acao = 'editar' then
    update agente_proposta p set texto_antes = g.texto, status_antes = g.status
      from agente_regra g where p.id = p_id and g.id = pr.regra_id;
  end if;
  r := agente_decidir(p_id, 'aprovar', null, null, null, null, 'robô (aprendeu sozinho: ' || v_n || ' obras)');
  if coalesce((r->>'ok')::boolean, false) then
    update agente_proposta set automatica = true where id = p_id;
  end if;
  return jsonb_build_object('ok', true, 'obras', v_n, 'aprovada', coalesce((r->>'ok')::boolean, false), 'regra', r->>'regra');
end;
$$;

-- ---------------------------------------------------------------- agente_desfazer
create or replace function public.agente_desfazer(p_id bigint, p_por text)
returns jsonb
language plpgsql
set search_path = public
as $$
declare
  pr agente_proposta%rowtype;
  rg agente_regra%rowtype;
begin
  select * into pr from agente_proposta where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'PROPOSTA_NAO_EXISTE'); end if;
  if not pr.automatica or pr.situacao <> 'aprovada' or pr.desfeita then
    return jsonb_build_object('ok', false, 'erro', 'NAO_DA_PARA_DESFAZER');
  end if;
  select * into rg from agente_regra where id = pr.regra_criada for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'REGRA_NAO_EXISTE'); end if;

  if pr.acao = 'nova' then
    update agente_regra set status = 'desativada', versao = versao + 1, alterada_em = now(), alterada_por = p_por
     where id = rg.id;
  else
    if pr.texto_antes is null then return jsonb_build_object('ok', false, 'erro', 'SEM_VERSAO_ANTERIOR'); end if;
    update agente_regra set texto = pr.texto_antes, status = coalesce(pr.status_antes, 'ativa'), versao = versao + 1,
           alterada_em = now(), alterada_por = p_por
     where id = rg.id;
  end if;
  insert into agente_regra_historico (regra_id, versao, texto, status, motivo, por)
  select id, versao, texto, status, 'desfeito o que o robô aprendeu sozinho (proposta ' || p_id || ')', p_por
    from agente_regra where id = rg.id;
  update agente_proposta set desfeita = true, motivo_recusa = 'desfeita por ' || coalesce(p_por, '?') where id = p_id;
  return jsonb_build_object('ok', true, 'regra', rg.id);
end;
$$;

revoke all on function public.agente_proposta_obra(bigint, text, int) from public, anon, authenticated;
revoke all on function public.agente_desfazer(bigint, text) from public, anon, authenticated;

commit;
