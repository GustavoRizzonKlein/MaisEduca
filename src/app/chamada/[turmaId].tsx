import { useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Avatar,
  Button,
  Card,
  Chip,
  DayStrip,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  UnauthorizedState,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth-context';
import { addDays, formatWeekRange, getStartOfWeek, getWeekDays, todayKey } from '@/lib/dates';
import { getChamada, salvarChamada } from '@/services/records-service';
import { listAlunosByTurma, listTurmas } from '@/services/school-service';
import { can } from '@/types/auth';
import { PRESENCA_META, PRESENCA_STATUS, type PresencaStatus } from '@/types/records';
import type { Aluno, Turma } from '@/types/school';

/**
 * SCRUM-30: Registro de Chamada/Frequência.
 * Ao salvar, a RPC `salvar_chamada` grava tudo de forma atômica e dispara a
 * rotina que avisa os responsáveis sobre faltas (SCRUM-31/32).
 */
export default function ChamadaScreen() {
  const { turmaId: routeTurmaId } = useLocalSearchParams<{ turmaId: string | string[] }>();
  const turmaId = Array.isArray(routeTurmaId) ? routeTurmaId[0] : routeTurmaId;
  const { user } = useAuth();
  const [data, setData] = useState(todayKey());
  const [turma, setTurma] = useState<Turma | null>(null);
  const [alunos, setAlunos] = useState<Aluno[]>([]);
  const [statusPorAluno, setStatusPorAluno] = useState<Record<string, PresencaStatus>>({});
  const [jaRegistrada, setJaRegistrada] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [weekStart, setWeekStart] = useState(() => getStartOfWeek(new Date()));
  const weekDays = useMemo(() => getWeekDays(weekStart), [weekStart]);
  const isCurrentWeek = weekDays.includes(todayKey()) || weekDays[0] > todayKey();

  function selectDay(day: string) {
    if (day > todayKey()) return; // Não é possível registrar chamada futura.
    setData(day);
  }

  useEffect(() => {
    if (!turmaId) return;
    let active = true;
    (async () => {
      try {
        setLoading(true);
        setError(null);
        setFeedback(null);
        const [turmas, lista, existente] = await Promise.all([
          listTurmas(),
          listAlunosByTurma(turmaId),
          getChamada(turmaId, data),
        ]);
        if (!active) return;
        setTurma(turmas.find((t) => t.id === turmaId) ?? null);
        setAlunos(lista);
        setJaRegistrada(existente !== null);
        // Padrão: todos presentes; o professor marca só as exceções.
        setStatusPorAluno(
          Object.fromEntries(lista.map((aluno) => [aluno.id, existente?.[aluno.id]?.status ?? 'presente'])),
        );
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar a chamada.');
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [turmaId, data, reloadKey]);

  if (!user || !can(user.role, 'frequencia:registrar')) return <UnauthorizedState />;

  const contagem = PRESENCA_STATUS.map((status) => ({
    status,
    total: alunos.filter((aluno) => statusPorAluno[aluno.id] === status).length,
  }));

  async function handleSave() {
    if (!turmaId) return;
    setSaving(true);
    setFeedback(null);
    try {
      await salvarChamada(
        turmaId,
        data,
        alunos.map((aluno) => ({ aluno_id: aluno.id, status: statusPorAluno[aluno.id] ?? 'presente' })),
      );
      setJaRegistrada(true);
      const faltas = contagem.find((c) => c.status === 'falta')?.total ?? 0;
      setFeedback({
        tone: 'success',
        message:
          faltas > 0
            ? `Chamada salva. Os responsáveis de ${faltas} ${faltas === 1 ? 'aluno ausente serão avisados' : 'alunos ausentes serão avisados'}.`
            : 'Chamada salva com todos presentes.',
      });
    } catch (saveError) {
      setFeedback({ tone: 'error', message: saveError instanceof Error ? saveError.message : 'Não foi possível salvar.' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <Screen
      edges={['top', 'left', 'right', 'bottom']}
      header={
        <PageHeader
          title="Chamada"
          subtitle={turma ? `${turma.nome}${jaRegistrada ? ' · já registrada' : ''}` : 'Carregando...'}
          showBack
          backFallback="/professor/turmas">
          <DayStrip
            days={weekDays}
            selectedDate={data}
            onSelect={selectDay}
            weekLabel={formatWeekRange(weekStart)}
            onPreviousWeek={() => {
              const previous = addDays(weekStart, -7);
              setWeekStart(previous);
              setData(getWeekDays(previous)[0]);
            }}
            onNextWeek={() => {
              if (isCurrentWeek) return;
              const next = addDays(weekStart, 7);
              setWeekStart(next);
              const nextDays = getWeekDays(next).filter((day) => day <= todayKey());
              setData(nextDays[nextDays.length - 1] ?? todayKey());
            }}
          />
        </PageHeader>
      }>
      {loading ? (
        <LoadingState rows={5} label="Carregando alunos" />
      ) : error ? (
        <ErrorState message={error} onRetry={() => setReloadKey((key) => key + 1)} />
      ) : alunos.length === 0 ? (
        <EmptyState icon="students" tone="green" title="Turma sem alunos" description="Nenhum aluno vinculado a esta turma." />
      ) : (
        <>
          <Card style={styles.summary}>
            {contagem.map(({ status, total }) => (
              <View key={status} style={styles.summaryItem}>
                <ThemedText type="title">{total}</ThemedText>
                <ThemedText type="caption" themeColor="textSecondary">{PRESENCA_META[status].label}</ThemedText>
              </View>
            ))}
          </Card>

          <View style={styles.bulk}>
            <Button
              title="Todos presentes"
              size="small"
              variant="outline"
              icon="checkCircle"
              onPress={() => setStatusPorAluno(Object.fromEntries(alunos.map((a) => [a.id, 'presente' as const])))}
            />
          </View>

          <View style={styles.list}>
            {alunos.map((aluno) => (
              <Card key={aluno.id} style={styles.row}>
                <View style={styles.rowHeader}>
                  <Avatar name={aluno.nome} />
                  <ThemedText type="subtitle" style={styles.flex}>{aluno.nome}</ThemedText>
                </View>
                <View style={styles.chips}>
                  {PRESENCA_STATUS.map((status) => (
                    <Chip
                      key={status}
                      label={PRESENCA_META[status].label}
                      selected={statusPorAluno[aluno.id] === status}
                      onPress={() => setStatusPorAluno((current) => ({ ...current, [aluno.id]: status }))}
                    />
                  ))}
                </View>
              </Card>
            ))}
          </View>

          {feedback ? <Notice tone={feedback.tone} message={feedback.message} /> : null}
          <Button
            title={jaRegistrada ? 'Atualizar chamada' : 'Salvar chamada'}
            icon="attendance"
            onPress={handleSave}
            loading={saving}
            fullWidth
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  summary: { flexDirection: 'row', justifyContent: 'space-around' },
  summaryItem: { alignItems: 'center', gap: Spacing.half },
  bulk: { flexDirection: 'row', justifyContent: 'flex-end' },
  list: { gap: Spacing.two },
  row: { gap: Spacing.two },
  rowHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  flex: { flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
