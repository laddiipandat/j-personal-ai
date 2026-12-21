-- Gmail connection per user. The refresh token is stored ENCRYPTED by the edge functions
-- (AES-GCM, key derived from a server-only secret). Only the service role can read this
-- table: RLS is on and there are no policies, so the browser can never see the token.

create table if not exists public.gmail_connections (
  user_id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  refresh_token_enc text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gmail_connections enable row level security;

-- Explicitly no access for signed-in users or anonymous visitors.
revoke all on public.gmail_connections from anon, authenticated;
grant all on public.gmail_connections to service_role;
