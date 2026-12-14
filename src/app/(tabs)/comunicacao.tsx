import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  BottomSheet,
  Button,
  Card,
  Chip,
  EmptyState,
  ErrorState,
  FloatingActionButton,
  Input,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  Select,
  StatusBadge,
} from '@/components/ui';
import { Palette, Spacing } from '@/constants/theme';
import { useAuth } from '@/contexts/auth-context';
import { useStudents } from '@/hooks/use-students';
import {
  createComunicado,
  listComunicados,
  moderarComunicado,
  registrarLeitura,
  resumoLeitura,
} from '@/services/records-service';
import { can, canApproveComunicados } from '@/types/auth';
import type { Comunicado, LeituraResumo } from '@/types/records';

type Filtro = 'todos' | 'pendentes' | 'nao-lidos';
type Destino = 'escola' | 'turma' | 'aluno';

/**
 * SCRUM-27: comunicados e avisos individuais com confirmação de leitura.
 * - Equipe envia para um aluno (aviso individual), uma turma ou (Direção) a escola.
 * - Comunicados da equipe passam por aprovação da Direção.
 * - Responsáveis confirmam a leitura; autor e Direção veem quem leu/confirmou.
 */
export default function ComunicacaoScreen() {
  const { user } = useAuth();
  const { students, turmas } = useStudents();
  const [comunicados, setComunicados] = useState<Comunicado[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState<Filtro>('todos');
  const [aberto, setAberto] = useState<Comunicado | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const role = user?.role;
  const canApprove = role ? canApproveComunicados(role) : false;
  const canSend = can(role, 'comunicados:enviar');
  const isResponsavel = role === 'responsavel';

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setComunicados(await listComunicados());
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível carregar os comunicados.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  const nomeAluno = useMemo(() => new Map(students.map((s) => [s.id, s.nome])), [students]);
  const nomeTurma = useMemo(() => new Map(turmas.map((t) => [t.id, t.nome])), [turmas]);

  function destinoLabel(c: Comunicado) {
    if (c.aluno_id) return `Para: ${nomeAluno.get(c.aluno_id) ?? 'aluno'}`;
    if (c.turma_id) return `Turma: ${nomeTurma.get(c.turma_id) ?? 'turma'}`;
    return 'Toda a escola';
  }

  const visiveis = comunicados.filter((c) => {
    if (filtro === 'pendentes') return c.status === 'pendente';
    if (filtro === 'nao-lidos') return c.status === 'aprovado' && !c.minhaLeitura?.confirmado_em;
    return true;
  });
  const pendentes = comunicados.filter((c) => c.status === 'pendente').length;
  const naoLidos = comunicados.filter((c) => c.status === 'aprovado' && !c.minhaLeitura).length;

  async function abrir(c: Comunicado) {
    setAberto(c);
    if (isResponsavel && !c.minhaLeitura) {
      await registrarLeitura(c.id, false).catch(() => undefined);
      void load();
    }
  }

  return (
    <Screen
      onRefresh={load}
      refreshing={loading && comunicados.length > 0}
      overlay={canSend ? <FloatingActionButton accessibilityLabel="Novo comunicado" onPress={() => setFormOpen(true)} /> : null}
      header={
        <PageHeader
          title="Comunicação"
          subtitle={
            isResponsavel && naoLidos > 0
              ? `${naoLidos} ${naoLidos === 1 ? 'comunicado novo' : 'comunicados novos'}`
              : 'Comunicados da escola'
          }>
          <View style={styles.filters}>
            <Chip label="Todos" selected={filtro === 'todos'} onPress={() => setFiltro('todos')} />
            {canApprove ? (
              <Chip
                label={`Pendentes${pendentes ? ` (${pendentes})` : ''}`}
                selected={filtro === 'pendentes'}
                onPress={() => setFiltro('pendentes')}
              />
            ) : null}
            {isResponsavel ? (
              <Chip label="A confirmar" selected={filtro === 'nao-lidos'} onPress={() => setFiltro('nao-lidos')} />
            ) : null}
          </View>
        </PageHeader>
      }>
      {loading && comunicados.length === 0 ? (
        <LoadingState rows={4} label="Carregando comunicados" />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : visiveis.length === 0 ? (
        <EmptyState
          icon="megaphone"
          tone="peach"
          title="Nenhum comunicado"
          description={
            canSend
              ? 'Toque em + para enviar um aviso para um aluno, uma turma ou toda a escola.'
              : 'Os comunicados da escola aparecerão aqui.'
          }
        />
      ) : (
        <View style={styles.list}>
          {visiveis.map((c) => (
            <Card key={c.id} onPress={() => void abrir(c)} accessibilityLabel={`Comunicado ${c.titulo}`} style={styles.card}>
              <View style={styles.badges}>
                {c.status !== 'aprovado' ? <StatusBadge status={c.status} /> : null}
                {isResponsavel && c.status === 'aprovado' ? (
                  <StatusBadge status={c.minhaLeitura ? 'lida' : 'nao-lida'} />
                ) : null}
                {isResponsavel && c.exige_confirmacao && !c.minhaLeitura?.confirmado_em ? (
                  <StatusBadge status="pendente" label="Confirmação pendente" />
                ) : null}
              </View>
              <ThemedText type="subtitle">{c.titulo}</ThemedText>
              <ThemedText type="small" themeColor="textSecondary" numberOfLines={2}>{c.corpo}</ThemedText>
              <ThemedText type="caption" themeColor="textMuted">
                {destinoLabel(c)} · {new Date(c.created_at).toLocaleDateString('pt-BR')}
              </ThemedText>
            </Card>
          ))}
        </View>
      )}

      <ComunicadoDetalhe
        comunicado={aberto}
        destino={aberto ? destinoLabel(aberto) : ''}
        onClose={() => setAberto(null)}
        onChanged={async () => {
          setAberto(null);
          await load();
        }}
      />

      <ComunicadoForm
        visible={formOpen}
        onClose={() => setFormOpen(false)}
        alunos={students.map((s) => ({ value: s.id, label: s.nome, description: s.turmaNome ?? undefined }))}
        turmas={turmas.map((t) => ({ value: t.id, label: t.nome }))}
        canSendEscola={canApprove}
        onSaved={async () => {
          setFormOpen(false);
          await load();
        }}
      />
    </Screen>
  );
}

function ComunicadoDetalhe({
  comunicado,
  destino,
  onClose,
  onChanged,
}: {
  comunicado: Comunicado | null;
  destino: string;
  onClose: () => void;
  onChanged: () => Promise<void>;
}) {
  const { user } = useAuth();
  const [leituras, setLeituras] = useState<LeituraResumo[] | null>(null);
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isResponsavel = user?.role === 'responsavel';
  const isDirecao = user?.role === 'direcao';
  const canSeeLeituras = Boolean(
    comunicado && comunicado.status === 'aprovado' && (isDirecao || comunicado.autor_id === user?.id),
  );

  useEffect(() => {
    setLeituras(null);
    setMotivo('');
    setError(null);
    if (!comunicado || !canSeeLeituras) return;
    resumoLeitura(comunicado.id).then(setLeituras).catch(() => setLeituras([]));
  }, [comunicado, canSeeLeituras]);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await action();
      await onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível concluir.');
    } finally {
      setBusy(false);
    }
  }

  if (!comunicado) return null;

  const footer =
    isDirecao && comunicado.status === 'pendente' ? (
      <View style={styles.row}>
        <Button
          title="Rejeitar"
          variant="danger"
          onPress={() => void run(() => moderarComunicado(comunicado.id, false, motivo))}
          disabled={busy}
          style={styles.flex}
        />
        <Button
          title="Aprovar e enviar"
          variant="success"
          icon="send"
          onPress={() => void run(() => moderarComunicado(comunicado.id, true))}
          loading={busy}
          style={styles.flex}
        />
      </View>
    ) : isResponsavel && comunicado.exige_confirmacao && !comunicado.minhaLeitura?.confirmado_em ? (
      <Button
        title="Confirmar leitura"
        icon="checkCircle"
        onPress={() => void run(() => registrarLeitura(comunicado.id, true))}
        loading={busy}
        fullWidth
      />
    ) : undefined;

  const confirmados = leituras?.filter((l) => l.confirmado_em).length ?? 0;
  const lidos = leituras?.filter((l) => l.lido_em).length ?? 0;

  return (
    <BottomSheet visible title={comunicado.titulo} onClose={onClose} footer={footer}>
      <ThemedText type="caption" themeColor="textMuted">
        {destino} · {new Date(comunicado.created_at).toLocaleString('pt-BR')}
      </ThemedText>
      <ThemedText>{comunicado.corpo}</ThemedText>
      {comunicado.status === 'rejeitado' ? (
        <Notice tone="error" message={`Rejeitado${comunicado.motivo_rejeicao ? `: ${comunicado.motivo_rejeicao}` : '.'}`} />
      ) : null}
      {comunicado.minhaLeitura?.confirmado_em ? (
        <Notice
          tone="success"
          message={`Você confirmou a leitura em ${new Date(comunicado.minhaLeitura.confirmado_em).toLocaleString('pt-BR')}.`}
        />
      ) : null}
      {isDirecao && comunicado.status === 'pendente' ? (
        <Input label="Motivo (se rejeitar)" value={motivo} onChangeText={setMotivo} placeholder="Opcional" />
      ) : null}
      {canSeeLeituras ? (
        <Card style={styles.card}>
          <ThemedText type="subtitle">Leitura pelos responsáveis</ThemedText>
          {leituras === null ? (
            <ThemedText type="small" themeColor="textMuted">Carregando...</ThemedText>
          ) : leituras.length === 0 ? (
            <ThemedText type="small" themeColor="textMuted">Nenhum responsável vinculado aos destinatários.</ThemedText>
          ) : (
            <>
              <ThemedText type="small" themeColor="textSecondary">
                {lidos}/{leituras.length} leram · {confirmados}/{leituras.length} confirmaram
              </ThemedText>
              {leituras.map((l) => (
                <View key={l.responsavel_id} style={styles.row}>
                  <ThemedText type="small" style={styles.flex}>{l.nome}</ThemedText>
                  <StatusBadge
                    status={l.confirmado_em ? 'aprovado' : l.lido_em ? 'lida' : 'nao-lida'}
                    label={l.confirmado_em ? 'Confirmou' : undefined}
                  />
                </View>
              ))}
            </>
          )}
        </Card>
      ) : null}
      {error ? <Notice tone="error" message={error} /> : null}
    </BottomSheet>
  );
}

