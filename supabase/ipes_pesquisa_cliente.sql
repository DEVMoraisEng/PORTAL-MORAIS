-- =====================================================================================================
-- PESQUISA DO CLIENTE (3 h) + TROCA ENTRE IMOBILIÁRIAS (16/12/2026, decisão do Felipe)
-- Supabase ORÇADO/REALIZADO, esquema public. Reaplicar é seguro.
-- -----------------------------------------------------------------------------------------------------
-- * 3 h depois de o lead chegar, o Studio ([Ipês] Pesquisa - relógio) pede a lista (ipes_studio_pesquisa_lista),
--   que já marca pesq_enviada_em, e manda ao cliente "o corretor já entrou em contato?".
-- * Cada resposta é gravada na hora (ipes_studio_pesquisa_resposta): se o cliente parar no meio, fica o que tiver.
-- * "Ainda não": devolve o atendente (nome e WhatsApp) para o Studio avisar.
-- * Pesquisa só aparece no link da Morais: ipes_painel tira os campos pesq_* para as imobiliárias.
-- * Trocar atendente pelo link da Morais pode mandar o lead para outra imobiliária.
-- =====================================================================================================

alter table public.ipes_lead
  add column if not exists pesq_enviada_em    timestamptz,
  add column if not exists pesq_contato       text,          -- 'sim' / 'nao'
  add column if not exists pesq_orientacoes   text,          -- 'sim' / 'nao'
  add column if not exists pesq_visita        text,          -- 'sim' / 'nao'
  add column if not exists pesq_porque        text,
  add column if not exists pesq_respondida_em timestamptz,
  add column if not exists pesq_aviso_em      timestamptz;   -- quando o corretor foi avisado ("Ainda não")

-- lista de quem recebe a pesquisa agora (e já marca como enviada, para não repetir)
create or replace function public.ipes_studio_pesquisa_lista(p_segredo text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ipes__studio(p_segredo);
  with alvo as (
    update public.ipes_lead l set pesq_enviada_em = now()
     where l.pesq_enviada_em is null and not l.teste and not l.finalizado
       and l.criado_em <= now() - interval '3 hours' and l.criado_em >= now() - interval '3 days'
       and public.ipes__tel(l.cliente_telefone) ~ '^55[0-9]{10,11}$'
    returning l.codigo, l.cliente_nome, l.cliente_telefone
  )
  select coalesce(jsonb_agg(jsonb_build_object('phone', public.ipes__tel(cliente_telefone), 'codigo', codigo,
           'nome', coalesce(nullif(split_part(btrim(cliente_nome), ' ', 1), ''), 'tudo bem')) order by codigo), '[]'::jsonb)
    into r from alvo;
  return jsonb_build_object('lista', r, 'quantos', jsonb_array_length(r));
end $$;

-- grava uma resposta: p_campo = contato | orientacoes | visita | porque | aviso
create or replace function public.ipes_studio_pesquisa_resposta(p_segredo text, p_codigo text, p_campo text, p_valor text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare l public.ipes_lead; v text; a public.ipes_equipe;
begin
  perform public.ipes__studio(p_segredo);
  select * into l from public.ipes_lead where codigo = btrim(coalesce(p_codigo, ''));
  if not found then raise exception 'LEAD_NAO_ENCONTRADO'; end if;
  v := btrim(coalesce(p_valor, ''));
  if p_campo in ('contato', 'orientacoes', 'visita') then
    v := case when public.ipes__sem_acento(lower(v)) ~ '^(sim|s|ja)' then 'sim'
              when public.ipes__sem_acento(lower(v)) ~ '^(nao|n|ainda)' then 'nao' else left(v, 200) end;
  end if;
  if p_campo = 'contato' then
    update public.ipes_lead set pesq_contato = v, pesq_respondida_em = now(), atualizado_em = now() where codigo = l.codigo;
  elsif p_campo = 'orientacoes' then
    update public.ipes_lead set pesq_orientacoes = v, pesq_respondida_em = now(), atualizado_em = now() where codigo = l.codigo;
  elsif p_campo = 'visita' then
    update public.ipes_lead set pesq_visita = v, pesq_respondida_em = now(), atualizado_em = now() where codigo = l.codigo;
  elsif p_campo = 'porque' then
    update public.ipes_lead set pesq_porque = left(v, 1000), pesq_respondida_em = now(), atualizado_em = now() where codigo = l.codigo;
  elsif p_campo = 'aviso' then
    update public.ipes_lead set pesq_aviso_em = now(), atualizado_em = now() where codigo = l.codigo;
  else
    raise exception 'CAMPO_INVALIDO';
  end if;
  select * into a from public.ipes_equipe where id = coalesce(l.atendente_id, l.gestor_id);
  return jsonb_build_object('ok', true, 'valor', v, 'codigo', l.codigo,
    'cliente', coalesce(l.cliente_nome, 'sem nome'),
    'telefone', coalesce(l.cliente_telefone, ''),
    'atendente', coalesce(a.nome, ''), 'atendente_whatsapp', coalesce(a.whatsapp, ''));
end $$;

-- painel: imobiliária não vê os campos da pesquisa
create or replace function public.ipes_painel(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.ipes_imobiliaria; esconde text[];
begin
  i := public.ipes__imob(p_codigo);
  esconde := case when i.ve_tudo then array[]::text[] else array['pesq_enviada_em', 'pesq_contato', 'pesq_orientacoes',
               'pesq_visita', 'pesq_porque', 'pesq_respondida_em', 'pesq_aviso_em'] end;
  return jsonb_build_object(
    'agora', now(),
    'imobiliaria', jsonb_build_object('id', i.id, 'nome', i.nome, 've_tudo', i.ve_tudo),
    'imobiliarias', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome) order by m.nome)
                              from public.ipes_imobiliaria m where m.ativo and (i.ve_tudo or m.id = i.id)), '[]'::jsonb),
    'equipe', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'whatsapp', e.whatsapp,
                                  'imobiliaria_id', e.imobiliaria_id, 'papel', e.papel, 'gestor_id', e.gestor_id,
                                  'ativo', e.ativo) order by e.papel, e.nome)
                        from public.ipes_equipe e where i.ve_tudo or e.imobiliaria_id = i.id), '[]'::jsonb),
    'leads', coalesce((select jsonb_agg(public.ipes__lead_json(l) - esconde order by l.criado_em desc)
                       from public.ipes_lead l
                       where (i.ve_tudo or (l.imobiliaria_id = i.id and not l.teste))), '[]'::jsonb),
    'status', jsonb_build_array('Contato feito', 'Visitou', 'Proposta', 'Fechou', 'Desistiu'),
    'motivos', jsonb_build_array('comprou', 'comprou com outra empresa', 'desistiu', 'sem contato', 'duplicado',
                                 'outro', 'marcou visita', 'vai pensar'));
