-- =====================================================================================================
-- PAINEL DOS CORRETORES — RESERVA DOS IPÊS (15/12/2026)            Supabase ORÇADO/REALIZADO, esquema public
-- -----------------------------------------------------------------------------------------------------
-- Sem Apps Script. O portal (repositório PÚBLICO) e o Studio da HyperFlow falam direto com o Supabase usando
-- só a chave pública (anon). Por isso:
--   * todas as tabelas ipes_* têm RLS ligado e NENHUMA política, e a anon/authenticated não têm permissão
--     nenhuma nelas: ninguém lê nem grava tabela direto;
--   * a única porta são as funções abaixo (security definer), que conferem:
--       - pelo link: o código da imobiliária (guardado só como sha256 em ipes_imobiliaria.codigo_hash);
--         o código da Morais (ve_tudo) enxerga tudo;
--       - pelo Studio: o segredo do Studio (sha256 em ipes_config 'segredo_studio'), que fica numa variável de
--         ambiente do Studio, nunca escrito em nó.
--   * cada gravação manda um aviso "mudou" SEM DADO NENHUM pelo Realtime (canal "ipes"); a tela relê pela função.
-- Reaplicar é seguro: "create ... if not exists" / "create or replace".
-- =====================================================================================================

-- ------------------------------------------------ TABELAS ------------------------------------------------
create table if not exists public.ipes_imobiliaria (
  id          bigint generated always as identity primary key,
  nome        text not null unique,
  codigo_hash text unique,                       -- sha256 (hex) do código do link; null = sem link
  ve_tudo     boolean not null default false,    -- true só na Morais
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now()
);

create table if not exists public.ipes_equipe (
  id             bigint generated always as identity primary key,
  nome           text not null,
  whatsapp       text not null check (whatsapp ~ '^[0-9]{12,13}$'),   -- só dígitos, com 55
  imobiliaria_id bigint not null references public.ipes_imobiliaria(id),
  papel          text not null check (papel in ('gestor', 'atendente')),
  gestor_id      bigint references public.ipes_equipe(id),            -- de quem o atendente é
  ativo          boolean not null default true,
  criado_por     text,
  criado_em      timestamptz not null default now()
);
create unique index if not exists ipes_equipe_whatsapp_ativo on public.ipes_equipe (whatsapp) where ativo;

create table if not exists public.ipes_lead (
  codigo            text primary key,                                  -- IPES-0001 / TESTE-0001
  criado_em         timestamptz not null default now(),
  imobiliaria_id    bigint references public.ipes_imobiliaria(id),
  gestor_id         bigint references public.ipes_equipe(id),
  atendente_id      bigint references public.ipes_equipe(id),
  cliente_nome      text,
  cliente_telefone  text,
  dados_preenchidos text,
  visita            text,
  observacoes       text,
  origem            text,                                              -- coluna Motivo da planilha (por que foi escolhido)
  teste             boolean not null default false,
  finalizado        boolean not null default false,
  finalizado_em     timestamptz,
  motivo_final      text check (motivo_final in ('comprou', 'comprou com outra empresa', 'desistiu', 'sem contato',
                                                 'duplicado', 'outro', 'marcou visita', 'vai pensar')),
  motivo_obs        text,
  ultimo_retorno_em timestamptz,
  atualizado_em     timestamptz not null default now()
);
create index if not exists ipes_lead_imob on public.ipes_lead (imobiliaria_id, finalizado);

create table if not exists public.ipes_historico (
  id          bigint generated always as identity primary key,
  lead_codigo text not null references public.ipes_lead(codigo) on delete cascade,
  em          timestamptz not null default now(),
  tipo        text not null check (tipo in ('retorno', 'troca_atendente', 'finalizado', 'reaberto')),
  pessoa_id   bigint references public.ipes_equipe(id),
  pessoa_nome text,
  status      text,
  texto       text,
  origem      text not null check (origem in ('diario', 'painel', 'planilha'))
);
create index if not exists ipes_historico_lead on public.ipes_historico (lead_codigo, em);

create table if not exists public.ipes_plantao (                      -- usada na etapa 5 (agenda de plantão)
  id               bigint generated always as identity primary key,
  dia              date not null,
  gestor_id        bigint not null references public.ipes_equipe(id),
  inicio           time not null default '08:00',
  fim              time not null default '18:00',
  google_evento_id text,
  criado_por       text,
  atualizado_em    timestamptz not null default now(),
  unique (dia, gestor_id, inicio)
);

