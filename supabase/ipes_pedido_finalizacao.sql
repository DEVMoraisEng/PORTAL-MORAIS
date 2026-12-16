-- =====================================================================================================
-- PEDIDO DE FINALIZAÇÃO (16/12/2026, decisão do Felipe)        Supabase ORÇADO/REALIZADO, esquema public
-- -----------------------------------------------------------------------------------------------------
-- * O corretor (link da imobiliária) pode "Finalizar", mas isso vira um PEDIDO: o lead continua aberto,
--   aparece na aba "Pedidos de finalização" e não fica vermelho nem entra na cobrança das 9h.
-- * Só o link da Morais (ve_tudo) finaliza de fato (confirma o pedido ou finaliza direto), devolve o pedido
--   ao corretor (com o porquê) e reabre lead finalizado.
-- * O porquê (observação) é obrigatório sempre, em qualquer motivo.
-- * Retorno "Fechou" / "Desistiu" (painel ou #diário) também vira pedido (motivo comprou / desistiu).
-- Reaplicar é seguro. Já incluído em ipes_painel.sql.
-- =====================================================================================================

alter table public.ipes_lead
  add column if not exists pedido_fim    boolean not null default false,
  add column if not exists pedido_motivo text,
  add column if not exists pedido_obs    text,
  add column if not exists pedido_em     timestamptz,
  add column if not exists pedido_por    text;

alter table public.ipes_historico drop constraint if exists ipes_historico_tipo_check;
alter table public.ipes_historico add constraint ipes_historico_tipo_check
  check (tipo in ('retorno', 'troca_atendente', 'finalizado', 'reaberto', 'pedido_finalizacao', 'pedido_devolvido'));

-- JSON do lead: pedido pendente não conta como atrasado
create or replace function public.ipes__lead_json(l public.ipes_lead) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(l) - 'atualizado_em' || jsonb_build_object(
    'atrasado', not l.finalizado and not l.pedido_fim and coalesce(l.ultimo_retorno_em, l.criado_em) < now() - interval '24 hours',
    'historico', coalesce((select jsonb_agg(jsonb_build_object('em', h.em, 'tipo', h.tipo, 'quem', h.pessoa_nome,
                                    'status', h.status, 'texto', h.texto, 'origem', h.origem) order by h.em desc)
                           from public.ipes_historico h where h.lead_codigo = l.codigo), '[]'::jsonb))
$$;

-- registra o pedido de finalização (fechado: só as funções abaixo chamam)
create or replace function public.ipes__pede_fim(l public.ipes_lead, q public.ipes_equipe, p_motivo text, p_obs text, p_origem text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if l.finalizado or l.pedido_fim then return; end if;
  update public.ipes_lead set pedido_fim = true, pedido_motivo = p_motivo,
         pedido_obs = nullif(left(btrim(coalesce(p_obs, '')), 1000), ''), pedido_em = now(), pedido_por = q.nome,
         atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'pedido_finalizacao', q.id, q.nome, p_motivo, nullif(left(btrim(coalesce(p_obs, '')), 1000), ''), p_origem);
end $$;
revoke all on function public.ipes__pede_fim(public.ipes_lead, public.ipes_equipe, text, text, text) from public, anon, authenticated;

-- retorno "Fechou" / "Desistiu" (painel ou #diário) vira PEDIDO de finalização
create or replace function public.ipes__fecha_pelo_status(l public.ipes_lead, q public.ipes_equipe, p_status text, p_texto text, p_origem text)
returns void language plpgsql security definer set search_path = public as $$
declare m text;
begin
  m := case when coalesce(p_status, '') ~* 'fech' then 'comprou' when coalesce(p_status, '') ~* 'desist' then 'desistiu' else null end;
  if m is null then return; end if;
  perform public.ipes__pede_fim(l, q, m, p_texto, p_origem);
end $$;
revoke all on function public.ipes__fecha_pelo_status(public.ipes_lead, public.ipes_equipe, text, text, text) from public, anon, authenticated;

-- Finalizar: imobiliária → pedido; Morais → finaliza de fato (e limpa o pedido). Porquê obrigatório sempre.
create or replace function public.ipes_finalizar_lead(p_codigo text, p_lead text, p_motivo text, p_obs text, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe; ob text;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if l.finalizado then raise exception 'LEAD_FINALIZADO'; end if;
  if p_motivo is null or p_motivo not in ('comprou', 'comprou com outra empresa', 'desistiu', 'sem contato', 'duplicado',
                                          'outro', 'marcou visita', 'vai pensar') then raise exception 'MOTIVO_INVALIDO'; end if;
  ob := left(btrim(coalesce(p_obs, '')), 1000);
  if length(ob) < 2 then raise exception 'OBS_OBRIGATORIA'; end if;
  if not i.ve_tudo then
    if l.pedido_fim then raise exception 'PEDIDO_JA_FEITO'; end if;
    perform public.ipes__pede_fim(l, q, p_motivo, ob, 'painel');
    return jsonb_build_object('ok', true, 'pedido', true);
  end if;
  update public.ipes_lead set finalizado = true, finalizado_em = now(), motivo_final = p_motivo, motivo_obs = ob,
         pedido_fim = false, atualizado_em = now()
   where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'finalizado', q.id, q.nome, p_motivo, ob, 'painel');
  return jsonb_build_object('ok', true, 'pedido', false);
end $$;

-- Morais devolve o pedido ao corretor: o lead segue aberto e a contagem de 24 h recomeça
create or replace function public.ipes_devolver_pedido(p_codigo text, p_lead text, p_obs text, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe; ob text;
begin
  i := public.ipes__imob(p_codigo);
  if not i.ve_tudo then raise exception 'SO_MORAIS'; end if;
  l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if l.finalizado then raise exception 'LEAD_FINALIZADO'; end if;
  if not l.pedido_fim then raise exception 'SEM_PEDIDO'; end if;
  ob := left(btrim(coalesce(p_obs, '')), 1000);
  if length(ob) < 2 then raise exception 'OBS_OBRIGATORIA'; end if;
  update public.ipes_lead set pedido_fim = false, ultimo_retorno_em = now(), atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'pedido_devolvido', q.id, q.nome, l.pedido_motivo, ob, 'painel');
  return jsonb_build_object('ok', true);
end $$;

-- Reabrir: só a Morais
create or replace function public.ipes_reabrir_lead(p_codigo text, p_lead text, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe;
begin
  i := public.ipes__imob(p_codigo);
  if not i.ve_tudo then raise exception 'SO_MORAIS'; end if;
  l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if not l.finalizado then raise exception 'LEAD_ABERTO'; end if;
  update public.ipes_lead set finalizado = false, finalizado_em = null, motivo_final = null, motivo_obs = null,
         pedido_fim = false, ultimo_retorno_em = now(), atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, texto, origem)
  values (l.codigo, 'reaberto', q.id, q.nome, 'Lead reaberto', 'painel');
  return jsonb_build_object('ok', true);
end $$;

-- cobrança das 9h: pedido pendente não é cobrado
create or replace function public.ipes_studio_cobranca(p_segredo text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ipes__studio(p_segredo);
  with atrasados as (
    select l.*, round(extract(epoch from now() - coalesce(l.ultimo_retorno_em, l.criado_em)) / 3600)::int as horas
    from public.ipes_lead l
    where not l.finalizado and not l.pedido_fim and not l.teste
      and coalesce(l.ultimo_retorno_em, l.criado_em) < now() - interval '24 hours'
  ), alvo as (
    select gestor_id as pessoa_id, codigo, cliente_nome, horas from atrasados where gestor_id is not null
    union
    select atendente_id, codigo, cliente_nome, horas from atrasados where atendente_id is not null
  )
  select coalesce(jsonb_agg(jsonb_build_object('nome', e.nome, 'whatsapp', e.whatsapp, 'papel', e.papel,
                                               'leads', t.leads, 'quantos', t.n) order by e.nome), '[]'::jsonb) into r
  from (select pessoa_id, count(*) as n,
               jsonb_agg(jsonb_build_object('codigo', codigo, 'cliente', coalesce(cliente_nome, 'sem nome'), 'horas', horas)
                         order by horas desc) as leads
        from alvo group by pessoa_id) t
  join public.ipes_equipe e on e.id = t.pessoa_id and e.ativo;
  return jsonb_build_object('pessoas', r);
end $$;

revoke all on function public.ipes_devolver_pedido(text, text, text, bigint) from public, authenticated;
grant execute on function public.ipes_devolver_pedido(text, text, text, bigint) to anon;
