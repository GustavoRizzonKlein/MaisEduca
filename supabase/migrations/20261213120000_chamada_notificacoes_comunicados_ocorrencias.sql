-- SCRUM-30/31/32/33/14/49/27/24/20/23
-- Chamada (frequência), notificações (in-app + push), comunicados com
-- confirmação de leitura, ocorrências e relatórios.

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
create or replace function public.can_teach_class(p_class_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    public.current_app_role() = 'direcao'
    or (
      public.current_app_role() = 'professor'
      and exists (
        select 1 from public.professor_turmas pt
        where pt.turma_id = p_class_id and pt.professor_id = (select auth.uid())
      )
    );
$$;

create or replace function public.can_write_student(p_student_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.current_app_role() in ('direcao', 'professor', 'apoio')
    and public.can_access_student(p_student_id);
$$;

revoke all on function public.can_teach_class(uuid) from public, anon;
revoke all on function public.can_write_student(uuid) from public, anon;
grant execute on function public.can_teach_class(uuid) to authenticated;
grant execute on function public.can_write_student(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Chamada / frequência (SCRUM-30, SCRUM-33)
-- ---------------------------------------------------------------------------
create table if not exists public.chamadas (
  id uuid primary key default gen_random_uuid(),
  turma_id uuid not null references public.turmas (id) on delete cascade,
  data date not null,
  professor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (turma_id, data)
);

create table if not exists public.chamada_registros (
  chamada_id uuid not null references public.chamadas (id) on delete cascade,
  aluno_id uuid not null references public.alunos (id) on delete cascade,
  status text not null check (status in ('presente', 'falta', 'justificada', 'atraso')),
  observacao text,
  primary key (chamada_id, aluno_id)
);
create index if not exists chamada_registros_aluno_idx on public.chamada_registros (aluno_id);

alter table public.chamadas enable row level security;
alter table public.chamada_registros enable row level security;
revoke all on public.chamadas, public.chamada_registros from anon, public;
grant select on public.chamadas, public.chamada_registros to authenticated;

drop policy if exists chamadas_select on public.chamadas;
create policy chamadas_select on public.chamadas
  for select to authenticated using (public.can_access_class(turma_id));

drop policy if exists chamada_registros_select on public.chamada_registros;
create policy chamada_registros_select on public.chamada_registros
  for select to authenticated using (public.can_access_student(aluno_id));

-- ---------------------------------------------------------------------------
-- Notificações in-app + tokens de push (SCRUM-14, SCRUM-32, SCRUM-49)
-- ---------------------------------------------------------------------------
create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  platform text,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on public.push_tokens (user_id);

create table if not exists public.notificacao_preferencias (
  user_id uuid primary key references auth.users (id) on delete cascade,
  frequencia boolean not null default true,
  comunicados boolean not null default true,
  ocorrencias boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.notificacoes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  tipo text not null check (tipo in ('frequencia', 'comunicado', 'ocorrencia')),
  titulo text not null,
  corpo text not null,
  dados jsonb not null default '{}'::jsonb,
  lida_em timestamptz,
  push_enviado_em timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notificacoes_user_idx on public.notificacoes (user_id, created_at desc);

alter table public.push_tokens enable row level security;
alter table public.notificacao_preferencias enable row level security;
alter table public.notificacoes enable row level security;
revoke all on public.push_tokens, public.notificacao_preferencias, public.notificacoes from anon, public;
grant select, insert, update, delete on public.push_tokens, public.notificacao_preferencias to authenticated;
grant select, update on public.notificacoes to authenticated;

drop policy if exists push_tokens_own on public.push_tokens;
create policy push_tokens_own on public.push_tokens
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists notificacao_preferencias_own on public.notificacao_preferencias;
create policy notificacao_preferencias_own on public.notificacao_preferencias
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

drop policy if exists notificacoes_own_select on public.notificacoes;
create policy notificacoes_own_select on public.notificacoes
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists notificacoes_own_update on public.notificacoes;
create policy notificacoes_own_update on public.notificacoes
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Só o próprio usuário pode marcar como lida; o resto da linha é imutável.
create or replace function public.notificacoes_only_mark_read()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (select auth.role()) = 'authenticated' then
    new.user_id := old.user_id;
    new.tipo := old.tipo;
    new.titulo := old.titulo;
    new.corpo := old.corpo;
    new.dados := old.dados;
    new.push_enviado_em := old.push_enviado_em;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;
drop trigger if exists notificacoes_only_mark_read on public.notificacoes;
create trigger notificacoes_only_mark_read
  before update on public.notificacoes
  for each row execute function public.notificacoes_only_mark_read();

-- Cria a notificação respeitando as preferências do destinatário.
create or replace function public.enqueue_notificacao(
  p_user_id uuid,
  p_tipo text,
  p_titulo text,
  p_corpo text,
  p_dados jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pref public.notificacao_preferencias;
begin
  select * into v_pref from public.notificacao_preferencias where user_id = p_user_id;
  if found and (
    (p_tipo = 'frequencia' and not v_pref.frequencia)
    or (p_tipo = 'comunicado' and not v_pref.comunicados)
    or (p_tipo = 'ocorrencia' and not v_pref.ocorrencias)
  ) then
    return;
  end if;
  insert into public.notificacoes (user_id, tipo, titulo, corpo, dados)
  values (p_user_id, p_tipo, p_titulo, p_corpo, coalesce(p_dados, '{}'::jsonb));
end;
$$;
revoke all on function public.enqueue_notificacao(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Salvar chamada + rotina pós-salvamento (SCRUM-30, SCRUM-31)
-- Atômica: grava a chamada e enfileira avisos de falta para os responsáveis.
-- O envio push é feito pela Edge Function `send-push` (Database Webhook em
-- INSERT de public.notificacoes) — ver supabase/README.md.
-- ---------------------------------------------------------------------------
create or replace function public.salvar_chamada(
  p_turma_id uuid,
  p_data date,
  p_registros jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_chamada_id uuid;
  v_turma_nome text;
  v_reg jsonb;
  v_aluno_id uuid;
  v_status text;
  v_prev text;
  v_aluno_nome text;
  v_resp uuid;
begin
  if not public.can_teach_class(p_turma_id) then
    raise exception 'Você não pode registrar a chamada desta turma.' using errcode = '42501';
  end if;
  if p_data is null or p_data > current_date then
    raise exception 'Informe uma data válida (não futura) para a chamada.' using errcode = '22023';
  end if;

  select nome into v_turma_nome from public.turmas where id = p_turma_id;

  insert into public.chamadas (turma_id, data, professor_id)
  values (p_turma_id, p_data, (select auth.uid()))
  on conflict (turma_id, data)
    do update set professor_id = excluded.professor_id, updated_at = now()
  returning id into v_chamada_id;

  for v_reg in select * from jsonb_array_elements(coalesce(p_registros, '[]'::jsonb)) loop
    v_aluno_id := (v_reg ->> 'aluno_id')::uuid;
    v_status := v_reg ->> 'status';

    if not exists (select 1 from public.alunos where id = v_aluno_id and turma_id = p_turma_id) then
      raise exception 'Aluno % não pertence a esta turma.', v_aluno_id using errcode = '22023';
    end if;

    select status into v_prev from public.chamada_registros
    where chamada_id = v_chamada_id and aluno_id = v_aluno_id;

    insert into public.chamada_registros (chamada_id, aluno_id, status, observacao)
    values (v_chamada_id, v_aluno_id, v_status, nullif(btrim(v_reg ->> 'observacao'), ''))
    on conflict (chamada_id, aluno_id)
      do update set status = excluded.status, observacao = excluded.observacao;

    -- Avisa o responsável só quando a falta é nova (evita duplicar ao reeditar).
    if v_status = 'falta' and v_prev is distinct from 'falta' then
      select nome into v_aluno_nome from public.alunos where id = v_aluno_id;
      for v_resp in select responsavel_id from public.responsavel_alunos where aluno_id = v_aluno_id loop
        perform public.enqueue_notificacao(
          v_resp,
          'frequencia',
          'Falta registrada',
          format('%s foi marcado(a) como ausente em %s (%s).', v_aluno_nome, to_char(p_data, 'DD/MM/YYYY'), v_turma_nome),
          jsonb_build_object('aluno_id', v_aluno_id, 'chamada_id', v_chamada_id, 'data', p_data)
        );
      end loop;
    end if;
  end loop;

  return v_chamada_id;
end;
$$;
revoke all on function public.salvar_chamada(uuid, date, jsonb) from public, anon;
grant execute on function public.salvar_chamada(uuid, date, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Comunicados com aprovação e confirmação de leitura (SCRUM-27)
-- Destino: aluno específico (aviso individual), turma inteira ou escola toda.
-- ---------------------------------------------------------------------------
create table if not exists public.comunicados (
  id uuid primary key default gen_random_uuid(),
  autor_id uuid references public.profiles (id) on delete set null,
  titulo text not null check (length(btrim(titulo)) > 0),
  corpo text not null check (length(btrim(corpo)) > 0),
  aluno_id uuid references public.alunos (id) on delete cascade,
  turma_id uuid references public.turmas (id) on delete cascade,
  exige_confirmacao boolean not null default true,
  status text not null default 'pendente' check (status in ('pendente', 'aprovado', 'rejeitado')),
  motivo_rejeicao text,
  aprovado_em timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.comunicado_leituras (
  comunicado_id uuid not null references public.comunicados (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  lido_em timestamptz not null default now(),
  confirmado_em timestamptz,
  primary key (comunicado_id, user_id)
);

-- Destinatários (responsáveis) de um comunicado.
create or replace function public.comunicado_destinatarios(p_comunicado_id uuid)
returns table (responsavel_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select distinct ra.responsavel_id
  from public.comunicados c
  join public.alunos a on
    (c.aluno_id is not null and a.id = c.aluno_id)
    or (c.aluno_id is null and c.turma_id is not null and a.turma_id = c.turma_id)
    or (c.aluno_id is null and c.turma_id is null)
  join public.responsavel_alunos ra on ra.aluno_id = a.id
  where c.id = p_comunicado_id;
$$;
revoke all on function public.comunicado_destinatarios(uuid) from public, anon;
grant execute on function public.comunicado_destinatarios(uuid) to authenticated;

create or replace function public.can_view_comunicado(p_comunicado_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.comunicados c
    where c.id = p_comunicado_id
      and (
        public.current_app_role() = 'direcao'
        or c.autor_id = (select auth.uid())
        or (
          c.status = 'aprovado'
          and (
            (c.aluno_id is not null and public.can_access_student(c.aluno_id))
            or (c.aluno_id is null and c.turma_id is not null and public.can_access_class(c.turma_id))
            or (c.aluno_id is null and c.turma_id is null)
          )
        )
      )
  );
$$;
revoke all on function public.can_view_comunicado(uuid) from public, anon;
grant execute on function public.can_view_comunicado(uuid) to authenticated;

alter table public.comunicados enable row level security;
alter table public.comunicado_leituras enable row level security;
revoke all on public.comunicados, public.comunicado_leituras from anon, public;
grant select, insert on public.comunicados to authenticated;
grant select, insert, update on public.comunicado_leituras to authenticated;

drop policy if exists comunicados_select on public.comunicados;
create policy comunicados_select on public.comunicados
  for select to authenticated using (public.can_view_comunicado(id));

drop policy if exists comunicados_insert on public.comunicados;
create policy comunicados_insert on public.comunicados
  for insert to authenticated
  with check (
    autor_id = (select auth.uid())
    and public.current_app_role() in ('direcao', 'professor', 'apoio')
    and (
      (aluno_id is not null and public.can_write_student(aluno_id))
      or (aluno_id is null and turma_id is not null and public.can_teach_class(turma_id))
      or (aluno_id is null and turma_id is null and public.current_app_role() = 'direcao')
    )
  );

drop policy if exists comunicado_leituras_select on public.comunicado_leituras;
create policy comunicado_leituras_select on public.comunicado_leituras
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or public.current_app_role() = 'direcao'
    or exists (
      select 1 from public.comunicados c
      where c.id = comunicado_id and c.autor_id = (select auth.uid())
    )
  );

drop policy if exists comunicado_leituras_write on public.comunicado_leituras;
create policy comunicado_leituras_write on public.comunicado_leituras
  for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_view_comunicado(comunicado_id));

drop policy if exists comunicado_leituras_update on public.comunicado_leituras;
create policy comunicado_leituras_update on public.comunicado_leituras
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Comunicados da Direção já nascem aprovados; dos demais ficam pendentes.
create or replace function public.comunicados_before_insert()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_app_role() = 'direcao' then
    new.status := 'aprovado';
    new.aprovado_em := now();
  else
    new.status := 'pendente';
    new.aprovado_em := null;
  end if;
  new.motivo_rejeicao := null;
  return new;
end;
$$;
drop trigger if exists comunicados_before_insert on public.comunicados;
create trigger comunicados_before_insert
  before insert on public.comunicados
  for each row execute function public.comunicados_before_insert();

create or replace function public.notificar_comunicado(p_comunicado_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_titulo text;
  v_resp uuid;
begin
  select titulo into v_titulo from public.comunicados where id = p_comunicado_id and status = 'aprovado';
  if not found then return; end if;
  for v_resp in select responsavel_id from public.comunicado_destinatarios(p_comunicado_id) loop
    perform public.enqueue_notificacao(
      v_resp, 'comunicado', 'Novo comunicado', v_titulo,
      jsonb_build_object('comunicado_id', p_comunicado_id)
    );
  end loop;
end;
$$;
revoke all on function public.notificar_comunicado(uuid) from public, anon, authenticated;

create or replace function public.comunicados_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'aprovado' then
    perform public.notificar_comunicado(new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists comunicados_after_insert on public.comunicados;
create trigger comunicados_after_insert
  after insert on public.comunicados
  for each row execute function public.comunicados_after_insert();

create or replace function public.moderar_comunicado(
  p_comunicado_id uuid,
  p_aprovar boolean,
  p_motivo text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_app_role() <> 'direcao' then
    raise exception 'Apenas a Direção pode aprovar comunicados.' using errcode = '42501';
  end if;
  update public.comunicados
  set status = case when p_aprovar then 'aprovado' else 'rejeitado' end,
      aprovado_em = case when p_aprovar then now() else null end,
      motivo_rejeicao = case when p_aprovar then null else nullif(btrim(p_motivo), '') end
  where id = p_comunicado_id and status = 'pendente';
  if not found then
    raise exception 'Comunicado não encontrado ou já moderado.' using errcode = 'P0002';
  end if;
  if p_aprovar then
    perform public.notificar_comunicado(p_comunicado_id);
  end if;
end;
$$;
revoke all on function public.moderar_comunicado(uuid, boolean, text) from public, anon;
grant execute on function public.moderar_comunicado(uuid, boolean, text) to authenticated;

-- Resumo de leitura para autor/Direção.
create or replace function public.comunicado_resumo_leitura(p_comunicado_id uuid)
returns table (responsavel_id uuid, nome text, lido_em timestamptz, confirmado_em timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.comunicados c
    where c.id = p_comunicado_id
      and (public.current_app_role() = 'direcao' or c.autor_id = (select auth.uid()))
  ) then
    raise exception 'Sem permissão para ver as leituras deste comunicado.' using errcode = '42501';
  end if;
  return query
    select d.responsavel_id, p.nome, l.lido_em, l.confirmado_em
    from public.comunicado_destinatarios(p_comunicado_id) d
    join public.profiles p on p.id = d.responsavel_id
    left join public.comunicado_leituras l
      on l.comunicado_id = p_comunicado_id and l.user_id = d.responsavel_id
    order by p.nome;
end;
$$;
revoke all on function public.comunicado_resumo_leitura(uuid) from public, anon;
grant execute on function public.comunicado_resumo_leitura(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Ocorrências (SCRUM-24)
-- ---------------------------------------------------------------------------
create table if not exists public.ocorrencias (
  id uuid primary key default gen_random_uuid(),
  aluno_id uuid not null references public.alunos (id) on delete cascade,
  autor_id uuid references public.profiles (id) on delete set null,
  tipo text not null check (tipo in ('comportamento', 'saude', 'pedagogica', 'elogio', 'outro')),
  gravidade text not null default 'baixa' check (gravidade in ('baixa', 'media', 'alta')),
  descricao text not null check (length(btrim(descricao)) > 0),
  data date not null default current_date,
  ciente_em timestamptz,
  resolvida boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists ocorrencias_aluno_idx on public.ocorrencias (aluno_id, data desc);

alter table public.ocorrencias enable row level security;
revoke all on public.ocorrencias from anon, public;
grant select, insert, update, delete on public.ocorrencias to authenticated;

drop policy if exists ocorrencias_select on public.ocorrencias;
create policy ocorrencias_select on public.ocorrencias
  for select to authenticated using (public.can_access_student(aluno_id));

drop policy if exists ocorrencias_insert on public.ocorrencias;
create policy ocorrencias_insert on public.ocorrencias
  for insert to authenticated
  with check (autor_id = (select auth.uid()) and public.can_write_student(aluno_id));

drop policy if exists ocorrencias_update on public.ocorrencias;
create policy ocorrencias_update on public.ocorrencias
  for update to authenticated
  using (public.can_write_student(aluno_id) or public.can_access_student(aluno_id))
  with check (public.can_access_student(aluno_id));

drop policy if exists ocorrencias_delete on public.ocorrencias;
create policy ocorrencias_delete on public.ocorrencias
  for delete to authenticated
  using (public.current_app_role() = 'direcao' or autor_id = (select auth.uid()));

-- Responsável só pode registrar ciência; equipe edita o restante.
create or replace function public.ocorrencias_before_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if public.current_app_role() = 'responsavel' then
    if new.ciente_em is null then new.ciente_em := now(); end if;
    new.aluno_id := old.aluno_id;
    new.autor_id := old.autor_id;
    new.tipo := old.tipo;
    new.gravidade := old.gravidade;
    new.descricao := old.descricao;
    new.data := old.data;
    new.resolvida := old.resolvida;
  else
    new.ciente_em := old.ciente_em;
  end if;
  new.created_at := old.created_at;
  return new;
end;
$$;
drop trigger if exists ocorrencias_before_update on public.ocorrencias;
create trigger ocorrencias_before_update
  before update on public.ocorrencias
  for each row execute function public.ocorrencias_before_update();

create or replace function public.ocorrencias_after_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_aluno_nome text;
  v_resp uuid;
begin
  select nome into v_aluno_nome from public.alunos where id = new.aluno_id;
  for v_resp in select responsavel_id from public.responsavel_alunos where aluno_id = new.aluno_id loop
    perform public.enqueue_notificacao(
      v_resp, 'ocorrencia',
      case when new.tipo = 'elogio' then 'Novo elogio' else 'Nova ocorrência' end,
      format('Registro sobre %s em %s.', v_aluno_nome, to_char(new.data, 'DD/MM/YYYY')),
      jsonb_build_object('aluno_id', new.aluno_id, 'ocorrencia_id', new.id)
    );
  end loop;
  return null;
end;
$$;
drop trigger if exists ocorrencias_after_insert on public.ocorrencias;
create trigger ocorrencias_after_insert
  after insert on public.ocorrencias
  for each row execute function public.ocorrencias_after_insert();

-- ---------------------------------------------------------------------------
-- Relatórios (SCRUM-20, SCRUM-23) — respeita o RLS por perfil.
-- ---------------------------------------------------------------------------
create or replace function public.relatorio_frequencia(p_inicio date, p_fim date)
returns table (
  aluno_id uuid,
  aluno_nome text,
  turma_id uuid,
  turma_nome text,
  aulas bigint,
  presencas bigint,
  faltas bigint,
  justificadas bigint,
  atrasos bigint,
  ocorrencias bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    a.id,
    a.nome,
    t.id,
    t.nome,
    count(cr.aluno_id),
    count(cr.aluno_id) filter (where cr.status = 'presente'),
    count(cr.aluno_id) filter (where cr.status = 'falta'),
    count(cr.aluno_id) filter (where cr.status = 'justificada'),
    count(cr.aluno_id) filter (where cr.status = 'atraso'),
    (
      select count(*) from public.ocorrencias o
      where o.aluno_id = a.id and o.data between p_inicio and p_fim and o.tipo <> 'elogio'
    )
  from public.alunos a
  left join public.turmas t on t.id = a.turma_id
  left join public.chamadas c on c.turma_id = a.turma_id and c.data between p_inicio and p_fim
  left join public.chamada_registros cr on cr.chamada_id = c.id and cr.aluno_id = a.id
  group by a.id, a.nome, t.id, t.nome
  order by t.nome nulls last, a.nome;
$$;
revoke all on function public.relatorio_frequencia(date, date) from public, anon;
grant execute on function public.relatorio_frequencia(date, date) to authenticated;
