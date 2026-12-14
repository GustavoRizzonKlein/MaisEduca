import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { router, type Href } from 'expo-router';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { useAuth } from '@/contexts/auth-context';
import { listNotificacoes, marcarNotificacoesLidas, removePushToken, savePushToken } from '@/services/records-service';
import type { Notificacao } from '@/types/records';

/**
 * SCRUM-14/32/49: notificações.
 * - Registra o token Expo Push do aparelho em `push_tokens` após o login.
 * - Mantém a caixa de notificações in-app (tabela `notificacoes`), que funciona
 *   também na web e quando o usuário nega a permissão de push.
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
  pushStatus: 'ativo' | 'negado' | 'indisponivel' | 'pendente';
  reload: () => Promise<void>;
  marcarLidas: (ids?: string[]) => Promise<void>;
  ativarPush: () => Promise<void>;
};

const NotificationsContext = createContext<NotificationsContextValue | undefined>(undefined);

export function routeForNotificacao(dados: Record<string, unknown> | undefined, tipo?: string): Href | null {
  if (tipo === 'comunicado' || dados?.comunicado_id) return '/comunicacao';
  if (typeof dados?.aluno_id === 'string') return `/alunos/${dados.aluno_id}` as Href;
  return null;
}

async function obterPushToken(pedirPermissao: boolean): Promise<string | 'negado' | 'indisponivel'> {
  if (Platform.OS === 'web' || !Device.isDevice) return 'indisponivel';

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Avisos da escola',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }

  let { status } = await Notifications.getPermissionsAsync();
  if (status !== 'granted' && pedirPermissao) {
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
        const result = await obterPushToken(pedirPermissao);
        if (result === 'negado' || result === 'indisponivel') {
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
      setNotificacoes([]);
      setPushStatus('pendente');
      if (token) void removePushToken(token).catch(() => undefined);
      return;
    }
    void reload();
    void registrar(true);
  }, [user, reload, registrar]);

  // Atualiza ao voltar para o app e quando chega um push em primeiro plano.
  useEffect(() => {
    if (!user) return;
    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') void reload();
    });
    if (Platform.OS === 'web') return () => appState.remove();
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
  }, [user, reload]);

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
        setNotificacoes((current) =>
          current.map((n) => (!n.lida_em && (!ids || ids.includes(n.id)) ? { ...n, lida_em: now } : n)),
        );
      },
      ativarPush: () => registrar(true),
    }),
    [notificacoes, loading, error, pushStatus, reload, registrar],
  );

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}

export function useNotifications() {
  const context = useContext(NotificationsContext);
  if (!context) throw new Error('useNotifications deve ser usado dentro de NotificationsProvider.');
  return context;
}
