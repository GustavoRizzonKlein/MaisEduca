-- ---------------------------------------------------------------------------
-- Web Push (PWA no navegador: Android Chrome/Edge/Firefox e iOS 16.4+ instalado
-- na Tela de Início). Cada navegador/aparelho gera uma inscrição própria.
-- O envio é feito pela Edge Function `send-push` junto com o Expo Push.
-- ---------------------------------------------------------------------------
create table if not exists public.web_push_subscriptions (
  endpoint text primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists web_push_subscriptions_user_idx on public.web_push_subscriptions (user_id);

alter table public.web_push_subscriptions enable row level security;
revoke all on public.web_push_subscriptions from anon, public;
grant select, insert, update, delete on public.web_push_subscriptions to authenticated;

drop policy if exists web_push_subscriptions_own on public.web_push_subscriptions;
create policy web_push_subscriptions_own on public.web_push_subscriptions
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Registra (ou transfere) a inscrição do navegador para o usuário logado.
-- Security definer porque o mesmo navegador pode ter sido usado por outra conta
-- antes: o endpoint passa a pertencer a quem está logado agora.
create or replace function public.registrar_web_push(
  p_endpoint text,
  p_p256dh text,
  p_auth text,
  p_user_agent text default null
) returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'Não autenticado.' using errcode = '42501';
  end if;
  if p_endpoint is null or p_endpoint !~ '^https://' then
    raise exception 'Endpoint inválido.' using errcode = '22023';
  end if;

  insert into public.web_push_subscriptions (endpoint, user_id, p256dh, auth, user_agent, updated_at)
  values (p_endpoint, (select auth.uid()), p_p256dh, p_auth, left(p_user_agent, 300), now())
  on conflict (endpoint) do update
    set user_id = excluded.user_id,
        p256dh = excluded.p256dh,
        auth = excluded.auth,
        user_agent = excluded.user_agent,
        updated_at = now();
end;
$$;
revoke all on function public.registrar_web_push(text, text, text, text) from public, anon;
grant execute on function public.registrar_web_push(text, text, text, text) to authenticated;
