import { getSupabase } from '@/lib/supabase';
import type {
  ChamadaRegistroInput,
  Comunicado,
  HistoricoPresenca,
  LeituraResumo,
  Notificacao,
  NotificacaoPreferencias,
  Ocorrencia,
  OcorrenciaTipo,
  Gravidade,
  PresencaStatus,
  RelatorioLinha,
} from '@/types/records';

function throwIfError(error: { message: string } | null, fallback: string) {
  if (error) throw new Error(error.message || fallback);
}

async function currentUserId(): Promise<string> {
  const { data } = await getSupabase().auth.getUser();
  if (!data.user) throw new Error('Sessão expirada. Entre novamente.');
  return data.user.id;
}

// ---------------------------------------------------------------- Chamada
export async function getChamada(
  turmaId: string,
  data: string,
): Promise<Record<string, { status: PresencaStatus; observacao: string | null }> | null> {
  const supabase = getSupabase();
  const { data: chamada, error } = await supabase
    .from('chamadas')
    .select('id')
    .eq('turma_id', turmaId)
    .eq('data', data)
    .maybeSingle();
  throwIfError(error, 'Não foi possível carregar a chamada.');
  if (!chamada) return null;
  const { data: registros, error: regError } = await supabase
    .from('chamada_registros')
    .select('aluno_id, status, observacao')
    .eq('chamada_id', chamada.id);
  throwIfError(regError, 'Não foi possível carregar os registros da chamada.');
  return Object.fromEntries((registros ?? []).map((r) => [r.aluno_id, { status: r.status, observacao: r.observacao }]));
}

export async function salvarChamada(turmaId: string, data: string, registros: ChamadaRegistroInput[]): Promise<void> {
  const { error } = await getSupabase().rpc('salvar_chamada', {
    p_turma_id: turmaId,
    p_data: data,
    p_registros: registros,
  });
  throwIfError(error, 'Não foi possível salvar a chamada.');
}

export async function listHistoricoPresenca(alunoId: string): Promise<HistoricoPresenca[]> {
  const { data, error } = await getSupabase()
    .from('chamada_registros')
    .select('status, observacao, chamadas!inner(data, turmas(nome))')
    .eq('aluno_id', alunoId);
  throwIfError(error, 'Não foi possível carregar o histórico de presença.');
  type Row = {
    status: PresencaStatus;
    observacao: string | null;
    chamadas: { data: string; turmas: { nome: string } | null };
  };
  return ((data ?? []) as unknown as Row[])
    .map((row) => ({
      data: row.chamadas.data,
      turma_nome: row.chamadas.turmas?.nome ?? null,
      status: row.status,
      observacao: row.observacao,
    }))
    .sort((a, b) => b.data.localeCompare(a.data));
}

// ---------------------------------------------------------- Notificações
export async function savePushToken(token: string, platform: string): Promise<void> {
  const userId = await currentUserId();
  const { error } = await getSupabase()
    .from('push_tokens')
    .upsert({ token, user_id: userId, platform, updated_at: new Date().toISOString() });
  throwIfError(error, 'Não foi possível registrar o aparelho para notificações.');
}

export async function removePushToken(token: string): Promise<void> {
  await getSupabase().from('push_tokens').delete().eq('token', token);
}

export async function saveWebPushSubscription(subscription: PushSubscriptionJSON & { endpoint: string }): Promise<void> {
  const { error } = await getSupabase().rpc('registrar_web_push', {
    p_endpoint: subscription.endpoint,
    p_p256dh: subscription.keys?.p256dh,
    p_auth: subscription.keys?.auth,
    p_user_agent: typeof navigator !== 'undefined' ? navigator.userAgent : null,
  });
  throwIfError(error, 'Não foi possível registrar este navegador para notificações.');
}

export async function removeWebPushSubscription(endpoint: string): Promise<void> {
  await getSupabase().from('web_push_subscriptions').delete().eq('endpoint', endpoint);
}

export async function listNotificacoes(): Promise<Notificacao[]> {
  const { data, error } = await getSupabase()
    .from('notificacoes')
    .select('id, tipo, titulo, corpo, dados, lida_em, created_at')
    .order('created_at', { ascending: false })
    .limit(100);
  throwIfError(error, 'Não foi possível carregar as notificações.');
  return data ?? [];
}

export async function marcarNotificacoesLidas(ids?: string[]): Promise<void> {
  let query = getSupabase().from('notificacoes').update({ lida_em: new Date().toISOString() }).is('lida_em', null);
  if (ids) query = query.in('id', ids);
  const { error } = await query;
  throwIfError(error, 'Não foi possível marcar as notificações como lidas.');
}

const DEFAULT_PREFS: NotificacaoPreferencias = { frequencia: true, comunicados: true, ocorrencias: true };

export async function getPreferencias(): Promise<NotificacaoPreferencias> {
  const { data, error } = await getSupabase()
    .from('notificacao_preferencias')
    .select('frequencia, comunicados, ocorrencias')
    .maybeSingle();
  throwIfError(error, 'Não foi possível carregar suas preferências.');
  return data ?? DEFAULT_PREFS;
}

