-- Agente de Projetos — fase 2 (aprender com aprovação), 10/12/2026.
-- Rodar UMA vez no SQL Editor do Supabase ORÇADO/REALIZADO, depois de agente_conhecimento.sql e
-- agente_regras_iniciais.sql. Pode rodar de novo sem estragar nada.
--
-- O que faz:
--   1. agente_proposta ganha grupo, recorrência, quantas vezes apareceu, texto de origem e quem pediu.
--   2. Três funções (só o servidor e o Apps Script, com a service key, podem chamar):
--        agente_propor   cria uma proposta ou soma +1 numa igual que ainda está pendente;
--        agente_decidir  aprova (cria/edita/desativa a regra e grava o histórico) ou recusa, tudo de uma vez;
--        agente_contar   soma +1 em vezes_vista de uma regra que a prefeitura pediu de novo.
--   3. As regras que o servidor aprendeu sozinho até hoje (C-APR-1..3, em _central/analista-regras.json)
--      viram propostas pendentes, e a contagem dos despachos vai para vezes_vista.

begin;

alter table public.agente_proposta
  add column if not exists grupo        text,
  add column if not exists recorrencia  int check (recorrencia in (1,2,3)),
  add column if not exists vezes        int  not null default 1,
  add column if not exists texto_origem text,
  add column if not exists criada_por   text,
  add column if not exists regra_criada text references public.agente_regra(id);

create index if not exists agente_proposta_pendente on public.agente_proposta(situacao, prefeitura);
create index if not exists agente_feedback_regra on public.agente_feedback(regra_id);

-- ---------------------------------------------------------------- agente_propor
create or replace function public.agente_propor(
  p_acao text, p_regra_id text, p_prefeitura text, p_texto text, p_grupo text, p_recorrencia int,
  p_justificativa text, p_origem_tipo text, p_origem_ref text, p_texto_origem text, p_por text
) returns bigint
language plpgsql
set search_path = public
as $$
declare
  v_id bigint;
  v_texto text := nullif(btrim(coalesce(p_texto, '')), '');