create table if not exists public.ipes_config (
  chave      text primary key,
  valor_hash text not null
);

-- ------------------------------------------------ TRAVAS ------------------------------------------------
alter table public.ipes_imobiliaria enable row level security;
alter table public.ipes_equipe      enable row level security;
alter table public.ipes_lead        enable row level security;
alter table public.ipes_historico   enable row level security;
alter table public.ipes_plantao     enable row level security;
alter table public.ipes_config      enable row level security;
revoke all on public.ipes_imobiliaria, public.ipes_equipe, public.ipes_lead, public.ipes_historico,
              public.ipes_plantao, public.ipes_config from anon, authenticated;

-- ------------------------------------------------ AJUDANTES (fechados) ----------------------------------
create or replace function public.ipes__hash(p text) returns text
language sql immutable set search_path = public, extensions as $$
  select encode(extensions.digest(coalesce(p, ''), 'sha256'), 'hex')
$$;

create or replace function public.ipes__sem_acento(p text) returns text
language sql immutable as $$
  select lower(btrim(translate(coalesce(p, ''), 'ÁÀÂÃÄáàâãäÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñ',
                                                'AAAAAaaaaaEEEEeeeeIIIIiiiiOOOOOoooooUUUUuuuuCcNn')))
$$;

-- telefone: só dígitos; com 10 ou 11 dígitos ganha o 55 na frente
create or replace function public.ipes__tel(p text) returns text
language sql immutable as $$
  select case when length(d) in (10, 11) then '55' || d else d end
  from (select regexp_replace(coalesce(p, ''), '\D', '', 'g') as d) x
$$;