function ComunicadoForm({
  visible,
  onClose,
  onSaved,
  alunos,
  turmas,
  canSendEscola,
}: {
  visible: boolean;
  onClose: () => void;
  onSaved: () => Promise<void>;
  alunos: { value: string; label: string; description?: string }[];
  turmas: { value: string; label: string }[];
  canSendEscola: boolean;
}) {
  const { user } = useAuth();
  const [destino, setDestino] = useState<Destino>('aluno');
  const [alvoId, setAlvoId] = useState<string | null>(null);
  const [titulo, setTitulo] = useState('');
  const [corpo, setCorpo] = useState('');
  const [exigeConfirmacao, setExigeConfirmacao] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function escolherDestino(next: Destino) {
    setDestino(next);
    setAlvoId(null);
  }

  async function submit() {
    if (!titulo.trim() || !corpo.trim()) return setError('Preencha o título e a mensagem.');
    if (destino !== 'escola' && !alvoId) return setError(destino === 'aluno' ? 'Selecione o aluno.' : 'Selecione a turma.');
    setSaving(true);
    setError(null);
    try {
      await createComunicado({
        titulo,
        corpo,
        aluno_id: destino === 'aluno' ? alvoId : null,
        turma_id: destino === 'turma' ? alvoId : null,
        exige_confirmacao: exigeConfirmacao,
      });
      setTitulo('');
      setCorpo('');
      setAlvoId(null);
      await onSaved();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível enviar.');
    } finally {
      setSaving(false);
    }
  }

  const precisaAprovacao = user?.role !== 'direcao';

  return (
    <BottomSheet
      visible={visible}
      title="Novo comunicado"
      onClose={onClose}
      footer={
        <Button
          title={precisaAprovacao ? 'Enviar para aprovação' : 'Enviar'}
          icon="send"
          onPress={submit}
          loading={saving}
          fullWidth
        />
      }>
      <ThemedText type="smallBold">Destinatários</ThemedText>
      <View style={styles.filters}>
        <Chip label="Um aluno" selected={destino === 'aluno'} onPress={() => escolherDestino('aluno')} />
        <Chip label="Uma turma" selected={destino === 'turma'} onPress={() => escolherDestino('turma')} />
        {canSendEscola ? (
          <Chip label="Toda a escola" selected={destino === 'escola'} onPress={() => escolherDestino('escola')} />
        ) : null}
      </View>
      {destino === 'aluno' ? (
        <Select label="Aluno" required value={alvoId} options={alunos} onChange={setAlvoId} placeholder="Selecione o aluno" />
      ) : destino === 'turma' ? (
        <Select label="Turma" required value={alvoId} options={turmas} onChange={setAlvoId} placeholder="Selecione a turma" />
      ) : null}
      <Input label="Título" required value={titulo} onChangeText={setTitulo} />
      <Input label="Mensagem" required multiline value={corpo} onChangeText={setCorpo} />
      <View style={styles.row}>
        <ThemedText style={styles.flex}>Pedir confirmação de leitura</ThemedText>
        <Switch
          value={exigeConfirmacao}
          onValueChange={setExigeConfirmacao}
          trackColor={{ true: Palette.bluePrimary, false: Palette.border }}
        />
      </View>
      {precisaAprovacao ? <Notice tone="info" message="A Direção revisa o comunicado antes que ele chegue às famílias." /> : null}
      {error ? <Notice tone="error" message={error} /> : null}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  list: { gap: Spacing.two },
  card: { gap: Spacing.two },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.two },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  flex: { flex: 1 },
});
