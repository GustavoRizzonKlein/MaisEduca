-- =============================================================================
-- MaisEduca · Dados de demonstração
-- Rode no SQL Editor do Supabase (uma vez). Tudo o que for criado aqui fica
-- registrado em demo.registros, e o script remove_demo.sql apaga só isso.
--
-- Cria:
--   • 12 alunos novos (2 por turma), ligados aos responsáveis que já existem
--   • chamadas em todos os dias letivos de 03/08/2026 até hoje, em todas as turmas
--   • ~45 ocorrências e elogios espalhados pelo semestre
--   • 9 comunicados (escola, turma e aluno), incluindo pendente e rejeitado,
--     com leituras/confirmações dos responsáveis
--   • notificações para responsáveis (geradas pelos próprios gatilhos do banco)
--     e alertas para a Direção
-- Não cria usuários de login: usa os perfis que já existem.
-- =============================================================================

create schema if not exists demo;
revoke all on schema demo from public, anon, authenticated;

create table if not exists demo.registros (
  tabela text not null,
  id uuid not null,
  primary key (tabela, id)
);

do $$
declare
  v_inicio date := date '2026-08-03';
  v_fim date := current_date;
  v_feriados date[] := array[date '2026-09-07', date '2026-10-12', date '2026-11-02', date '2026-11-20'];
  v_direcao uuid;
  v_responsaveis uuid[];
  v_turmas uuid[];
  v_novos text[] := array[
    'Alice Ferreira', 'Bernardo Lima', 'Cecília Rocha', 'Davi Martins',
    'Eduarda Gomes', 'Felipe Carvalho', 'Giovana Ribeiro', 'Heitor Almeida',
    'Isabela Teixeira', 'Lorenzo Barbosa', 'Manuela Pinto', 'Nicolas Cardoso'
  ];
  v_aluno uuid;
  v_dia date;
  v_chamada uuid;
  v_turma record;
  v_reg record;
  v_r double precision;
  v_status text;
  v_baixa uuid[];
  v_com uuid;
  v_oc uuid;
  v_i int;
  v_autor uuid;
  v_ocorrencias text[][] := array[
    array['comportamento','baixa','Conversou bastante durante a explicação e precisou ser chamado a atenção duas vezes.'],
    array['comportamento','media','Usou o celular durante a avaliação de Matemática.'],
    array['comportamento','alta','Discussão com colega no intervalo; os dois foram encaminhados à coordenação.'],
    array['comportamento','baixa','Chegou à aula de Educação Física sem o uniforme.'],
    array['pedagogica','media','Não entregou o trabalho de Ciências sobre o sistema solar.'],
    array['pedagogica','baixa','Esqueceu o material de Português pela terceira vez na semana.'],
    array['pedagogica','media','Dificuldade em frações; sugerido reforço no contraturno.'],
    array['pedagogica','alta','Nota abaixo da média em três disciplinas no bimestre.'],
    array['saude','media','Reclamou de dor de cabeça e ficou na enfermaria até o responsável buscar.'],
    array['saude','baixa','Pequeno corte no joelho durante o recreio; feito curativo.'],
    array['saude','alta','Crise alérgica leve após o lanche; responsável avisado por telefone.'],
    array['outro','baixa','Perdeu a jaqueta do uniforme; está nos achados e perdidos.'],
    array['outro','baixa','Autorização do passeio ao museu ainda não foi devolvida.'],
    array['elogio','baixa','Participou muito bem da feira de ciências e explicou o projeto com clareza.'],
    array['elogio','baixa','Ajudou um colega novo a se enturmar e a conhecer a escola.'],
    array['elogio','baixa','Melhor redação da turma no concurso interno de textos.'],
    array['elogio','baixa','Excelente evolução em Matemática neste bimestre.'],
    array['elogio','baixa','Representou a turma no campeonato de xadrez e ficou em 2º lugar.']
  ];
