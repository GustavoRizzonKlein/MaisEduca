# Supabase access control

Apply migrations with the Supabase CLI (`supabase db push`) or run them in order
in the Supabase SQL Editor. The RBAC migration assumes the existing `profiles`,
`turmas`, `alunos`, `professor_turmas`, `professor_apoio_alunos`, and
`responsavel_alunos` tables used by the app's services.

The student/responsible migration requires every existing student to already
have exactly one row in `responsavel_alunos`. Before applying it, resolve any
students without a responsible and any students linked to multiple responsible
profiles; the migration fails explicitly rather than changing existing links.
New student creation and responsible reassignment use the
`create_aluno_with_responsavel`, `update_aluno_with_responsavel`, and
`set_responsavel_alunos` RPCs. Direct authenticated inserts into `alunos` are
blocked, and deferred database constraints prevent removing a student's last
responsible association.

Deploy the updated `manage-users` Edge Function after applying the migration
(`supabase functions deploy manage-users`). The existing
`create_managed_auth_user` RPC must continue creating both the Auth user and a
`profiles` row with the same Auth UUID and server-managed `app_metadata.role`.
The user-management function also prevents changing or deleting a responsible
profile while that profile still has students; transfer the students first.

The authenticated user's Supabase Auth UUID is the `profiles.id` and association
key. Authorization roles come from server-managed `auth.users.app_metadata.role`;
the migration also updates existing `professor_apoio` role values to `apoio`.
Only the `manage-users` Edge Function should use the service-role key.

The current agenda is still held in the app's in-memory `AgendaProvider`; there is no
agenda table to protect with RLS yet. Keep its data non-sensitive until agenda
records are persisted in Supabase, then add row-level policies for those tables
before enabling remote writes.

## Chamada, notificações, comunicados, ocorrências e relatórios

Migration `20261213120000_chamada_notificacoes_comunicados_ocorrencias.sql` adds:

| Área | Tabelas / RPCs |
|---|---|
| Chamada (frequência) | `chamadas`, `chamada_registros`, RPC `salvar_chamada` |
| Notificações | `notificacoes`, `push_tokens`, `notificacao_preferencias` |
| Comunicados | `comunicados`, `comunicado_leituras`, RPCs `moderar_comunicado`, `comunicado_resumo_leitura` |
| Ocorrências | `ocorrencias` (triggers avisam o responsável) |
| Relatórios | RPC `relatorio_frequencia(inicio, fim)` (security invoker, respeita RLS) |

`salvar_chamada` grava a chamada de forma atômica e, para cada **nova** falta,
cria uma linha em `notificacoes` para o responsável. Comunicados aprovados e
ocorrências fazem o mesmo. As preferências do usuário são respeitadas.

### Envio de push

1. Deploy: `supabase functions deploy send-push --no-verify-jwt`
2. Secret: `supabase secrets set PUSH_WEBHOOK_SECRET=<valor aleatório>`
3. No painel: Database → Webhooks → novo webhook em `INSERT` de
   `public.notificacoes`, tipo Supabase Edge Function `send-push`, com o header
   `x-webhook-secret: <mesmo valor>`.

O app registra o token Expo Push do aparelho após o login. Push requer um
development build (não funciona no Expo Go para Android) e um `projectId` do
EAS (`eas init`). Sem push, as notificações continuam visíveis na tela
**Notificações** do app.

### Push na web (PWA) — Android e iPhone

Migration `20261214120000_web_push_subscriptions.sql` cria
`web_push_subscriptions` e a RPC `registrar_web_push`. A mesma `send-push`
envia para o app nativo (Expo) e para os navegadores (Web Push).

1. Gere as chaves VAPID uma vez: `npx web-push generate-vapid-keys`
2. Secrets da função:
   `supabase secrets set VAPID_PUBLIC_KEY=<pública> VAPID_PRIVATE_KEY=<privada> VAPID_SUBJECT=mailto:<email da escola>`
3. Redeploy: `supabase functions deploy send-push --no-verify-jwt`
4. Vercel (e `.env` local): `EXPO_PUBLIC_VAPID_PUBLIC_KEY=<pública>` e novo deploy.

Como o usuário ativa:

- **Android** (Chrome/Edge/Firefox/Samsung): abrir o site, ir em
  **Notificações** → "Ativar notificações". Funciona também instalado como app.
- **iPhone/iPad** (iOS 16.4+): no Safari, Compartilhar → "Adicionar à Tela de
  Início", abrir pelo ícone, ir em **Notificações** → "Ativar notificações".
  Na aba do Safari o iOS não permite push; a tela mostra essas instruções.

Só funciona em HTTPS (produção na Vercel). Em `expo start` o service worker não é
registrado, então o push web não é testável em desenvolvimento.