export async function savePreferencias(prefs: NotificacaoPreferencias): Promise<void> {
  const userId = await currentUserId();
  const { error } = await getSupabase()
    .from('notificacao_preferencias')
    .upsert({ user_id: userId, ...prefs, updated_at: new Date().toISOString() });
  throwIfError(error, 'Não foi possível salvar suas preferências.');
}

// ------------------------------------------------------------ Comunicados
export async function listComunicados(): Promise<Comunicado[]> {
  const supabase = getSupabase();
  const userId = await currentUserId();
  const [{ data, error }, { data: leituras, error: leiturasError }] = await Promise.all([
    supabase.from('comunicados').select('*').order('created_at', { ascending: false }),
    supabase.from('comunicado_leituras').select('comunicado_id, lido_em, confirmado_em').eq('user_id', userId),
  ]);
  throwIfError(error, 'Não foi possível carregar os comunicados.');
  throwIfError(leiturasError, 'Não foi possível carregar as leituras.');
  const byId = new Map((leituras ?? []).map((l) => [l.comunicado_id, l]));
  return (data ?? []).map((c) => {
    const leitura = byId.get(c.id);
    return { ...c, minhaLeitura: leitura ? { lido_em: leitura.lido_em, confirmado_em: leitura.confirmado_em } : null };
  });
}

export async function createComunicado(input: {
  titulo: string;
  corpo: string;
  aluno_id: string | null;
  turma_id: string | null;
  exige_confirmacao: boolean;
}): Promise<void> {
  const userId = await currentUserId();
  const { error } = await getSupabase()
    .from('comunicados')
    .insert({ ...input, titulo: input.titulo.trim(), corpo: input.corpo.trim(), autor_id: userId });
  throwIfError(error, 'Não foi possível enviar o comunicado.');
}

export async function moderarComunicado(id: string, aprovar: boolean, motivo?: string): Promise<void> {
  const { error } = await getSupabase().rpc('moderar_comunicado', {
    p_comunicado_id: id,
    p_aprovar: aprovar,
    p_motivo: motivo ?? null,
  });
  throwIfError(error, 'Não foi possível moderar o comunicado.');
}

/** Registra a leitura (abrir) e, se `confirmar`, a confirmação explícita. */
export async function registrarLeitura(comunicadoId: string, confirmar: boolean): Promise<void> {
  const userId = await currentUserId();
  const now = new Date().toISOString();
  const row: Record<string, string> = { comunicado_id: comunicadoId, user_id: userId };
  if (confirmar) row.confirmado_em = now;
  const { error } = await getSupabase()
    .from('comunicado_leituras')
    .upsert(row, { onConflict: 'comunicado_id,user_id', ignoreDuplicates: !confirmar });
  throwIfError(error, 'Não foi possível registrar a leitura.');
}

export async function resumoLeitura(comunicadoId: string): Promise<LeituraResumo[]> {
  const { data, error } = await getSupabase().rpc('comunicado_resumo_leitura', { p_comunicado_id: comunicadoId });
  throwIfError(error, 'Não foi possível carregar quem leu o comunicado.');
  return data ?? [];
}

// ------------------------------------------------------------ Ocorrências
export async function listOcorrencias(alunoId?: string): Promise<Ocorrencia[]> {
  let query = getSupabase().from('ocorrencias').select('*').order('data', { ascending: false });
  if (alunoId) query = query.eq('aluno_id', alunoId);
  const { data, error } = await query;
  throwIfError(error, 'Não foi possível carregar as ocorrências.');
  return data ?? [];
}

export async function createOcorrencia(input: {
  aluno_id: string;
  tipo: OcorrenciaTipo;
  gravidade: Gravidade;
  descricao: string;
  data: string;
}): Promise<void> {
  const userId = await currentUserId();
  const { error } = await getSupabase()
    .from('ocorrencias')
    .insert({ ...input, descricao: input.descricao.trim(), autor_id: userId });
  throwIfError(error, 'Não foi possível registrar a ocorrência.');
}

export async function marcarOcorrenciaCiente(id: string): Promise<void> {
  const { error } = await getSupabase().from('ocorrencias').update({ ciente_em: new Date().toISOString() }).eq('id', id);
  throwIfError(error, 'Não foi possível registrar a ciência.');
}

export async function setOcorrenciaResolvida(id: string, resolvida: boolean): Promise<void> {
  const { error } = await getSupabase().from('ocorrencias').update({ resolvida }).eq('id', id);
  throwIfError(error, 'Não foi possível atualizar a ocorrência.');
}

export async function deleteOcorrencia(id: string): Promise<void> {
  const { error } = await getSupabase().from('ocorrencias').delete().eq('id', id);
  throwIfError(error, 'Não foi possível excluir a ocorrência.');
}

// ------------------------------------------------------------- Relatórios
export async function relatorioFrequencia(inicio: string, fim: string): Promise<RelatorioLinha[]> {
  const { data, error } = await getSupabase().rpc('relatorio_frequencia', { p_inicio: inicio, p_fim: fim });
  throwIfError(error, 'Não foi possível gerar o relatório.');
  return ((data ?? []) as RelatorioLinha[]).map((row) => ({
    ...row,
    aulas: Number(row.aulas),
    presencas: Number(row.presencas),
    faltas: Number(row.faltas),
    justificadas: Number(row.justificadas),
    atrasos: Number(row.atrasos),
    ocorrencias: Number(row.ocorrencias),
  }));
}
