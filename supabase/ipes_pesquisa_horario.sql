-- =====================================================================================================
-- Ipês — pesquisa do cliente: as 3 h contam só a partir do horário comercial (8h às 18h, Brasília).
-- Supabase ORÇADO/REALIZADO, esquema public. Reaplicar é seguro. (16/12/2026, pedido do Felipe)
-- -----------------------------------------------------------------------------------------------------
-- * Lead chegou ao corretor entre 8h e 18h: conta 3 h a partir da chegada.
-- * Chegou depois das 18h: conta a partir das 8h do dia seguinte (pesquisa ~11h).
-- * Chegou antes das 8h: conta a partir das 8h do mesmo dia.
-- =====================================================================================================

-- início da contagem das 3 h
create or replace function public.ipes__inicio_comercial(p_ts timestamptz)
returns timestamptz language sql immutable set search_path = public as $$
  select case
    when (p_ts at time zone 'America/Sao_Paulo')::time >= time '08:00'
     and (p_ts at time zone 'America/Sao_Paulo')::time <  time '18:00' then p_ts
    when (p_ts at time zone 'America/Sao_Paulo')::time < time '08:00'
      then (((p_ts at time zone 'America/Sao_Paulo')::date) + time '08:00') at time zone 'America/Sao_Paulo'
    else (((p_ts at time zone 'America/Sao_Paulo')::date + 1) + time '08:00') at time zone 'America/Sao_Paulo'
  end
$$;
revoke all on function public.ipes__inicio_comercial(timestamptz) from public, anon, authenticated;

-- lista de quem recebe a pesquisa agora (e já marca como enviada, para não repetir)
create or replace function public.ipes_studio_pesquisa_lista(p_segredo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ipes__studio(p_segredo);
  with alvo as (
    update public.ipes_lead l set pesq_enviada_em = now()
     where l.pesq_enviada_em is null and not l.teste and not l.finalizado
       and public.ipes__inicio_comercial(l.criado_em) <= now() - interval '3 hours'
       and l.criado_em >= now() - interval '3 days'
       and public.ipes__tel(l.cliente_telefone) ~ '^55[0-9]{10,11}$'
    returning l.codigo, l.cliente_nome, l.cliente_telefone
  )
  select coalesce(jsonb_agg(jsonb_build_object('phone', public.ipes__tel(cliente_telefone), 'codigo', codigo,
           'nome', coalesce(nullif(split_part(btrim(cliente_nome), ' ', 1), ''), 'tudo bem')) order by codigo), '[]'::jsonb)
    into r from alvo;
  return jsonb_build_object('lista', r, 'quantos', jsonb_array_length(r));
end $$;

revoke all on function public.ipes_studio_pesquisa_lista(text) from public, authenticated;
grant execute on function public.ipes_studio_pesquisa_lista(text) to anon;

-- conferência (só leitura): quando sai a pesquisa de cada lead em aberto
-- select codigo, criado_em at time zone 'America/Sao_Paulo' as chegou,
--        (public.ipes__inicio_comercial(criado_em) + interval '3 hours') at time zone 'America/Sao_Paulo' as pesquisa
--   from public.ipes_lead where not teste and pesq_enviada_em is null order by criado_em;
