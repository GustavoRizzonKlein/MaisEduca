import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient, type SupabaseClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

/**
 * SCRUM-31/32: disparada por um Database Webhook em INSERT de
 * `public.notificacoes` (criadas por `salvar_chamada`, comunicados aprovados e
 * ocorrências). Envia o push pela Expo Push API para todos os aparelhos do
 * destinatário (app nativo) e por Web Push para os navegadores/PWA inscritos
 * (Android e iOS 16.4+ instalado na Tela de Início). Remove inscrições inválidas.
 *
 * Secrets do Web Push: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY e VAPID_SUBJECT
 * (ex.: mailto:contato@escola.com.br). Gere com `npx web-push generate-vapid-keys`.
 *
 * Proteção: o webhook deve enviar o header `x-webhook-secret` igual ao secret
 * `PUSH_WEBHOOK_SECRET` da função.
 */

type NotificacaoRecord = {
  id: string;
  user_id: string;
  tipo: string;
  titulo: string;
  corpo: string;
  dados: Record<string, unknown> | null;
};

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(async (req) => {
  const secret = Deno.env.get("PUSH_WEBHOOK_SECRET");
  if (!secret || req.headers.get("x-webhook-secret") !== secret) {
    return json({ error: "Não autorizado." }, 401);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? Deno.env.get("SB_SECRET_KEY");
  if (!supabaseUrl || !serviceRoleKey) return json({ error: "Configuração do servidor incompleta." }, 500);

  let record: NotificacaoRecord | undefined;
  try {
    const payload = await req.json();
    record = payload?.record;
  } catch {
    return json({ error: "Payload inválido." }, 400);
  }
  if (!record?.id || !record.user_id) return json({ error: "Payload sem registro." }, 400);

  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });

  const [expo, web] = await Promise.all([sendExpo(admin, record), sendWeb(admin, record)]);

  if (expo.sent + web.sent > 0) {
    await admin.from("notificacoes").update({ push_enviado_em: new Date().toISOString() }).eq("id", record.id);
  }

  return json({ expo, web });
});

type SendResult = { sent: number; removed: number; error?: unknown };

async function sendExpo(admin: SupabaseClient, record: NotificacaoRecord): Promise<SendResult> {
  const { data: tokens, error: tokensError } = await admin
    .from("push_tokens")
    .select("token")
    .eq("user_id", record.user_id);
  if (tokensError) return { sent: 0, removed: 0, error: tokensError.message };
  if (!tokens?.length) return { sent: 0, removed: 0 };

  const messages = tokens.map(({ token }) => ({
    to: token,
    title: record.titulo,
    body: record.corpo,
    sound: "default",
    data: { ...(record.dados ?? {}), tipo: record.tipo, notificacao_id: record.id },
  }));

  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) return { sent: 0, removed: 0, error: { message: "Falha na Expo Push API.", detail: result } };

  const tickets: { status: string; details?: { error?: string } }[] = result?.data ?? [];
  const invalid = tickets
    .map((ticket, index) => (ticket.details?.error === "DeviceNotRegistered" ? tokens[index].token : null))
    .filter((token): token is string => token !== null);
  if (invalid.length) await admin.from("push_tokens").delete().in("token", invalid);

  return { sent: tickets.filter((ticket) => ticket.status === "ok").length, removed: invalid.length };
}

/** Mesma regra de rota do app (routeForNotificacao). */
function urlFor(record: NotificacaoRecord): string {
  const dados = record.dados ?? {};
  if (record.tipo === "comunicado" || dados.comunicado_id) return "/comunicacao";
  if (typeof dados.aluno_id === "string") return `/alunos/${dados.aluno_id}`;
  return "/notificacoes";
}

let vapidReady: boolean | null = null;
function setupVapid(): boolean {
  if (vapidReady !== null) return vapidReady;
  const publicKey = Deno.env.get("VAPID_PUBLIC_KEY");
  const privateKey = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT");
  vapidReady = Boolean(publicKey && privateKey && subject);
  if (vapidReady) webpush.setVapidDetails(subject!, publicKey!, privateKey!);
  return vapidReady;
}

async function sendWeb(admin: SupabaseClient, record: NotificacaoRecord): Promise<SendResult> {
  if (!setupVapid()) return { sent: 0, removed: 0, error: "VAPID não configurado." };

  const { data: subs, error } = await admin
    .from("web_push_subscriptions")
    .select("endpoint, p256dh, auth")
    .eq("user_id", record.user_id);
  if (error) return { sent: 0, removed: 0, error: error.message };
  if (!subs?.length) return { sent: 0, removed: 0 };

  const payload = JSON.stringify({
    title: record.titulo,
    body: record.corpo,
    url: urlFor(record),
    tag: record.id,
    data: { ...(record.dados ?? {}), tipo: record.tipo, notificacao_id: record.id },
  });

  const results = await Promise.allSettled(
    subs.map((sub) =>
      webpush.sendNotification(
        { endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } },
        payload,
        // urgency high: Android/iOS entregam mesmo com o aparelho em economia de energia.
        { TTL: 60 * 60 * 24, urgency: "high" },
      ),
    ),
  );

  const gone: string[] = [];
  const errors: unknown[] = [];
  results.forEach((result, index) => {
    if (result.status === "fulfilled") return;
    const statusCode = (result.reason as { statusCode?: number })?.statusCode;
    // 404/410: inscrição expirada ou cancelada (logout, permissão revogada, app removido).
    if (statusCode === 404 || statusCode === 410) gone.push(subs[index].endpoint);
    else errors.push({ statusCode, message: String((result.reason as Error)?.message ?? result.reason) });
  });
  if (gone.length) await admin.from("web_push_subscriptions").delete().in("endpoint", gone);

  return {
    sent: results.filter((result) => result.status === "fulfilled").length,
    removed: gone.length,
    ...(errors.length ? { error: errors } : {}),
  };
}
