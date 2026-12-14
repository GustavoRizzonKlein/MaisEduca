import { useState } from 'react';
import { Modal, Platform, StyleSheet, View } from 'react-native';

import { ThemedText } from '@/components/themed-text';
import { Button, IconContainer } from '@/components/ui';
import { Palette, Radius, ScreenPadding, Spacing } from '@/constants/theme';
import { useNotifications } from '@/contexts/notifications-context';
import { isIOS } from '@/lib/web-push';

/**
 * Modal da tela inicial que pede a ativação das notificações logo após o login,
 * enquanto o push não estiver ativo neste aparelho/navegador. Aparece uma vez por
 * login; "Agora não" esconde até o próximo login (o banner da tela Notificações continua).
 *
 * O pedido de permissão do sistema só sai do toque em "Ativar", como exige o iOS na web.
 */
export function NotificationPrompt() {
  const { pushStatus, ativarPush, promptDispensado, dispensarPrompt } = useNotifications();
  const [ativando, setAtivando] = useState(false);

  const isWeb = Platform.OS === 'web';
  const content = getContent(pushStatus, isWeb);
  const visible = !promptDispensado && content !== null;

  async function ativar() {
    setAtivando(true);
    try {
      await ativarPush();
    } finally {
      setAtivando(false);
      dispensarPrompt();
    }
  }

  if (!content) return null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={dispensarPrompt} statusBarTranslucent>
      <View style={styles.backdrop}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <IconContainer icon="bell" tone="blue" size="large" shape="circle" />
          <ThemedText type="heading" style={styles.center} accessibilityRole="header">
            {content.title}
          </ThemedText>
          <ThemedText type="small" themeColor="textSecondary" style={styles.center}>
            {content.message}
          </ThemedText>

          {content.steps ? (
            <View style={styles.steps}>
              {content.steps.map((step, index) => (
                <View key={step} style={styles.step}>
                  <View style={styles.stepNumber}>
                    <ThemedText type="caption" style={styles.stepNumberText}>{index + 1}</ThemedText>
                  </View>
                  <ThemedText type="small" style={styles.stepText}>{step}</ThemedText>
                </View>
              ))}
            </View>
          ) : null}

          <View style={styles.actions}>
            {content.actionLabel ? (
              <Button title={content.actionLabel} icon="bell" onPress={() => void ativar()} loading={ativando} />
            ) : null}
            <Button
              title={content.actionLabel ? 'Agora não' : 'Entendi'}
              variant={content.actionLabel ? 'outline' : 'primary'}
              onPress={dispensarPrompt}
              disabled={ativando}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

type PromptContent = { title: string; message: string; steps?: string[]; actionLabel?: string };

function getContent(status: ReturnType<typeof useNotifications>['pushStatus'], isWeb: boolean): PromptContent | null {
  switch (status) {
    case 'perguntar':
      return {
        title: 'Ative as notificações',
        message: 'Receba na hora os avisos de faltas, comunicados e ocorrências, mesmo com o app fechado.',
        actionLabel: 'Ativar notificações',
      };
    case 'instalar':
      return {
        title: 'Receba avisos no iPhone',
        message: 'No iPhone/iPad, as notificações funcionam com o MaisEduca instalado na Tela de Início:',
        steps: [
          'No Safari, toque em Compartilhar (□↑).',
          'Escolha "Adicionar à Tela de Início".',
          'Abra o MaisEduca pelo novo ícone e ative as notificações.',
        ],
      };
    case 'negado':
      if (!isWeb) {
        return {
          title: 'Notificações desativadas',
          message: 'Para receber avisos de faltas, comunicados e ocorrências, permita as notificações do MaisEduca nas configurações do aparelho.',
          actionLabel: 'Abrir configurações',
        };
      }
      return {
        title: 'Notificações bloqueadas',
        message: 'Você bloqueou as notificações deste site. Para receber os avisos:',
        steps: isIOS()
          ? ['Abra os Ajustes do iPhone.', 'Toque em Notificações > MaisEduca.', 'Ative "Permitir Notificações".']
          : [
              'Toque no ícone ao lado do endereço do site.',
              'Abra Permissões > Notificações.',
              'Escolha "Permitir" e recarregue a página.',
            ],
      };
    default:
      // ativo, pendente (ainda verificando) ou indisponivel: nada a pedir.
      return null;
  }
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: ScreenPadding,
    backgroundColor: Palette.overlay,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    backgroundColor: Palette.surface,
    borderRadius: Radius.xlarge,
    padding: Spacing.four,
    alignItems: 'center',
    gap: Spacing.two,
  },
  center: { textAlign: 'center' },
  steps: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.two },
  step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.two },
  stepNumber: {
    width: 24,
    height: 24,
    borderRadius: Radius.pill,
    backgroundColor: Palette.surfaceSecondary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepNumberText: { color: Palette.blueInk },
  stepText: { flex: 1 },
  actions: { alignSelf: 'stretch', gap: Spacing.two, marginTop: Spacing.three },
});
