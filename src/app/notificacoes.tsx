import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Platform, StyleSheet, Switch, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  ListItem,
  LoadingState,
  Notice,
  PageHeader,
  Screen,
  SectionHeader,
} from '@/components/ui';
import { IconContainer } from '@/components/ui';
import { Palette, Spacing } from '@/constants/theme';
import { routeForNotificacao, useNotifications } from '@/contexts/notifications-context';
import { isIOS } from '@/lib/web-push';
import { getPreferencias, savePreferencias } from '@/services/records-service';
import type { NotificacaoPreferencias, NotificacaoTipo } from '@/types/records';
import type { IconKey } from '@/components/app-icon';
import type { Tone } from '@/constants/theme';

const TIPO_META: Record<NotificacaoTipo, { icon: IconKey; tone: Tone }> = {
  frequencia: { icon: 'attendance', tone: 'pink' },
  comunicado: { icon: 'megaphone', tone: 'peach' },
  ocorrencia: { icon: 'warning', tone: 'yellow' },
};

const PREF_LABELS: { key: keyof NotificacaoPreferencias; label: string; description: string }[] = [
  { key: 'frequencia', label: 'Faltas', description: 'Quando uma falta for registrada na chamada' },
  { key: 'comunicados', label: 'Comunicados', description: 'Novos comunicados da escola' },
  { key: 'ocorrencias', label: 'Ocorrências', description: 'Registros de ocorrências e elogios' },
];

function formatDateTime(value: string) {
  return new Date(value).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
}

type PushStatus = ReturnType<typeof useNotifications>['pushStatus'];

function PushBanner({ status, onAtivar }: { status: PushStatus; onAtivar: () => Promise<void> }) {
  const isWeb = Platform.OS === 'web';
  const [ativando, setAtivando] = useState(false);

  async function ativar() {
    setAtivando(true);
    try {
      await onAtivar();
    } finally {
      setAtivando(false);
    }
  }

  let message: string | null = null;
  let canActivate = false;
  if (status === 'perguntar') {
    message = 'Receba avisos de faltas, comunicados e ocorrências no seu celular, mesmo com o app fechado.';
    canActivate = true;
  } else if (status === 'instalar') {
    message =
      'Para receber notificações no iPhone/iPad: toque em Compartilhar (□↑) no Safari, escolha "Adicionar à Tela de Início" e abra o MaisEduca pelo novo ícone.';
  } else if (status === 'negado' && isWeb) {
    message = isIOS()
      ? 'As notificações estão bloqueadas. Libere em Ajustes > Notificações > MaisEduca. Você continuará vendo os avisos aqui no app.'
      : 'As notificações estão bloqueadas neste navegador. Toque no cadeado ao lado do endereço > Permissões > Notificações > Permitir. Você continuará vendo os avisos aqui no app.';
  } else if (status === 'negado') {
    message = 'As notificações no celular estão desativadas. Você continuará vendo os avisos aqui no app.';
    canActivate = true;
  }
  if (!message) return null;

  return (
    <Card style={styles.pushCard}>
      <ThemedText type="small" themeColor="textSecondary">
        {message}
      </ThemedText>
      {canActivate ? (
        <Button
          title="Ativar notificações"
          size="small"
          variant="secondary"
          icon="bell"
          loading={ativando}
          onPress={() => void ativar()}
        />
      ) : null}
    </Card>
  );
}

export default function NotificacoesScreen() {
  const { notificacoes, naoLidas, loading, error, pushStatus, reload, marcarLidas, ativarPush } = useNotifications();
  const [prefs, setPrefs] = useState<NotificacaoPreferencias | null>(null);
  const [prefsError, setPrefsError] = useState<string | null>(null);

  useEffect(() => {
    getPreferencias()
      .then(setPrefs)
      .catch((e: unknown) => setPrefsError(e instanceof Error ? e.message : 'Erro ao carregar preferências.'));
  }, []);

  async function togglePref(key: keyof NotificacaoPreferencias, value: boolean) {
    if (!prefs) return;
    const next = { ...prefs, [key]: value };
    setPrefs(next);
    try {
      await savePreferencias(next);
      setPrefsError(null);
    } catch (e) {
      setPrefs(prefs);
      setPrefsError(e instanceof Error ? e.message : 'Erro ao salvar preferências.');
    }
  }

  return (
    <Screen
      edges={['top', 'left', 'right', 'bottom']}
      onRefresh={reload}
      refreshing={loading && notificacoes.length > 0}
      header={
        <PageHeader
          title="Notificações"
          subtitle={naoLidas > 0 ? `${naoLidas} não ${naoLidas === 1 ? 'lida' : 'lidas'}` : 'Tudo em dia'}
          showBack
          action={naoLidas > 0 ? { icon: 'check', accessibilityLabel: 'Marcar todas como lidas', onPress: () => void marcarLidas() } : undefined}
        />
      }>
      <PushBanner status={pushStatus} onAtivar={ativarPush} />

      {loading && notificacoes.length === 0 ? (
        <LoadingState rows={4} label="Carregando notificações" />
      ) : error ? (
        <ErrorState message={error} onRetry={reload} />
      ) : notificacoes.length === 0 ? (
        <EmptyState icon="bell" tone="blue" title="Nenhuma notificação" description="Avisos de faltas, comunicados e ocorrências aparecerão aqui." />
      ) : (
        <View style={styles.list}>
          {notificacoes.map((n) => (
            <ListItem
              key={n.id}
              title={n.titulo}
              subtitle={n.corpo}
              meta={formatDateTime(n.created_at)}
              leading={<IconContainer icon={TIPO_META[n.tipo].icon} tone={TIPO_META[n.tipo].tone} />}
              trailing={!n.lida_em ? <Badge label="Nova" tone="blue" dot /> : undefined}
              onPress={() => {
                void marcarLidas([n.id]);
                const href = routeForNotificacao(n.dados, n.tipo);
                if (href) router.push(href);
              }}
            />
          ))}
        </View>
      )}

      <SectionHeader title="Quero ser avisado sobre" />
      {prefsError ? <Notice tone="error" message={prefsError} /> : null}
      <Card style={styles.prefs}>
        {PREF_LABELS.map(({ key, label, description }) => (
          <View key={key} style={styles.prefRow}>
            <View style={styles.flex}>
              <ThemedText type="subtitle">{label}</ThemedText>
              <ThemedText type="caption" themeColor="textSecondary">{description}</ThemedText>
            </View>
            <Switch
              value={prefs?.[key] ?? true}
              disabled={!prefs}
              onValueChange={(value) => void togglePref(key, value)}
              trackColor={{ true: Palette.bluePrimary, false: Palette.border }}
              accessibilityLabel={`Notificações de ${label}`}
            />
          </View>
        ))}
      </Card>
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { gap: Spacing.two },
  pushCard: { gap: Spacing.two },
  prefs: { gap: Spacing.three },
  prefRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.three },
  flex: { flex: 1, gap: Spacing.half },
});
