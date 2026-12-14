import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Linking, Platform } from 'react-native';

import { useAuth } from '@/contexts/auth-context';
import { cancelarWebPush, limparBadge, obterWebPush, onServiceWorkerMessage } from '@/lib/web-push';
import {
  listNotificacoes,
  marcarNotificacoesLidas,
  removePushToken,
  removeWebPushSubscription,
  savePushToken,
  saveWebPushSubscription,
} from '@/services/records-service';
import type { Notificacao } from '@/types/records';

/**
 * SCRUM-14/32/49: notificações.
 * - Registra o token Expo Push do aparelho em `push_tokens` após o login.
 * - Mantém a caixa de notificações in-app (tabela `notificacoes`), que funciona
 *   também na web e quando o usuário nega a permissão de push.
 * - Na web (PWA) usa Web Push: Android direto no navegador; iOS 16.4+ só com o
 *   app adicionado à Tela de Início. Ver src/lib/web-push.ts.
 * - Tocar num push abre a tela relacionada.
 */

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

type NotificationsContextValue = {
  notificacoes: Notificacao[];
  naoLidas: number;
  loading: boolean;
  error: string | null;
  /**
   * - ativo: push funcionando neste aparelho/navegador.
   * - perguntar: (web) permissão ainda não pedida; precisa de um toque no botão.
   * - instalar: (iPhone/iPad) precisa adicionar o app à Tela de Início.
   * - negado: usuário bloqueou; na web só dá para liberar nas configurações do navegador.
   */
  pushStatus: 'ativo' | 'negado' | 'indisponivel' | 'pendente' | 'perguntar' | 'instalar';
  reload: () => Promise<void>;
  marcarLidas: (ids?: string[]) => Promise<void>;
  ativarPush: () => Promise<void>;
  /** Modal de ativação da tela inicial: aparece uma vez por login enquanto o push não está ativo. */
  promptDispensado: boolean;
  dispensarPrompt: () => void;
};

const NotificationsContext = createContext<NotificationsContextValue | undefined>(undefined);

export function routeForNotificacao(dados: Record<string, unknown> | undefined, tipo?: string): Href | null {
  if (tipo === 'comunicado' || dados?.comunicado_id) return '/comunicacao';
  if (typeof dados?.aluno_id === 'string') return `/alunos/${dados.aluno_id}` as Href;
  return null;
}

async function obterPushToken(
  pedirPermissao: boolean,
): Promise<string | 'negado' | 'indisponivel' | 'perguntar'> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'indisponivel';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Avisos da escola',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  let { status, canAskAgain } = await Notifications.getPermissionsAsync();
  if (status !== 'granted') {
    if (!pedirPermissao) return canAskAgain ? 'perguntar' : 'negado';
    if (!canAskAgain) {
      // O sistema não mostra mais o pedido (recusado antes): abre as configurações do app.
      await Linking.openSettings();
      return 'negado';
    }
    ({ status } = await Notifications.requestPermissionsAsync());
  }
  if (status !== 'granted') return 'negado';

  const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return 'indisponivel';
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId });
  return data;
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [notificacoes, setNotificacoes] = useState<Notificacao[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState<NotificationsContextValue['pushStatus']>('pendente');
  const tokenRef = useRef<string | null>(null);
  const webEndpointRef = useRef<string | null>(null);
  const [promptDispensado, setPromptDispensado] = useState(false);

  const reload = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      setNotificacoes(await listNotificacoes());
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Não foi possível carregar as notificações.');
    } finally {
      setLoading(false);
    }
  }, [user]);

  const registrar = useCallback(
    async (pedirPermissao: boolean) => {
      try {
        if (Platform.OS === 'web') {
          const web = await obterWebPush(pedirPermissao);
          if (web.status !== 'ativo') {
            setPushStatus(web.status);
            return;
          }
          await saveWebPushSubscription(web.subscription);
          webEndpointRef.current = web.subscription.endpoint;
          setPushStatus('ativo');
          return;
        }
        const result = await obterPushToken(pedirPermissao);
        if (result === 'negado' || result === 'indisponivel' || result === 'perguntar') {
          setPushStatus(result);
          return;
        }
        await savePushToken(result, Platform.OS);
        tokenRef.current = result;
        setPushStatus('ativo');
      } catch {
        setPushStatus('indisponivel');
      }
    },
    [],
  );

  // Login/logout: registra ou remove o token do aparelho.
  useEffect(() => {
    if (!user) {
      const token = tokenRef.current;
      tokenRef.current = null;
      const webEndpoint = webEndpointRef.current;
      webEndpointRef.current = null;
      setNotificacoes([]);
      setPushStatus('pendente');
      setPromptDispensado(false);
      if (token) void removePushToken(token).catch(() => undefined);
      if (webEndpoint) {
        // Cancelar no navegador invalida o endpoint; o send-push apaga a linha no próximo envio (410).
        void removeWebPushSubscription(webEndpoint).catch(() => undefined);
        void cancelarWebPush().catch(() => undefined);
      }
      return;
    }
    void reload();
    // Não pede permissão sozinho: o pedido sai do modal da tela inicial (toque do
    // usuário, exigido no iOS web e recomendado no Android). Aqui só reaproveita uma
    // permissão já concedida e descobre o estado atual.
    void registrar(false);
  }, [user, reload, registrar]);

  // Atualiza ao voltar para o app e quando chega um push em primeiro plano.
  useEffect(() => {
    if (!user) return;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        void reload();
        // Volta das configurações do sistema: atualiza o estado da permissão.
        void registrar(false);
      }
    });
    if (Platform.OS === 'web') {
      const offMessage = onServiceWorkerMessage((type) => {
        if (type === 'PUSH_RECEIVED') void reload();
        if (type === 'PUSH_RESUBSCRIBE') void registrar(false);
      });
      return () => {
        appState.remove();
        offMessage();
      };
    }
    const received = Notifications.addNotificationReceivedListener(() => void reload());
    const response = Notifications.addNotificationResponseReceivedListener((event) => {
      const content = event.notification.request.content;
      const href = routeForNotificacao(content.data as Record<string, unknown>, content.data?.tipo as string);
      if (href) router.push(href);
    });
    return () => {
      appState.remove();
      received.remove();
      response.remove();
    };
  }, [user, reload, registrar]);

  const value = useMemo<NotificationsContextValue>(
    () => ({
      notificacoes,
      naoLidas: notificacoes.filter((n) => !n.lida_em).length,
      loading,
      error,
      pushStatus,
      reload,
      marcarLidas: async (ids) => {
        await marcarNotificacoesLidas(ids);
        const now = new Date().toISOString();
        setNotificacoes((current) => {
          const next = current.map((n) => (!n.lida_em && (!ids || ids.includes(n.id)) ? { ...n, lida_em: now } : n));
          if (Platform.OS === 'web' && next.every((n) => n.lida_em)) limparBadge();
          return next;
        });
      },
      ativarPush: () => registrar(true),
      promptDispensado,
      dispensarPrompt: () => setPromptDispensado(true),
    }),
    [notificacoes, loading, error, pushStatus, reload, registrar, promptDispensado],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotifications deve ser usado dentro de NotificationsProvider.');
  return context;
}
