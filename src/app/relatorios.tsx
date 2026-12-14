import { router, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, Share, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { DaySummaryCard } from '@/components/home/home-widgets';
import {
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  SectionHeader,
  UnauthorizedState,
} from '@/components/ui';
import { Palette, Radius, Spacing, Tones } from '@/constants/theme';
import { useAuth } from '@/contexts/auth-context';
import { addDays, formatDate } from '@/lib/dates';
import { relatorioFrequencia } from '@/services/records-service';
import { can } from '@/types/auth';
import { percentualFrequencia, type RelatorioLinha } from '@/types/records';

type Periodo = '30d' | 'mes' | 'semestre' | 'ano';

const PERIODOS: { value: Periodo; label: string }[] = [
  { value: '30d', label: 'Últimos 30 dias' },
  { value: 'mes', label: 'Este mês' },
  { value: 'semestre', label: 'Semestre' },
  { value: 'ano', label: 'Ano letivo' },
];

const LIMITE_ALERTA = 75;

function intervalo(periodo: Periodo): { inicio: string; fim: string } {
  const hoje = new Date();
  const fim = formatDate(hoje);
  switch (periodo) {
    case '30d':
      return { inicio: formatDate(addDays(hoje, -30)), fim };
    case 'mes':
      return { inicio: formatDate(new Date(hoje.getFullYear(), hoje.getMonth(), 1)), fim };
    case 'semestre':
      return { inicio: formatDate(new Date(hoje.getFullYear(), hoje.getMonth() < 6 ? 0 : 6, 1)), fim };
    case 'ano':
      return { inicio: formatDate(new Date(hoje.getFullYear(), 0, 1)), fim };
  }
}

function csvEscape(value: string | number | null) {
  const text = value === null ? '' : String(value);
  return /[";\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** CSV com `;` (padrão do Excel em pt-BR) e BOM para acentuação correta. */
function toCsv(linhas: RelatorioLinha[]) {
  const header = ['Aluno', 'Turma', 'Aulas', 'Presenças', 'Faltas', 'Justificadas', 'Atrasos', 'Frequência (%)', 'Ocorrências'];
  const rows = linhas.map((l) => [
    l.aluno_nome,
    l.turma_nome,
    l.aulas,
    l.presencas,
    l.faltas,
    l.justificadas,
    l.atrasos,
    percentualFrequencia(l),
    l.ocorrencias,
  ]);
  return '﻿' + [header, ...rows].map((row) => row.map(csvEscape).join(';')).join('\n');
}

/**
 * SCRUM-20: Painel de Desempenho e Relatórios.
 * SCRUM-23: relatórios visualizáveis no app e exportáveis (CSV).
 * Os dados respeitam o RLS: Direção vê a escola, Professor vê suas turmas.
 */
export default function RelatoriosScreen() {
  const { user } = useAuth();
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [turmaId, setTurmaId] = useState<string | null>(null);
  const [linhas, setLinhas] = useState<RelatorioLinha[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [exportMsg, setExportMsg] = useState<{ tone: 'success' | 'error'; message: string } | null>(null);

  const { inicio, fim } = intervalo(periodo);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setLinhas(await relatorioFrequencia(inicio, fim));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível gerar o relatório.');
    } finally {
      setLoading(false);
    }
  }, [inicio, fim]);

  useEffect(() => {
    void load();
  }, [load]);

  const turmas = useMemo(() => {
    const map = new Map<string, string>();
    linhas.forEach((l) => l.turma_id && map.set(l.turma_id, l.turma_nome ?? 'Turma'));
    return [...map.entries()].map(([id, nome]) => ({ id, nome }));
  }, [linhas]);

  const filtradas = turmaId ? linhas.filter((l) => l.turma_id === turmaId) : linhas;

  const totais = useMemo(() => {
    const aulas = filtradas.reduce((sum, l) => sum + l.aulas, 0);
    const faltas = filtradas.reduce((sum, l) => sum + l.faltas, 0);
    return {
      frequencia: percentualFrequencia({ aulas, faltas }),
      faltas,
      ocorrencias: filtradas.reduce((sum, l) => sum + l.ocorrencias, 0),
      emAlerta: filtradas.filter((l) => {
        const p = percentualFrequencia(l);
        return p !== null && p < LIMITE_ALERTA;
      }),
    };
  }, [filtradas]);

  const porTurma = useMemo(
    () =>
      turmas.map((t) => {
        const doTurma = linhas.filter((l) => l.turma_id === t.id);
        const aulas = doTurma.reduce((s, l) => s + l.aulas, 0);
        const faltas = doTurma.reduce((s, l) => s + l.faltas, 0);
        return { ...t, alunos: doTurma.length, frequencia: percentualFrequencia({ aulas, faltas }) };
      }),
    [turmas, linhas],
  );

  if (!user || !can(user.role, 'relatorios:view')) return <UnauthorizedState />;

  async function exportar() {
    setExportMsg(null);
    const csv = toCsv(filtradas);
    const nome = `relatorio-frequencia-${inicio}-a-${fim}.csv`;
    try {
      if (Platform.OS === 'web') {
        const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
        const link = document.createElement('a');
        link.href = url;
        link.download = nome;
        link.click();
        URL.revokeObjectURL(url);
      } else {
        await Share.share({ title: nome, message: csv });
      }
      setExportMsg({ tone: 'success', message: 'Relatório exportado em CSV (abre no Excel/Planilhas).' });
    } catch (e) {
      setExportMsg({ tone: 'error', message: e instanceof Error ? e.message : 'Não foi possível exportar.' });
    }
  }

  return (
    <Screen
      edges={['top', 'left', 'right', 'bottom']}
      onRefresh={load}
      refreshing={loading && linhas.length > 0}
      header={
        <PageHeader
          title="Relatórios"
          subtitle={`${new Date(`${inicio}T00:00`).toLocaleDateString('pt-BR')} a ${new Date(`${fim}T00:00`).toLocaleDateString('pt-BR')}`}
          showBack
          action={filtradas.length > 0 ? { icon: 'share', accessibilityLabel: 'Exportar CSV', onPress: () => void exportar() } : undefined}>
          <View style={styles.chips}>
            {PERIODOS.map((p) => (
              <Chip key={p.value} label={p.label} selected={periodo === p.value} onPress={() => setPeriodo(p.value)} />
            ))}
          </View>
          {turmas.length > 1 ? (
            <View style={styles.chips}>
              <Chip label="Todas as turmas" selected={turmaId === null} onPress={() => setTurmaId(null)} />
              {turmas.map((t) => (
                <Chip key={t.id} label={t.nome} selected={turmaId === t.id} onPress={() => setTurmaId(t.id)} />
              ))}
            </View>
          ) : null}
        </PageHeader>
      }>
      {exportMsg ? <Notice tone={exportMsg.tone} message={exportMsg.message} /> : null}

      {loading && linhas.length === 0 ? (
        <LoadingState rows={4} label="Gerando relatório" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : filtradas.length === 0 ? (
        <EmptyState icon="chart" tone="blue" title="Sem dados no período" description="Registre chamadas para acompanhar a frequência." />
      ) : (
        <>
          <DaySummaryCard
            title="Visão geral"
            metrics={[
              { label: 'Frequência média', value: totais.frequencia ?? 0, icon: 'attendance', tone: 'green' },
              { label: 'Faltas', value: totais.faltas, icon: 'close', tone: 'pink' },
              { label: 'Ocorrências', value: totais.ocorrencias, icon: 'warning', tone: 'yellow' },
            ]}
          />

          {totais.emAlerta.length > 0 ? (
            <Notice
              tone="error"
              message={`${totais.emAlerta.length} ${totais.emAlerta.length === 1 ? 'aluno está' : 'alunos estão'} com frequência abaixo de ${LIMITE_ALERTA}%.`}
            />
          ) : null}

          {!turmaId && porTurma.length > 1 ? (
            <>
              <SectionHeader title="Por turma" />
              <Card style={styles.card}>
                {porTurma.map((t) => (
                  <Barra key={t.id} label={`${t.nome} (${t.alunos})`} percent={t.frequencia} onPress={() => setTurmaId(t.id)} />
                ))}
              </Card>
            </>
          ) : null}

          <SectionHeader title="Por aluno" />
          <Card style={styles.card}>
            {[...filtradas]
              .sort((a, b) => (percentualFrequencia(a) ?? 101) - (percentualFrequencia(b) ?? 101))
              .map((l) => (
                <Barra
                  key={l.aluno_id}
                  label={l.aluno_nome}
                  detail={`${l.faltas} faltas · ${l.atrasos} atrasos · ${l.ocorrencias} ocorrências`}
                  percent={percentualFrequencia(l)}
                  onPress={() => router.push(`/alunos/${l.aluno_id}` as Href)}
                />
              ))}
          </Card>

          <Button title="Exportar CSV" icon="share" variant="secondary" onPress={() => void exportar()} fullWidth />
        </>
      )}
    </Screen>
  );
}

function Barra({ label, detail, percent, onPress }: { label: string; detail?: string; percent: number | null; onPress?: () => void }) {
  const tone = percent === null ? 'neutral' : percent < LIMITE_ALERTA ? 'pink' : percent < 90 ? 'yellow' : 'green';
  return (
    <Card padded={false} onPress={onPress} accessibilityLabel={`${label}, frequência ${percent ?? 'sem dados'}%`} style={styles.barRow}>
      <View style={styles.barHeader}>
        <ThemedText type="smallBold" style={styles.flex} numberOfLines={1}>{label}</ThemedText>
        <ThemedText type="smallBold" style={{ color: Tones[tone].ink }}>{percent === null ? '–' : `${percent}%`}</ThemedText>
      </View>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${percent ?? 0}%`, backgroundColor: Tones[tone].primary }]} />
      </View>
      {detail ? <ThemedText type="caption" themeColor="textMuted">{detail}</ThemedText> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  card: { gap: Spacing.two },
  barRow: { gap: Spacing.one, padding: Spacing.two, borderWidth: 0 },
  barHeader: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
  track: { height: 8, borderRadius: Radius.pill, backgroundColor: Palette.borderSoft, overflow: 'hidden' },
  fill: { height: '100%', borderRadius: Radius.pill },
});
