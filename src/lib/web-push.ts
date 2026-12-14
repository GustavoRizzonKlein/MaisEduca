/**
 * Web Push para a versão PWA (só roda na web).
 *
 * Compatibilidade:
 * - Android (Chrome, Edge, Firefox, Samsung Internet): funciona direto no navegador.
 * - iPhone/iPad (iOS 16.4+): só com o site adicionado à Tela de Início e aberto
 *   pelo ícone. Na aba do Safari não existe `PushManager`.
 * - O pedido de permissão precisa vir de um toque do usuário (obrigatório no iOS
 *   e recomendado no Chrome), por isso `pedirPermissao` só é `true` a partir de um botão.
 */

export type WebPushResult =
  | { status: 'ativo'; subscription: PushSubscriptionJSON & { endpoint: string } }
  | { status: 'negado' | 'indisponivel' | 'instalar' | 'perguntar' };

const VAPID_PUBLIC_KEY = process.env.EXPO_PUBLIC_VAPID_PUBLIC_KEY;

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS 13+ se identifica como Mac, mas tem tela touch.
  return /iPad|iPhone|iPod/.test(ua) || (ua.includes('Macintosh') && navigator.maxTouchPoints > 1);
}

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function supportsPush(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

function urlBase64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  const output = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) output[i] = raw.charCodeAt(i);
  return output;
}

async function getRegistration(): Promise<ServiceWorkerRegistration | null> {
  // Em desenvolvimento o service worker não é registrado (ver src/app/+html.tsx).
  const existing = await navigator.serviceWorker.getRegistration('/');
  if (existing) return navigator.serviceWorker.ready;
  if (__DEV__) return null;
  await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  return navigator.serviceWorker.ready;
}

export async function obterWebPush(pedirPermissao: boolean): Promise<WebPushResult> {
  if (!supportsPush()) {
    // Safari no iPhone fora da Tela de Início: dá para resolver instalando o app.
    if (isIOS() && !isStandalone()) return { status: 'instalar' };
    return { status: 'indisponivel' };
  }
  if (!VAPID_PUBLIC_KEY) return { status: 'indisponivel' };

  let permission = Notification.permission;
  if (permission === 'denied') return { status: 'negado' };
  if (permission === 'default') {
    if (!pedirPermissao) return { status: 'perguntar' };
    permission = await Notification.requestPermission();
    if (permission !== 'granted') return { status: permission === 'denied' ? 'negado' : 'perguntar' };
  }

  const registration = await getRegistration();
  if (!registration) return { status: 'indisponivel' };

  const applicationServerKey = urlBase64ToUint8Array(VAPID_PUBLIC_KEY);
  let subscription = await registration.pushManager.getSubscription();

  // Se a chave VAPID mudou, a inscrição antiga não serve mais.
  const currentKey = subscription?.options.applicationServerKey;
  if (subscription && currentKey) {
    const a = new Uint8Array(currentKey);
    const same = a.length === applicationServerKey.length && a.every((v, i) => v === applicationServerKey[i]);
    if (!same) {
      await subscription.unsubscribe();
      subscription = null;
    }
  }

  subscription ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey });

  const json = subscription.toJSON();
  if (!json.endpoint || !json.keys?.p256dh || !json.keys?.auth) return { status: 'indisponivel' };
  return { status: 'ativo', subscription: json as PushSubscriptionJSON & { endpoint: string } };
}

/** Cancela a inscrição deste navegador (logout). Devolve o endpoint cancelado. */
export async function cancelarWebPush(): Promise<string | null> {
  if (!supportsPush()) return null;
  const registration = await navigator.serviceWorker.getRegistration('/');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return null;
  const endpoint = subscription.endpoint;
  await subscription.unsubscribe().catch(() => undefined);
  return endpoint;
}

/** Escuta mensagens do service worker (push recebido / inscrição trocada). */
export function onServiceWorkerMessage(handler: (type: string) => void): () => void {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return () => undefined;
  const listener = (event: MessageEvent) => {
    if (typeof event.data?.type === 'string') handler(event.data.type);
  };
  navigator.serviceWorker.addEventListener('message', listener);
  return () => navigator.serviceWorker.removeEventListener('message', listener);
}

export function limparBadge() {
  if (typeof navigator !== 'undefined' && 'clearAppBadge' in navigator) {
    void navigator.clearAppBadge().catch(() => undefined);
  }
}
