import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Badge,
  BottomSheet,
  Button,
  Card,
  Chip,
  ConfirmDialog,
  EmptyState,
  ErrorState,
  Input,
  LoadingState,
  Notice,
} from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth-context';
import { formatLongDate, todayKey } from '@/lib/dates';
import {
  createOcorrencia,
  deleteOcorrencia,
  listOcorrencias,
  marcarOcorrenciaCiente,
  setOcorrenciaResolvida,
} from '@/services/records-service';
import { can } from '@/types/auth';
import {
  GRAVIDADE_META,
  GRAVIDADES,
  OCORRENCIA_TIPO_LABEL,
  OCORRENCIA_TIPOS,
  type Gravidade,
  type Ocorrencia,
  type OcorrenciaTipo,
} from '@/types/records';

/**
 * SCRUM-24: Gestão de Ocorrências.
 * Equipe registra/resolve; responsável é notificado e confirma ciência.
 */
export function OcorrenciasPanel({ alunoId }: { alunoId: string }) {
  const { user } = useAuth();
  const [ocorrencias, setOcorrencias] = useState<Ocorrencia[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [toDelete, setToDelete] = useState<Ocorrencia | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const canRegister = can(user?.role, 'ocorrencias:registrar');
  const isResponsavel = user?.role === 'responsavel';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setOcorrencias(await listOcorrencias(alunoId));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar as ocorrências.');
    } finally {
      setLoading(false);
    }
  }, [alunoId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(action: () => Promise<void>) {
    setActionError(null);
    try {
      await action();
      await load();
    } catch (e) {
      setActionError(e instanceof Error ? e.message : 'Não foi possível concluir a ação.');
    }
  }

  return (
    <View style={styles.wrap}>
      {canRegister ? <Button title="Registrar ocorrência" icon="plus" variant="secondary" onPress={() => setFormOpen(true)} /> : null}
      {actionError ? <Notice tone="error" message={actionError} /> : null}

      {loading ? (
        <LoadingState rows={3} label="Carregando ocorrências" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : ocorrencias.length === 0 ? (
        <EmptyState icon="notes" tone="yellow" title="Nenhuma ocorrência" description="Registros de comportamento, saúde, aprendizagem e elogios aparecerão aqui." />
      ) : (
        ocorrencias.map((o) => (
          <Card key={o.id} style={styles.card}>
            <View style={styles.badges}>
              <Badge label={OCORRENCIA_TIPO_LABEL[o.tipo]} tone={o.tipo === 'elogio' ? 'green' : 'purple'} />
              {o.tipo !== 'elogio' ? (
                <Badge label={`Gravidade ${GRAVIDADE_META[o.gravidade].label.toLowerCase()}`} tone={GRAVIDADE_META[o.gravidade].tone} />
              ) : null}
              {o.resolvida ? <Badge label="Resolvida" tone="neutral" icon="check" /> : null}
            </View>
            <ThemedText type="caption" themeColor="textMuted">{formatLongDate(o.data)}</ThemedText>
            <ThemedText>{o.descricao}</ThemedText>
            <ThemedText type="caption" themeColor={o.ciente_em ? 'textSecondary' : 'textMuted'}>
              {o.ciente_em
                ? `Responsável ciente em ${new Date(o.ciente_em).toLocaleDateString('pt-BR')}`
                : 'Aguardando ciência do responsável'}
            </ThemedText>
            <View style={styles.actions}>
              {isResponsavel && !o.ciente_em ? (
                <Button title="Estou ciente" size="small" icon="check" onPress={() => void run(() => marcarOcorrenciaCiente(o.id))} />
              ) : null}
              {canRegister ? (
                <Button
                  title={o.resolvida ? 'Reabrir' : 'Marcar resolvida'}
                  size="small"
                  variant="outline"
                  onPress={() => void run(() => setOcorrenciaResolvida(o.id, !o.resolvida))}
                />
              ) : null}
              {canRegister && (user?.role === 'direcao' || o.autor_id === user?.id) ? (
                <Button title="Excluir" size="small" variant="danger" icon="trash" onPress={() => setToDelete(o)} />
              ) : null}
            </View>
          </Card>
        ))
      )}

      <OcorrenciaForm
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        onSave={async (input) => {
          await createOcorrencia({ ...input, aluno_id: alunoId });
          setFormOpen(false);
          await load();
        }}
      />

      <ConfirmDialog
        visible={toDelete !== null}
        title="Excluir ocorrência?"
        message="O registro será removido permanentemente."
        confirmLabel="Excluir"
        confirmVariant="danger"
        icon="trash"
        tone="danger"
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          const target = toDelete;
          setToDelete(null);
          if (target) void run(() => deleteOcorrencia(target.id));
        }}
      />
    </View>
  );
}

function OcorrenciaForm({
  visible,
  onClose,
  onSave,
}: {
  visible: boolean;
  onClose: () => void;
  onSave: (input: { tipo: OcorrenciaTipo; gravidade: Gravidade; descricao: string; data: string }) => Promise<void>;
}) {
  const [tipo, setTipo] = useState<OcorrenciaTipo>('comportamento');
  const [gravidade, setGravidade] = useState<Gravidade>('baixa');
  const [descricao, setDescricao] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!descricao.trim()) {
      setError('Descreva o que aconteceu.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave({ tipo, gravidade, descricao, data: todayKey() });
      setDescricao('');
      setTipo('comportamento');
      setGravidade('baixa');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível salvar.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <BottomSheet
      visible={visible}
      title="Nova ocorrência"
      onClose={onClose}
      footer={<Button title="Registrar e avisar responsável" icon="send" onPress={submit} loading={saving} fullWidth />}>
      <ThemedText type="smallBold">Tipo</ThemedText>
      <View style={styles.chips}>
        {OCORRENCIA_TIPOS.map((t) => (
          <Chip key={t} label={OCORRENCIA_TIPO_LABEL[t]} selected={tipo === t} onPress={() => setTipo(t)} />
        ))}
      </View>
      {tipo !== 'elogio' ? (
        <>
          <ThemedText type="smallBold">Gravidade</ThemedText>
          <View style={styles.chips}>
            {GRAVIDADES.map((g) => (
              <Chip key={g} label={GRAVIDADE_META[g].label} selected={gravidade === g} onPress={() => setGravidade(g)} />
            ))}
          </View>
        </>
      ) : null}
      <Input label="Descrição" required multiline value={descricao} onChangeText={setDescricao} placeholder="O que aconteceu?" error={error} />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing.three },
  card: { gap: Spacing.two },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
});