-- mesmo telefone, com ou sem o 9: iguais, ou mesmos 4 primeiros (55+DDD) e mesmos 8 últimos (igual ao #diário)
create or replace function public.ipes__mesmo_tel(a text, b text) returns boolean
language sql immutable as $$
  select a <> '' and b <> '' and (a = b or (right(a, 8) = right(b, 8) and left(a, 4) = left(b, 4)))
  from (select public.ipes__tel(a) as a, public.ipes__tel(b) as b) x
$$;

-- a imobiliária do código do link, ou erro LINK_INVALIDO
create or replace function public.ipes__imob(p_codigo text) returns public.ipes_imobiliaria
language plpgsql stable security definer set search_path = public, extensions as $$
declare r public.ipes_imobiliaria;
begin
  if p_codigo is null or length(p_codigo) < 24 then raise exception 'LINK_INVALIDO'; end if;
  select * into r from public.ipes_imobiliaria where codigo_hash = public.ipes__hash(p_codigo) and ativo;
  if not found then raise exception 'LINK_INVALIDO'; end if;
  return r;
end $$;

-- confere o segredo do Studio, ou erro SEGREDO_INVALIDO
create or replace function public.ipes__studio(p_segredo text) returns void
language plpgsql stable security definer set search_path = public, extensions as $$
begin
  if p_segredo is null or length(p_segredo) < 24 or not exists (
       select 1 from public.ipes_config where chave = 'segredo_studio' and valor_hash = public.ipes__hash(p_segredo))
  then raise exception 'SEGREDO_INVALIDO'; end if;
end $$;

-- o lead, se o link enxerga; senão erro LEAD_NAO_ENCONTRADO
create or replace function public.ipes__lead_do_link(i public.ipes_imobiliaria, p_lead text) returns public.ipes_lead
language plpgsql stable security definer set search_path = public as $$
declare l public.ipes_lead;
begin
  select * into l from public.ipes_lead where codigo = p_lead and (i.ve_tudo or imobiliaria_id = i.id);
  if not found then raise exception 'LEAD_NAO_ENCONTRADO'; end if;
  return l;
end $$;

-- a pessoa da equipe que está usando o link (quem fez a ação); precisa ser da imobiliária do link (Morais: qualquer)
create or replace function public.ipes__quem(i public.ipes_imobiliaria, p_quem_id bigint) returns public.ipes_equipe
language plpgsql stable security definer set search_path = public as $$
declare e public.ipes_equipe;
begin
  select * into e from public.ipes_equipe where id = p_quem_id and ativo and (i.ve_tudo or imobiliaria_id = i.id);
  if not found then raise exception 'QUEM_INVALIDO'; end if;
  return e;
end $$;

-- aviso "mudou" pelo Realtime (sem dado); falha aqui nunca derruba a gravação
create or replace function public.ipes__avisar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    perform realtime.send(jsonb_build_object('em', now()), 'mudou', 'ipes', false);
  exception when others then null;
  end;
  return null;
end $$;

drop trigger if exists ipes_avisar on public.ipes_lead;
create trigger ipes_avisar after insert or update or delete on public.ipes_lead
  for each statement execute function public.ipes__avisar();
drop trigger if exists ipes_avisar on public.ipes_historico;
create trigger ipes_avisar after insert or update or delete on public.ipes_historico
  for each statement execute function public.ipes__avisar();
drop trigger if exists ipes_avisar on public.ipes_equipe;
create trigger ipes_avisar after insert or update or delete on public.ipes_equipe
  for each statement execute function public.ipes__avisar();

-- JSON de um lead com o histórico (mais novo primeiro)
create or replace function public.ipes__lead_json(l public.ipes_lead) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(l) - 'atualizado_em' || jsonb_build_object(
    'atrasado', not l.finalizado and coalesce(l.ultimo_retorno_em, l.criado_em) < now() - interval '24 hours',
    'historico', coalesce((select jsonb_agg(jsonb_build_object('em', h.em, 'tipo', h.tipo, 'quem', h.pessoa_nome,
                                    'status', h.status, 'texto', h.texto, 'origem', h.origem) order by h.em desc)
                           from public.ipes_historico h where h.lead_codigo = l.codigo), '[]'::jsonb))
$$;

-- ------------------------------------------------ PELO LINK (portal) ------------------------------------
create or replace function public.ipes_painel(p_codigo text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare i public.ipes_imobiliaria;
begin
  i := public.ipes__imob(p_codigo);
  return jsonb_build_object(
    'agora', now(),
    'imobiliaria', jsonb_build_object('id', i.id, 'nome', i.nome, 've_tudo', i.ve_tudo),
    'imobiliarias', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'nome', m.nome) order by m.nome)
                              from public.ipes_imobiliaria m where m.ativo and (i.ve_tudo or m.id = i.id)), '[]'::jsonb),
    'equipe', coalesce((select jsonb_agg(jsonb_build_object('id', e.id, 'nome', e.nome, 'whatsapp', e.whatsapp,
                                  'imobiliaria_id', e.imobiliaria_id, 'papel', e.papel, 'gestor_id', e.gestor_id,
                                  'ativo', e.ativo) order by e.papel, e.nome)
                        from public.ipes_equipe e where i.ve_tudo or e.imobiliaria_id = i.id), '[]'::jsonb),
    'leads', coalesce((select jsonb_agg(public.ipes__lead_json(l) order by l.criado_em desc)
                       from public.ipes_lead l
                       where (i.ve_tudo or (l.imobiliaria_id = i.id and not l.teste))), '[]'::jsonb),
    'status', jsonb_build_array('Contato feito', 'Visitou', 'Proposta', 'Fechou', 'Desistiu'),
    'motivos', jsonb_build_array('comprou', 'comprou com outra empresa', 'desistiu', 'sem contato', 'duplicado',
                                 'outro', 'marcou visita', 'vai pensar'));
end $$;

-- 15/12/26 (decisão do Felipe): retorno "Fechou" ou "Desistiu" (painel ou #diário) FINALIZA o lead
-- (Fechou = motivo 'comprou'; Desistiu = 'desistiu'), para não voltar a ficar atrasado em 24 h.
create or replace function public.ipes__fecha_pelo_status(l public.ipes_lead, q public.ipes_equipe, p_status text, p_texto text, p_origem text)
returns void language plpgsql security definer set search_path = public as $$
declare m text;
begin
  m := case when coalesce(p_status, '') ~* 'fech' then 'comprou' when coalesce(p_status, '') ~* 'desist' then 'desistiu' else null end;
  if m is null or l.finalizado then return; end if;
  update public.ipes_lead set finalizado = true, finalizado_em = now(), motivo_final = m,
         motivo_obs = nullif(left(btrim(coalesce(p_texto, '')), 1000), ''), atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'finalizado', q.id, q.nome, m, 'Finalizado pelo retorno "' || btrim(p_status) || '"', p_origem);
