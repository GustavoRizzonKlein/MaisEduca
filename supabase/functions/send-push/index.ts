import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";

/**
 * SCRUM-31/32: disparada por um Database Webhook em INSERT de
 * `public.notificacoes` (criadas por `salvar_chamada`, comunicados aprovados e
 * ocorrências). Envia o push pela Expo Push API para todos os aparelhos do
 * destinatário e remove tokens inválidos.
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

  const { data: tokens, error: tokensError } = await admin
    .from("push_tokens")
    .select("token")
    .eq("user_id", record.user_id);
  if (tokensError) return json({ error: tokensError.message }, 500);
  if (!tokens?.length) return json({ sent: 0 });

  const messages = tokens.map(({ token }) => ({
    to: token,
    title: record!.titulo,
    body: record!.corpo,
    sound: "default",
    data: { ...(record!.dados ?? {}), tipo: record!.tipo, notificacao_id: record!.id },
  }));

  const response = await fetch(EXPO_PUSH_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(messages),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) return json({ error: "Falha na Expo Push API.", detail: result }, 502);

  const tickets: { status: string; details?: { error?: string } }[] = result?.data ?? [];
  const invalid = tickets
    .map((ticket, index) => (ticket.details?.error === "DeviceNotRegistered" ? tokens[index].token : null))
    .filter((token): token is string => token !== null);
  if (invalid.length) await admin.from("push_tokens").delete().in("token", invalid);

  await admin.from("notificacoes").update({ push_enviado_em: new Date().toISOString() }).eq("id", record.id);

  return json({ sent: tickets.filter((ticket) => ticket.status === "ok").length, removed: invalid.length });
});
