import type { ReactNode } from 'react';
import { Linking, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Card, PageHeader, Screen } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { LEGAL } from '@/constants/legal';

/** Página de texto público (sem login): política de privacidade, exclusão de conta. */
export function LegalPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Screen edges={['top', 'left', 'right', 'bottom']} header={<PageHeader title={title} showBack backFallback="/" />}>
      <ThemedText type="caption" themeColor="textMuted">
        Última atualização: {LEGAL.atualizadoEm}
      </ThemedText>
      <View style={styles.body}>{children}</View>
    </Screen>
  );
}

export function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card style={styles.section}>
      <ThemedText type="subtitle" accessibilityRole="header">
        {title}
      </ThemedText>
      {children}
    </Card>
  );
}

export function P({ children }: { children: ReactNode }) {
  return (
    <ThemedText type="small" themeColor="textSecondary">
      {children}
    </ThemedText>
  );
}

export function Item({ children }: { children: ReactNode }) {
  return (
    <View style={styles.item}>
      <ThemedText type="small" themeColor="textSecondary">•</ThemedText>
      <ThemedText type="small" themeColor="textSecondary" style={styles.flex}>
        {children}
      </ThemedText>
    </View>
  );
}

export function ContatoLink({ subject }: { subject?: string }) {
  const href = `mailto:${LEGAL.contatoEmail}${subject ? `?subject=${encodeURIComponent(subject)}` : ''}`;
  return (
    <ThemedText type="link" accessibilityRole="link" onPress={() => void Linking.openURL(href)}>
      {LEGAL.contatoEmail}
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  body: { gap: Spacing.three },
  section: { gap: Spacing.two },
  item: { flexDirection: 'row', gap: Spacing.two },
  flex: { flex: 1 },
});