end $$;
revoke all on function public.ipes__fecha_pelo_status(public.ipes_lead, public.ipes_equipe, text, text, text) from public, anon, authenticated;
create or replace function public.ipes_dar_retorno(p_codigo text, p_lead text, p_quem_id bigint, p_status text, p_texto text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if p_status is null or p_status not in ('Contato feito', 'Visitou', 'Proposta', 'Fechou', 'Desistiu') then
    raise exception 'STATUS_INVALIDO'; end if;
  if length(btrim(coalesce(p_texto, ''))) < 2 then raise exception 'TEXTO_VAZIO'; end if;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'retorno', q.id, q.nome, p_status, left(btrim(p_texto), 2000), 'painel');
  update public.ipes_lead set ultimo_retorno_em = now(), atualizado_em = now() where codigo = l.codigo;
  perform public.ipes__fecha_pelo_status(l, q, p_status, p_texto, 'painel');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ipes_trocar_atendente(p_codigo text, p_lead text, p_atendente_id bigint, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe; novo public.ipes_equipe; antigo text;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if l.finalizado then raise exception 'LEAD_FINALIZADO'; end if;
  select * into novo from public.ipes_equipe where id = p_atendente_id and ativo and imobiliaria_id = l.imobiliaria_id;
  if not found then raise exception 'ATENDENTE_INVALIDO'; end if;
  select nome into antigo from public.ipes_equipe where id = l.atendente_id;
  update public.ipes_lead set atendente_id = novo.id, atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, texto, origem)
  values (l.codigo, 'troca_atendente', q.id, q.nome, 'De ' || coalesce(antigo, '(ninguém)') || ' para ' || novo.nome, 'painel');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ipes_cadastrar_corretor(p_codigo text, p_nome text, p_whatsapp text, p_gestor_id bigint, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; q public.ipes_equipe; g public.ipes_equipe; tel text; novo_id bigint;
begin
  i := public.ipes__imob(p_codigo); q := public.ipes__quem(i, p_quem_id);
  select * into g from public.ipes_equipe where id = p_gestor_id and ativo and papel = 'gestor' and (i.ve_tudo or imobiliaria_id = i.id);
  if not found then raise exception 'GESTOR_INVALIDO'; end if;
  if length(btrim(coalesce(p_nome, ''))) < 2 then raise exception 'NOME_VAZIO'; end if;
  tel := public.ipes__tel(p_whatsapp);
  if tel !~ '^55[0-9]{10,11}$' then raise exception 'WHATSAPP_INVALIDO'; end if;
  if exists (select 1 from public.ipes_equipe where ativo and public.ipes__mesmo_tel(whatsapp, tel)) then
    raise exception 'JA_CADASTRADO'; end if;
  insert into public.ipes_equipe (nome, whatsapp, imobiliaria_id, papel, gestor_id, criado_por)
  values (left(btrim(p_nome), 80), tel, g.imobiliaria_id, 'atendente', g.id, q.nome || ' (painel)')
  returning id into novo_id;
  return jsonb_build_object('ok', true, 'id', novo_id);
end $$;

create or replace function public.ipes_finalizar_lead(p_codigo text, p_lead text, p_motivo text, p_obs text, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if l.finalizado then raise exception 'LEAD_FINALIZADO'; end if;
  if p_motivo is null or p_motivo not in ('comprou', 'comprou com outra empresa', 'desistiu', 'sem contato', 'duplicado',
                                          'outro', 'marcou visita', 'vai pensar') then raise exception 'MOTIVO_INVALIDO'; end if;
  if p_motivo = 'outro' and length(btrim(coalesce(p_obs, ''))) < 2 then raise exception 'OBS_OBRIGATORIA'; end if;
  update public.ipes_lead set finalizado = true, finalizado_em = now(), motivo_final = p_motivo,
         motivo_obs = nullif(left(btrim(coalesce(p_obs, '')), 1000), ''), atualizado_em = now()
   where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'finalizado', q.id, q.nome, p_motivo, nullif(left(btrim(coalesce(p_obs, '')), 1000), ''), 'painel');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.ipes_reabrir_lead(p_codigo text, p_lead text, p_quem_id bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare i public.ipes_imobiliaria; l public.ipes_lead; q public.ipes_equipe;
begin
  i := public.ipes__imob(p_codigo); l := public.ipes__lead_do_link(i, p_lead); q := public.ipes__quem(i, p_quem_id);
  if not l.finalizado then raise exception 'LEAD_ABERTO'; end if;
  update public.ipes_lead set finalizado = false, finalizado_em = null, motivo_final = null, motivo_obs = null,
         atualizado_em = now() where codigo = l.codigo;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, texto, origem)
  values (l.codigo, 'reaberto', q.id, q.nome, 'Lead reaberto', 'painel');
  return jsonb_build_object('ok', true);
end $$;

-- ------------------------------------------------ PELO STUDIO (HyperFlow) -------------------------------
-- quem é este telefone na equipe (gestor ou atendente ativo)
create or replace function public.ipes__pessoa_do_tel(p_tel text) returns public.ipes_equipe
language sql stable security definer set search_path = public as $$
  select * from public.ipes_equipe where ativo and public.ipes__mesmo_tel(whatsapp, p_tel)
  order by (papel = 'gestor') desc, id limit 1
$$;

-- lead novo (ou atualização do mesmo código), chamado pelo [Ipês] Escolhe corretor depois de anotar na planilha.
-- Acha a imobiliária pelo nome e o gestor pelo WhatsApp; se não existirem ainda, cria (sem link).
create or replace function public.ipes_studio_lead(p_segredo text, p_codigo text, p_data text, p_gestor_nome text,
  p_gestor_whatsapp text, p_imobiliaria text, p_cliente text, p_contato text, p_dados text, p_visita text,
  p_origem text, p_teste text)
returns jsonb language plpgsql security definer set search_path = public set timezone = 'UTC' as $$
declare imob_id bigint; g public.ipes_equipe; tel text; quando timestamptz;
begin
  perform public.ipes__studio(p_segredo);
  if coalesce(btrim(p_codigo), '') = '' then raise exception 'CODIGO_VAZIO'; end if;
  select id into imob_id from public.ipes_imobiliaria
   where public.ipes__sem_acento(nome) = public.ipes__sem_acento(coalesce(nullif(btrim(p_imobiliaria), ''), 'Morais'));
  if imob_id is null then
    insert into public.ipes_imobiliaria (nome) values (coalesce(nullif(btrim(p_imobiliaria), ''), 'Morais')) returning id into imob_id;
  end if;
  tel := public.ipes__tel(p_gestor_whatsapp);
  g := public.ipes__pessoa_do_tel(tel);
  if g.id is null and tel ~ '^55[0-9]{10,11}$' then
    insert into public.ipes_equipe (nome, whatsapp, imobiliaria_id, papel, criado_por)
    values (coalesce(nullif(btrim(p_gestor_nome), ''), 'sem nome'), tel, imob_id, 'gestor', 'Studio')
    returning * into g;
  end if;
  begin quando := to_timestamp(p_data, 'DD/MM/YYYY HH24:MI')::timestamp at time zone 'America/Sao_Paulo';
  exception when others then quando := now(); end;
  if quando is null then quando := now(); end if;
  insert into public.ipes_lead as l (codigo, criado_em, imobiliaria_id, gestor_id, atendente_id, cliente_nome,
         cliente_telefone, dados_preenchidos, visita, origem, teste)
  values (btrim(p_codigo), quando, imob_id, g.id, g.id, nullif(btrim(p_cliente), ''), nullif(btrim(p_contato), ''),
          nullif(btrim(p_dados), ''), nullif(btrim(p_visita), ''), nullif(btrim(p_origem), ''),
          lower(coalesce(p_teste, '')) in ('sim', 'true', '1') or btrim(p_codigo) like 'TESTE-%')
  on conflict (codigo) do update set
     cliente_nome = coalesce(excluded.cliente_nome, l.cliente_nome),
     dados_preenchidos = coalesce(excluded.dados_preenchidos, l.dados_preenchidos),
     visita = coalesce(excluded.visita, l.visita), atualizado_em = now();
  return jsonb_build_object('ok', true, 'codigo', btrim(p_codigo), 'gestor_cadastrado', g.id is not null);
end $$;

-- #diário: quem é o telefone e a lista dos leads abertos dele (atendente: os dele; gestor: os da imobiliária). Até 9.
create or replace function public.ipes_studio_diario(p_segredo text, p_telefone text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare p public.ipes_equipe; lista jsonb;
begin
  perform public.ipes__studio(p_segredo);
  p := public.ipes__pessoa_do_tel(p_telefone);
  if p.id is null then return jsonb_build_object('situacao', 'nao_corretor'); end if;
  select coalesce(jsonb_agg(x order by x->>'ordem'), '[]'::jsonb) into lista from (
    select jsonb_build_object('ordem', to_char(row_number() over (order by l.criado_em desc), 'FM00'),
             'codigo', l.codigo, 'cliente', coalesce(l.cliente_nome, 'sem nome') || case when l.teste then ' (TESTE)' else '' end,
             'visita', coalesce(l.visita, ''), 'atendente', (select nome from public.ipes_equipe where id = l.atendente_id)) as x
    from public.ipes_lead l
    where not l.finalizado
      and ((p.papel = 'atendente' and l.atendente_id = p.id) or (p.papel = 'gestor' and l.imobiliaria_id = p.imobiliaria_id))
    order by l.criado_em desc limit 9) t;
  if jsonb_array_length(lista) = 0 then
    return jsonb_build_object('situacao', 'sem_clientes', 'nome', p.nome, 'papel', p.papel);
  end if;
  return jsonb_build_object('situacao', 'ok', 'nome', p.nome, 'papel', p.papel, 'clientes', lista);
end $$;

-- #diário: grava o retorno (a pessoa precisa enxergar o lead)
create or replace function public.ipes_studio_retorno(p_segredo text, p_codigo text, p_telefone text, p_status text, p_texto text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare p public.ipes_equipe; l public.ipes_lead;
begin
  perform public.ipes__studio(p_segredo);
  p := public.ipes__pessoa_do_tel(p_telefone);
  if p.id is null then raise exception 'NAO_CORRETOR'; end if;
  select * into l from public.ipes_lead where codigo = btrim(p_codigo)
     and ((p.papel = 'atendente' and atendente_id = p.id) or (p.papel = 'gestor' and imobiliaria_id = p.imobiliaria_id));
  if not found then raise exception 'LEAD_NAO_ENCONTRADO'; end if;
  insert into public.ipes_historico (lead_codigo, tipo, pessoa_id, pessoa_nome, status, texto, origem)
  values (l.codigo, 'retorno', p.id, p.nome, nullif(btrim(coalesce(p_status, '')), ''), left(btrim(coalesce(p_texto, '')), 2000), 'diario');
  update public.ipes_lead set ultimo_retorno_em = now(), atualizado_em = now() where codigo = l.codigo;
  perform public.ipes__fecha_pelo_status(l, p, p_status, p_texto, 'diario');
  return jsonb_build_object('ok', true);
end $$;

-- cobrança das 9h: leads abertos (não teste) sem retorno há mais de 24 h, uma lista por pessoa (gestor e atendente)
create or replace function public.ipes_studio_cobranca(p_segredo text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform public.ipes__studio(p_segredo);
  with atrasados as (
    select l.*, round(extract(epoch from now() - coalesce(l.ultimo_retorno_em, l.criado_em)) / 3600)::int as horas
    from public.ipes_lead l
    where not l.finalizado and not l.teste and coalesce(l.ultimo_retorno_em, l.criado_em) < now() - interval '24 hours'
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

-- ------------------------------------------------ QUEM PODE CHAMAR --------------------------------------
revoke all on function public.ipes__hash(text), public.ipes__sem_acento(text), public.ipes__tel(text),
  public.ipes__mesmo_tel(text, text), public.ipes__imob(text), public.ipes__studio(text),
  public.ipes__lead_do_link(public.ipes_imobiliaria, text), public.ipes__quem(public.ipes_imobiliaria, bigint),
  public.ipes__avisar(), public.ipes__lead_json(public.ipes_lead), public.ipes__pessoa_do_tel(text)
  from public, anon, authenticated;

revoke all on function public.ipes_painel(text), public.ipes_dar_retorno(text, text, bigint, text, text),
  public.ipes_trocar_atendente(text, text, bigint, bigint), public.ipes_cadastrar_corretor(text, text, text, bigint, bigint),
  public.ipes_finalizar_lead(text, text, text, text, bigint), public.ipes_reabrir_lead(text, text, bigint),
  public.ipes_studio_lead(text, text, text, text, text, text, text, text, text, text, text, text),
  public.ipes_studio_diario(text, text), public.ipes_studio_retorno(text, text, text, text, text),
  public.ipes_studio_cobranca(text)
  from public, authenticated;

grant execute on function public.ipes_painel(text), public.ipes_dar_retorno(text, text, bigint, text, text),
  public.ipes_trocar_atendente(text, text, bigint, bigint), public.ipes_cadastrar_corretor(text, text, text, bigint, bigint),
  public.ipes_finalizar_lead(text, text, text, text, bigint), public.ipes_reabrir_lead(text, text, bigint),
  public.ipes_studio_lead(text, text, text, text, text, text, text, text, text, text, text, text),
  public.ipes_studio_diario(text, text), public.ipes_studio_retorno(text, text, text, text, text),
  public.ipes_studio_cobranca(text)
  to anon;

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
       and public.ipes__inicio_comercial(l.criado_em) <= now() - interval '3 hours'   -- 8h-18h (ipes_pesquisa_horario.sql)
       and l.criado_em >= now() - interval '3 days'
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

