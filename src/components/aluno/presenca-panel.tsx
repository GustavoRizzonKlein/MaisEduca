import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Badge, Card, Chip, EmptyState, ErrorState, IconContainer, LoadingState } from '@/components/ui';
import { Spacing, Tones } from '@/constants/theme';
import { formatLongDate } from '@/lib/dates';
import { listHistoricoPresenca } from '@/services/records-service';
import { PRESENCA_META, percentualFrequencia, type HistoricoPresenca } from '@/types/records';

type Filtro = 'todos' | 'faltas';

/** SCRUM-33: histórico de presença/faltas do aluno (visão do aluno/responsável e da equipe). */
export function PresencaPanel({ alunoId }: { alunoId: string }) {
  const [historico, setHistorico] = useState<HistoricoPresenca[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todos');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setHistorico(await listHistoricoPresenca(alunoId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar a presença.');
    } finally {
      setLoading(false);
    }
  }, [alunoId]);

  useEffect(() => {
    void load();
  }, [load]);

  const resumo = useMemo(() => {
    const faltas = historico.filter((h) => h.status === 'falta').length;
    return {
      aulas: historico.length,
      faltas,
      atrasos: historico.filter((h) => h.status === 'atraso').length,
      justificadas: historico.filter((h) => h.status === 'justificada').length,
      percentual: percentualFrequencia({ aulas: historico.length, faltas }),
    };
  }, [historico]);

  if (loading) return <LoadingState rows={3} label="Carregando presença" />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (historico.length === 0) {
    return (
      <EmptyState
        icon="attendance"
        tone="green"
        title="Nenhuma chamada registrada"
        description="Quando o professor registrar a chamada, a presença aparecerá aqui."
      />
    );
  }

  const visiveis = filtro === 'faltas' ? historico.filter((h) => h.status !== 'presente') : historico;
  const percentTone = resumo.percentual !== null && resumo.percentual < 75 ? 'pink' : 'green';

  return (
    <View style={styles.wrap}>
      <Card style={styles.summary}>
        <View style={[styles.percent, { backgroundColor: Tones[percentTone].light }]}>
          <ThemedText type="display" style={{ color: Tones[percentTone].ink }}>{resumo.percentual ?? '–'}%</ThemedText>
          <ThemedText type="caption" style={{ color: Tones[percentTone].ink }}>Frequência</ThemedText>
        </View>
        <View style={styles.summaryNumbers}>
          <ThemedText type="small">{resumo.aulas} aulas registradas</ThemedText>
          <ThemedText type="small">{resumo.faltas} {resumo.faltas === 1 ? 'falta' : 'faltas'}</ThemedText>
          <ThemedText type="small">{resumo.justificadas} justificadas · {resumo.atrasos} atrasos</ThemedText>
        </View>
      </Card>
      {resumo.percentual !== null && resumo.percentual < 75 ? (
        <Badge label="Frequência abaixo de 75%" tone="pink" icon="warning" />
      ) : null}

      <View style={styles.filters}>
        <Chip label="Todos os dias" selected={filtro === 'todos'} onPress={() => setFiltro('todos')} />
        <Chip label="Só ausências e atrasos" selected={filtro === 'faltas'} onPress={() => setFiltro('faltas')} />
      </View>

      {visiveis.length === 0 ? (
        <ThemedText type="small" themeColor="textSecondary">Nenhuma ausência registrada. 🎉</ThemedText>
      ) : (
        visiveis.map((item) => {
          const meta = PRESENCA_META[item.status];
          return (
            <Card key={`${item.data}-${item.turma_nome}`} style={styles.row}>
              <IconContainer icon={meta.icon} tone={meta.tone} size="small" />
              <View style={styles.flex}>
                <ThemedText type="smallBold">{formatLongDate(item.data)}</ThemedText>
                {item.observacao ? <ThemedText type="caption" themeColor="textSecondary">{item.observacao}</ThemedText> : null}
              </View>
              <Badge label={meta.label} tone={meta.tone} />
            </Card>
          );
        })
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  summary: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  percent: { alignItems: 'center', padding: Spacing.three, borderRadius: 16, minWidth: 104 },
  summaryNumbers: { flex: 1, gap: Spacing.half },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  flex: { flex: 1, gap: Spacing.half },
});