begin
  if p_acao not in ('nova','editar','desativar','reativar') then
    raise exception 'acao invalida: %', p_acao;
  end if;
  if p_acao = 'nova' and v_texto is null then
    raise exception 'proposta nova sem texto';
  end if;
  if p_acao <> 'nova' and p_regra_id is null then
    raise exception 'proposta % sem regra', p_acao;
  end if;

  -- igual e ainda pendente: soma +1 em vez de criar outra
  select id into v_id from agente_proposta
   where situacao = 'pendente' and acao = p_acao and prefeitura = p_prefeitura
     and coalesce(regra_id, '') = coalesce(p_regra_id, '')
     and (p_acao <> 'nova' or lower(btrim(texto_novo)) = lower(v_texto))
   order by id limit 1
   for update;

  if v_id is not null then
    update agente_proposta set
      vezes = vezes + 1,
      texto_novo = coalesce(texto_novo, v_texto),
      justificativa = left(justificativa || E'\n' || coalesce(p_justificativa, ''), 4000)
    where id = v_id;
    return v_id;
  end if;

  insert into agente_proposta (acao, regra_id, prefeitura, texto_novo, grupo, recorrencia, justificativa,
                               origem_tipo, origem_ref, texto_origem, criada_por)
  values (p_acao, p_regra_id, p_prefeitura, v_texto, nullif(btrim(coalesce(p_grupo, '')), ''),
          case when p_recorrencia in (1,2,3) then p_recorrencia end,
          left(coalesce(nullif(btrim(p_justificativa), ''), '(sem explicação)'), 4000),
          p_origem_tipo, p_origem_ref, left(p_texto_origem, 2000), p_por)
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- agente_decidir
create or replace function public.agente_decidir(
  p_id bigint, p_decisao text, p_texto text, p_grupo text, p_recorrencia int, p_motivo text, p_por text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  pr agente_proposta%rowtype;
  rg agente_regra%rowtype;
  v_texto text;
  v_regra text;
  v_prefixo text;
  v_n int;
begin
  select * into pr from agente_proposta where id = p_id for update;
  if not found then return jsonb_build_object('ok', false, 'erro', 'PROPOSTA_NAO_EXISTE'); end if;
  if pr.situacao <> 'pendente' then return jsonb_build_object('ok', false, 'erro', 'JA_DECIDIDA'); end if;

  if p_decisao = 'recusar' then
    update agente_proposta set situacao = 'recusada', motivo_recusa = left(coalesce(p_motivo, ''), 1000),
           decidida_por = p_por, decidida_em = now()
     where id = p_id;
    return jsonb_build_object('ok', true, 'situacao', 'recusada');
  end if;
  if p_decisao <> 'aprovar' then return jsonb_build_object('ok', false, 'erro', 'DECISAO_INVALIDA'); end if;

  v_texto := nullif(btrim(coalesce(p_texto, pr.texto_novo, '')), '');

  if pr.acao = 'nova' then
    if v_texto is null then return jsonb_build_object('ok', false, 'erro', 'SEM_TEXTO'); end if;
    v_prefixo := case pr.prefeitura when 'SC' then 'C-APR-' when 'GYN' then 'G-APR-' else 'E-APR-' end;
    select coalesce(max(substring(id from length(v_prefixo) + 1)::int), 0) + 1 into v_n
      from agente_regra where id like v_prefixo || '%' and substring(id from length(v_prefixo) + 1) ~ '^[0-9]+$';
    v_regra := v_prefixo || v_n;
    insert into agente_regra (id, prefeitura, grupo, texto, recorrencia, vezes_vista, alterada_por)
    values (v_regra, pr.prefeitura,
            coalesce(nullif(btrim(coalesce(p_grupo, '')), ''), pr.grupo, 'Aprendidas com as correções'),
            v_texto, coalesce(case when p_recorrencia in (1,2,3) then p_recorrencia end, pr.recorrencia, 2),
            pr.vezes, p_por);
    insert into agente_regra_historico (regra_id, versao, texto, status, motivo, por)
    values (v_regra, 1, v_texto, 'ativa', 'proposta ' || p_id || ' aprovada (' || pr.origem_tipo || ')', p_por);
  else
    select * into rg from agente_regra where id = pr.regra_id for update;
    if not found then return jsonb_build_object('ok', false, 'erro', 'REGRA_NAO_EXISTE'); end if;
    v_regra := rg.id;
    if pr.acao = 'editar' then
      if v_texto is null then return jsonb_build_object('ok', false, 'erro', 'SEM_TEXTO'); end if;
    else
      v_texto := rg.texto;
    end if;
    update agente_regra set
      texto = v_texto,
      grupo = coalesce(nullif(btrim(coalesce(p_grupo, '')), ''), rg.grupo),
      recorrencia = coalesce(case when p_recorrencia in (1,2,3) then p_recorrencia end, rg.recorrencia),
      status = case pr.acao when 'desativar' then 'desativada' when 'reativar' then 'ativa' else rg.status end,
      versao = rg.versao + 1, alterada_em = now(), alterada_por = p_por
    where id = rg.id;
    insert into agente_regra_historico (regra_id, versao, texto, status, motivo, por)
    select id, versao, texto, status, 'proposta ' || p_id || ' aprovada (' || pr.acao || ', ' || pr.origem_tipo || ')', p_por
      from agente_regra where id = rg.id;
  end if;

  update agente_proposta set situacao = 'aprovada', texto_novo = coalesce(v_texto, texto_novo),
         regra_criada = v_regra, decidida_por = p_por, decidida_em = now()
   where id = p_id;
  update agente_feedback set tratado = true
   where not tratado and regra_id is not distinct from pr.regra_id and pr.regra_id is not null;
  return jsonb_build_object('ok', true, 'situacao', 'aprovada', 'regra', v_regra);
end;
$$;

-- ---------------------------------------------------------------- agente_contar
create or replace function public.agente_contar(p_regra_id text) returns int
language sql
set search_path = public
as $$
  update agente_regra set vezes_vista = vezes_vista + 1 where id = p_regra_id returning vezes_vista;
$$;

-- só a service key (servidor e Apps Script) chama as funções; a página nunca fala direto com o Supabase
revoke all on function public.agente_propor(text,text,text,text,text,int,text,text,text,text,text) from public, anon, authenticated;
revoke all on function public.agente_decidir(bigint,text,text,text,int,text,text) from public, anon, authenticated;
revoke all on function public.agente_contar(text) from public, anon, authenticated;
grant execute on function public.agente_propor(text,text,text,text,text,int,text,text,text,text,text) to service_role;
grant execute on function public.agente_decidir(bigint,text,text,text,int,text,text) to service_role;
grant execute on function public.agente_contar(text) to service_role;

-- ---------------------------------------------------------------- carga: o que o servidor aprendeu sozinho até 10/12
-- (_central/analista-regras.json: C-APR-1..3 de Senador Canedo, que hoje entram no Analista sem aprovação)
select public.agente_propor('nova', null, 'SC',
  $q$O sentido da inclinação transversal da calçada pública está indicado no desenho da calçada (seta de caimento). A prefeitura passou a exigir este item em parecer de correção.$q$,
  'Calçada', 2, 'Aprendida sozinha pelo servidor em 03/12/2026 (era C-APR-1).', 'parecer', 'C-APR-1',
  $q$Apresentar sentido de inclinação transversal da calçada pública$q$, 'servidor (carga da fase 2)')
where not exists (select 1 from public.agente_proposta where origem_ref = 'C-APR-1');
select public.agente_propor('nova', null, 'SC',
  $q$Piso tátil desenhado centralizado na faixa livre da calçada (eixo do piso tátil coincidindo com o eixo da faixa livre), e não encostado na faixa de serviço nem na faixa de acesso.$q$,
  'Calçada', 2, 'Aprendida sozinha pelo servidor em 10/12/2026 (era C-APR-2).', 'parecer', 'C-APR-2',
  $q$Centralizar piso tátil com faixa livre da calçada$q$, 'servidor (carga da fase 2)')
where not exists (select 1 from public.agente_proposta where origem_ref = 'C-APR-2');
select public.agente_propor('nova', null, 'SC',
  $q$O tipo de cobertura/fechamento escrito nos cortes (laje, forro, tipo de telha) é compatível com o indicado na planta de cobertura. Não pode constar um material no texto do corte e outro na cobertura.$q$,
  'Cortes e fachadas', 2, 'Aprendida sozinha pelo servidor em 10/12/2026 (era C-APR-3).', 'parecer', 'C-APR-3',
  $q$Verificar texto nos cortes: tipo de acabamento laje, na planta de cobertura foi indicado telha fibrocimento$q$, 'servidor (carga da fase 2)')
where not exists (select 1 from public.agente_proposta where origem_ref = 'C-APR-3');

-- contagem dos despachos lidos até 10/12 (só sobe, nunca desce)
update public.agente_regra r set vezes_vista = greatest(r.vezes_vista, c.n)
  from (values ('C-REC-2',4),('C-COR-5',1),('C-IMP-4',1),('C-FAC-1',1),('C-IMP-6',1),('C-CAR-1',1)) as c(id, n)
 where r.id = c.id;

commit;