begin
  select id into v_direcao from public.profiles where role = 'direcao' order by nome limit 1;
  if v_direcao is null then
    raise exception 'Nenhum perfil da Direção encontrado.';
  end if;

  select array_agg(id order by nome) into v_responsaveis from public.profiles where role = 'responsavel';
  if v_responsaveis is null then
    raise exception 'Nenhum perfil de Responsável encontrado (cada aluno precisa de um).';
  end if;

  select array_agg(id order by nome) into v_turmas from public.turmas;
  if v_turmas is null then
    raise exception 'Nenhuma turma encontrada.';
  end if;

  if exists (select 1 from demo.registros) then
    raise exception 'Os dados de demonstração já foram criados. Rode remove_demo.sql antes de rodar de novo.';
  end if;

  -- 1) Alunos novos (2 por turma) ------------------------------------------------
  for v_i in 1 .. array_length(v_novos, 1) loop
    insert into public.alunos (nome, turma_id)
    values (v_novos[v_i], v_turmas[((v_i - 1) % array_length(v_turmas, 1)) + 1])
    returning id into v_aluno;
    insert into public.responsavel_alunos (responsavel_id, aluno_id)
    values (v_responsaveis[((v_i - 1) % array_length(v_responsaveis, 1)) + 1], v_aluno);
    insert into demo.registros values ('alunos', v_aluno);
  end loop;

  -- Três alunos com frequência baixa (para os alertas de < 75%)
  select array_agg(id) into v_baixa
  from (select id from public.alunos order by md5(id::text) limit 3) s;

  -- 2) Chamadas em todos os dias letivos -----------------------------------------
  for v_turma in select id from public.turmas loop
    v_dia := v_inicio;
    while v_dia <= v_fim loop
      if extract(isodow from v_dia) between 1 and 5 and not (v_dia = any (v_feriados)) then
        v_chamada := null;
        insert into public.chamadas (turma_id, data, professor_id, created_at, updated_at)
        values (
          v_turma.id, v_dia,
          coalesce((select professor_id from public.professor_turmas where turma_id = v_turma.id limit 1), v_direcao),
          v_dia + time '08:15', v_dia + time '08:15'
        )
        on conflict (turma_id, data) do nothing
        returning id into v_chamada;

        if v_chamada is not null then
          insert into demo.registros values ('chamadas', v_chamada);
          for v_reg in select id from public.alunos where turma_id = v_turma.id loop
            v_r := random();
            if v_reg.id = any (v_baixa) then
              v_status := case when v_r < 0.24 then 'falta' when v_r < 0.29 then 'justificada'
                               when v_r < 0.37 then 'atraso' else 'presente' end;
            else
              v_status := case when v_r < 0.035 then 'falta' when v_r < 0.05 then 'justificada'
                               when v_r < 0.09 then 'atraso' else 'presente' end;
            end if;
            insert into public.chamada_registros (chamada_id, aluno_id, status)
            values (v_chamada, v_reg.id, v_status);
          end loop;
        end if;
      end if;
      v_dia := v_dia + 1;
    end loop;
  end loop;

  -- 3) Ocorrências e elogios (os gatilhos já avisam os responsáveis) ---------------
  for v_i in 1 .. 45 loop
    select a.id, a.turma_id into v_reg
    from public.alunos a order by random() limit 1;

    v_dia := v_fim - (floor(random() * (v_fim - v_inicio)))::int;
    while extract(isodow from v_dia) > 5 loop v_dia := v_dia - 1; end loop;

    v_autor := coalesce(
      (select professor_id from public.professor_turmas where turma_id = v_reg.turma_id order by random() limit 1),
      v_direcao
    );

    insert into public.ocorrencias (aluno_id, autor_id, tipo, gravidade, descricao, data, ciente_em, resolvida, created_at)
    select v_reg.id, v_autor, o[1], o[2], o[3], v_dia,
           case when v_dia < v_fim - 3 and random() < 0.7 then v_dia + time '19:30' end,
           (o[1] <> 'elogio' and v_dia < v_fim - 10 and random() < 0.6),
           v_dia + time '10:00' + (random() * interval '5 hours')
    from (select v_ocorrencias[1 + floor(random() * array_length(v_ocorrencias, 1))::int:1 + floor(random() * 0)::int] as x) s,
         lateral (select v_ocorrencias[1 + floor(random() * array_length(v_ocorrencias, 1))::int][1:3] as o) t
    returning id into v_oc;
    insert into demo.registros values ('ocorrencias', v_oc);
  end loop;

  -- 4) Comunicados -----------------------------------------------------------------
  -- (status nasce 'pendente' no SQL Editor; aprovamos logo em seguida e notificamos)
  for v_reg in
    select * from (values
      (1,  'Reunião de pais e mestres – 2º semestre', 'Convidamos todos os responsáveis para a reunião de encerramento do semestre, sexta-feira (18/12) às 19h, no auditório. Será apresentado o balanço do ano letivo.', 'escola', true, 'aprovado', 3),
      (2,  'Recesso escolar de fim de ano', 'As aulas terminam em 18/12. O recesso vai de 21/12 a 01/02/2027. A secretaria funciona em horário reduzido (8h às 12h) até 23/12.', 'escola', false, 'aprovado', 6),
      (3,  'Festa junina adiada: Arraiá da Primavera', 'Nosso arraiá acontece no sábado, 26/09, das 14h às 18h. Cada turma ficará responsável por uma barraca; contamos com a ajuda das famílias!', 'escola', true, 'aprovado', 82),
      (4,  'Passeio ao Museu de Ciências', 'No dia 10/12 a turma visitará o Museu de Ciências. Saída às 8h e retorno às 12h30. Enviar a autorização assinada até 04/12.', 'turma', true, 'aprovado', 14),
      (5,  'Prova de recuperação de Matemática', 'A prova de recuperação será na quinta-feira, 17/12, no 2º horário. Conteúdo: frações, porcentagem e equações do 1º grau.', 'turma', true, 'aprovado', 5),
      (6,  'Campanha do agasalho', 'Estamos arrecadando agasalhos em bom estado até o fim do mês. A caixa de coleta fica na entrada principal.', 'escola', false, 'aprovado', 45),
      (7,  'Acompanhamento pedagógico', 'Gostaríamos de agendar uma conversa sobre o desempenho recente. Por favor, entre em contato com a coordenação para marcar um horário.', 'aluno', true, 'aprovado', 9),
      (8,  'Ensaio da apresentação de Natal', 'A turma fará ensaios extras na terça e quarta, das 13h30 às 14h30. Os alunos podem almoçar na escola.', 'turma', false, 'pendente', 1),
      (9,  'Troca de horário da Educação Física', 'Aviso sobre mudança de horário das aulas de Educação Física a partir da próxima semana.', 'turma', false, 'rejeitado', 2)
    ) as c(ordem, titulo, corpo, alcance, exige, status, dias_atras)
  loop
    insert into public.comunicados (autor_id, titulo, corpo, aluno_id, turma_id, exige_confirmacao, created_at)
    values (
      case when v_reg.status = 'aprovado' and v_reg.alcance = 'escola' then v_direcao
           else coalesce((select professor_id from public.professor_turmas order by random() limit 1), v_direcao) end,
      v_reg.titulo, v_reg.corpo,
      case when v_reg.alcance = 'aluno' then (select id from public.alunos where id = any (v_baixa) limit 1) end,
      case when v_reg.alcance = 'turma' then v_turmas[1 + (v_reg.ordem % array_length(v_turmas, 1))] end,
      v_reg.exige,
      (v_fim - v_reg.dias_atras) + time '09:00'
    )
    returning id into v_com;
    insert into demo.registros values ('comunicados', v_com);

    if v_reg.status = 'aprovado' then
      update public.comunicados
        set status = 'aprovado', aprovado_em = (v_fim - v_reg.dias_atras) + time '09:30'
        where id = v_com;
      perform public.notificar_comunicado(v_com);

      -- leituras: comunicados mais antigos foram lidos por quase todos
      insert into public.comunicado_leituras (comunicado_id, user_id, lido_em, confirmado_em)
      select v_com, d.responsavel_id,
             (v_fim - v_reg.dias_atras) + time '12:00' + random() * interval '30 hours',
             case when v_reg.exige and random() < 0.8 then (v_fim - v_reg.dias_atras) + time '20:00' + random() * interval '40 hours' end
      from public.comunicado_destinatarios(v_com) d
      where random() < case when v_reg.dias_atras > 7 then 0.95 else 0.55 end;
    elsif v_reg.status = 'rejeitado' then
      update public.comunicados
        set status = 'rejeitado', motivo_rejeicao = 'Falta informar os novos dias e horários. Ajuste e envie novamente.'
        where id = v_com;
    end if;
  end loop;

  -- 5) Notificações: data igual à do registro de origem e antigas marcadas como lidas --
  update public.notificacoes n
    set created_at = o.created_at
    from public.ocorrencias o
    where n.dados ->> 'ocorrencia_id' = o.id::text
      and o.id in (select id from demo.registros where tabela = 'ocorrencias');

  update public.notificacoes n
    set created_at = c.aprovado_em
    from public.comunicados c
    where n.dados ->> 'comunicado_id' = c.id::text
      and c.id in (select id from demo.registros where tabela = 'comunicados');

  -- Avisos de falta das últimas duas semanas
  for v_reg in
    select cr.aluno_id, a.nome, ch.data, ra.responsavel_id
    from public.chamada_registros cr
    join public.chamadas ch on ch.id = cr.chamada_id
    join public.alunos a on a.id = cr.aluno_id
    join public.responsavel_alunos ra on ra.aluno_id = cr.aluno_id
    where cr.status = 'falta' and ch.data >= v_fim - 14
      and ch.id in (select id from demo.registros where tabela = 'chamadas')
  loop
    perform public.enqueue_notificacao(
      v_reg.responsavel_id, 'frequencia', 'Falta registrada',
      format('%s faltou à aula em %s.', v_reg.nome, to_char(v_reg.data, 'DD/MM/YYYY')),
      jsonb_build_object('aluno_id', v_reg.aluno_id)
    );
    update public.notificacoes set created_at = v_reg.data + time '08:20'
      where id = (select id from public.notificacoes where user_id = v_reg.responsavel_id
                  order by created_at desc limit 1)
        and created_at > now() - interval '1 minute';
  end loop;

  -- Alertas para a Direção: frequência baixa e comunicado aguardando aprovação
  for v_reg in select p.id as user_id from public.profiles p where p.role = 'direcao' loop
    insert into public.notificacoes (user_id, tipo, titulo, corpo, dados, created_at)
    select v_reg.user_id, 'frequencia', 'Frequência abaixo de 75%',
           format('%s está com frequência abaixo do mínimo neste semestre.', a.nome),
           jsonb_build_object('aluno_id', a.id), now() - (row_number() over ()) * interval '1 day'
    from public.alunos a where a.id = any (v_baixa);

    insert into public.notificacoes (user_id, tipo, titulo, corpo, dados, created_at)
    select v_reg.user_id, 'comunicado', 'Comunicado aguardando aprovação', c.titulo,
           jsonb_build_object('comunicado_id', c.id), c.created_at
    from public.comunicados c
    where c.status = 'pendente' and c.id in (select id from demo.registros where tabela = 'comunicados');

    insert into public.notificacoes (user_id, tipo, titulo, corpo, dados, created_at)
    select v_reg.user_id, 'ocorrencia', 'Ocorrência de gravidade alta',
           format('Registro sobre %s em %s.', a.nome, to_char(o.data, 'DD/MM/YYYY')),
           jsonb_build_object('aluno_id', o.aluno_id, 'ocorrencia_id', o.id), o.created_at
    from public.ocorrencias o join public.alunos a on a.id = o.aluno_id
    where o.gravidade = 'alta' and o.id in (select id from demo.registros where tabela = 'ocorrencias');
  end loop;

  -- Tudo com mais de 3 dias aparece como lido
  update public.notificacoes set lida_em = created_at + interval '2 hours'
    where lida_em is null and created_at < now() - interval '3 days';

  raise notice 'Pronto: % alunos, % chamadas, % ocorrências, % comunicados de demonstração.',
    (select count(*) from demo.registros where tabela = 'alunos'),
    (select count(*) from demo.registros where tabela = 'chamadas'),
    (select count(*) from demo.registros where tabela = 'ocorrencias'),
    (select count(*) from demo.registros where tabela = 'comunicados');
end;
$$;