end $$;

-- trocar atendente: a Morais (ve_tudo) pode escolher alguém de outra imobiliária; o lead muda de imobiliária
create or replace function public.ipes_trocar_atendente(p_codigo text, p_lead text, p_atendente_id bigint, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe; novo public.ipes_equipe; antigo text;
        imob_nova text; mudou boolean;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if l.finalizado then raise exception 'LEAD_FINALIZADO'; end if;
  select * into novo from public.ipes_equipe
   where id = p_atendente_id and ativo and (imobiliaria_id = l.imobiliaria_id or i.ve_tudo);
  if not found then raise exception 'ATENDENTE_INVALIDO'; end if;
  select nome into antigo from public.ipes_equipe where id = l.atendente_id;
  mudou := novo.imobiliaria_id is distinct from l.imobiliaria_id;
  select nome into imob_nova from public.ipes_imobiliaria where id = novo.imobiliaria_id;
  if mudou then
    update public.ipes_lead set atendente_id = novo.id, imobiliaria_id = novo.imobiliaria_id,
           gestor_id = case when novo.papel = 'gestor' then novo.id else coalesce(novo.gestor_id, novo.id) end,
           ultimo_retorno_em = now(), atualizado_em = now()
     where codigo = l.codigo;
  else
    update public.ipes_lead set atendente_id = novo.id, atualizado_em = now() where codigo = l.codigo;
  end if;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, texto, origem)
  values (l.codigo, 'troca_atendente', q.id, q.nome,
          'De ' || coalesce(antigo, '(ninguém)') || ' para ' || novo.nome
          || case when mudou then ' (' || coalesce(imob_nova, '?') || ')' else '' end, 'painel');
  return jsonb_build_object('ok', true, 'mudou_imobiliaria', mudou, 'imobiliaria', imob_nova,
                            'atendente', novo.nome, 'whatsapp', novo.whatsapp);
end $$;

revoke all on function public.ipes_studio_pesquisa_lista(text), public.ipes_studio_pesquisa_resposta(text, text, text, text)
  from public, authenticated;
grant execute on function public.ipes_studio_pesquisa_lista(text), public.ipes_studio_pesquisa_resposta(text, text, text, text)
  to anon;
