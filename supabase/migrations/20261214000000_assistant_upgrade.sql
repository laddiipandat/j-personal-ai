-- J upgrade: smarter memory, conversation summaries, search, knowledge base,
-- notes, reminders delivery, push subscriptions and an approval-based action system.
-- Only adds columns/tables; existing rows are kept (new columns have defaults).

-- ---------------------------------------------------------------------------
-- Search helper: turns free text into an OR full-text query ("simple" config so
-- Hindi, Hinglish and English words all work without stemming).
-- ---------------------------------------------------------------------------
create or replace function public.or_tsquery(query text)
returns tsquery
language sql
immutable
set search_path = ''
as $$
  select case
    when count(w) = 0 then null
    else pg_catalog.to_tsquery('simple', string_agg(distinct w, ' | '))
  end
  from (
    select regexp_replace(t, '[[:punct:][:space:]]', '', 'g') as w
    from regexp_split_to_table(lower(coalesce(query, '')), '\s+') as t
  ) words
  where length(w) > 1;
$$;

-- ---------------------------------------------------------------------------
-- memories: kind, approval status, sensitivity, expiry, full-text index
-- ---------------------------------------------------------------------------
alter table public.memories
  add column kind text not null default 'fact'
    check (kind in ('fact', 'preference', 'temporary', 'assumption')),
  add column status text not null default 'active'
    check (status in ('active', 'pending')),
  add column sensitive boolean not null default false,
  add column expires_at timestamptz,
  add column fts tsvector generated always as (to_tsvector('simple', content)) stored;

create index memories_fts_idx on public.memories using gin (fts);
create index memories_user_status_idx on public.memories (user_id, status);

-- ---------------------------------------------------------------------------
-- conversations: rolling summary; messages: metadata (action cards) + search
-- ---------------------------------------------------------------------------
alter table public.conversations
  add column summary text check (char_length(summary) <= 4000),
  add column summarized_message_count integer not null default 0;

alter table public.messages
  add column metadata jsonb not null default '{}',
  add column fts tsvector generated always as (to_tsvector('simple', content)) stored;

create index messages_fts_idx on public.messages using gin (fts);

-- ---------------------------------------------------------------------------
-- user_settings: privacy and permission controls
-- ---------------------------------------------------------------------------
alter table public.user_settings
  add column memory_mode text not null default 'ask'
    check (memory_mode in ('ask', 'auto', 'off')),
  add column assistant_actions boolean not null default true,
  add column use_documents boolean not null default true;

-- ---------------------------------------------------------------------------
-- reminders: repeat + delivery tracking; calendar: recurrence
-- ---------------------------------------------------------------------------
alter table public.reminders
  add column repeat text not null default 'none'
    check (repeat in ('none', 'daily', 'weekly', 'monthly', 'yearly')),
  add column sent_at timestamptz,
  add column attempts integer not null default 0,
  add column last_error text;

alter table public.calendar_events
  add column recurrence text not null default 'none'
    check (recurrence in ('none', 'weekly', 'monthly', 'yearly'));

-- ---------------------------------------------------------------------------
-- notes
-- ---------------------------------------------------------------------------
create table public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title text not null default '' check (char_length(title) <= 200),
  content text not null check (char_length(content) between 1 and 20000),
  fts tsvector generated always as (to_tsvector('simple', title || ' ' || content)) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index notes_user_updated_idx on public.notes (user_id, updated_at desc);
create index notes_fts_idx on public.notes using gin (fts);
create trigger set_updated_at before update on public.notes for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- knowledge base: documents and their searchable text chunks
-- ---------------------------------------------------------------------------
create table public.documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 255),
  mime_type text,
  size_bytes bigint not null default 0,
  storage_path text not null,
  status text not null default 'processing' check (status in ('processing', 'ready', 'failed')),
  error text,
  char_count integer not null default 0,
  truncated boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index documents_user_created_idx on public.documents (user_id, created_at desc);
create trigger set_updated_at before update on public.documents for each row execute function public.set_updated_at();

create table public.document_chunks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  chunk_index integer not null,
  content text not null check (char_length(content) between 1 and 4000),
  fts tsvector generated always as (to_tsvector('simple', content)) stored,
  unique (document_id, chunk_index)
);
create index document_chunks_fts_idx on public.document_chunks using gin (fts);
create index document_chunks_user_idx on public.document_chunks (user_id);

-- ---------------------------------------------------------------------------
-- push notification subscriptions (one per device/browser)
-- ---------------------------------------------------------------------------
create table public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text,
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

-- ---------------------------------------------------------------------------
-- action requests: sensitive actions J proposes and the user approves or rejects
-- ---------------------------------------------------------------------------
create table public.action_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  conversation_id uuid references public.conversations (id) on delete set null,
  tool text not null,
  args jsonb not null default '{}',
  summary text not null,
  status text not null default 'pending'
    check (status in ('pending', 'rejected', 'succeeded', 'failed')),
  result text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);
create index action_requests_user_status_idx on public.action_requests (user_id, status, created_at desc);

-- ---------------------------------------------------------------------------
-- Row Level Security for new tables
-- ---------------------------------------------------------------------------
alter table public.notes enable row level security;
alter table public.documents enable row level security;
alter table public.document_chunks enable row level security;
alter table public.push_subscriptions enable row level security;
alter table public.action_requests enable row level security;

create policy "Own rows" on public.notes
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows" on public.documents
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "Own rows" on public.push_subscriptions
  for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

create policy "Own chunks: read" on public.document_chunks
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own chunks: insert" on public.document_chunks
  for insert to authenticated with check (
    (select auth.uid()) = user_id
    and exists (select 1 from public.documents d where d.id = document_id and d.user_id = (select auth.uid()))
  );
create policy "Own chunks: delete" on public.document_chunks
  for delete to authenticated using ((select auth.uid()) = user_id);

-- Requests can be created and read by their owner; only pending ones can change,
-- so a decided request is a permanent record.
create policy "Own requests: read" on public.action_requests
  for select to authenticated using ((select auth.uid()) = user_id);
create policy "Own requests: insert" on public.action_requests
  for insert to authenticated with check ((select auth.uid()) = user_id and status = 'pending');
create policy "Own requests: decide" on public.action_requests
  for update to authenticated
  using ((select auth.uid()) = user_id and status = 'pending')
  with check ((select auth.uid()) = user_id);

-- ---------------------------------------------------------------------------
-- Search functions. SECURITY INVOKER: Row Level Security still applies,
-- so each user only ever searches their own rows.
-- ---------------------------------------------------------------------------
create or replace function public.search_memories(query text, max_results integer default 20)
returns table (id uuid, category text, kind text, content text, updated_at timestamptz, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.category, m.kind, m.content, m.updated_at,
         coalesce(pg_catalog.ts_rank(m.fts, q.tsq), 0)::real as rank
  from public.memories m
  cross join public.or_tsquery(query) as q(tsq)
  where m.status = 'active'
    and (m.expires_at is null or m.expires_at > now())
    and ((q.tsq is not null and m.fts @@ q.tsq) or m.content ilike '%' || query || '%')
  order by rank desc, m.updated_at desc
  limit least(greatest(max_results, 1), 50);
$$;

create or replace function public.search_messages(query text, max_results integer default 20)
returns table (
  message_id uuid, conversation_id uuid, conversation_title text,
  role text, content text, created_at timestamptz, rank real
)
language sql
stable
security invoker
set search_path = ''
as $$
  select m.id, m.conversation_id, c.title, m.role, m.content, m.created_at,
         coalesce(pg_catalog.ts_rank(m.fts, q.tsq), 0)::real as rank
  from public.messages m
  join public.conversations c on c.id = m.conversation_id
  cross join public.or_tsquery(query) as q(tsq)
  where (q.tsq is not null and m.fts @@ q.tsq) or m.content ilike '%' || query || '%'
  order by rank desc, m.created_at desc
  limit least(greatest(max_results, 1), 50);
$$;

create or replace function public.search_knowledge(query text, max_results integer default 8)
returns table (source_type text, source_id uuid, source_name text, content text, rank real)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from (
    select 'document'::text, d.id, d.name, ch.content,
           coalesce(pg_catalog.ts_rank(ch.fts, q.tsq), 0)::real as rank
    from public.document_chunks ch
    join public.documents d on d.id = ch.document_id
    cross join public.or_tsquery(query) as q(tsq)
    where d.status = 'ready'
      and ((q.tsq is not null and ch.fts @@ q.tsq) or ch.content ilike '%' || query || '%')
    union all
    select 'note'::text, n.id, coalesce(nullif(n.title, ''), 'Untitled note'), n.content,
           coalesce(pg_catalog.ts_rank(n.fts, q.tsq), 0)::real as rank
    from public.notes n
    cross join public.or_tsquery(query) as q(tsq)
    where (q.tsq is not null and n.fts @@ q.tsq) or n.content ilike '%' || query || '%' or n.title ilike '%' || query || '%'
  ) results
  order by rank desc
  limit least(greatest(max_results, 1), 20);
$$;

-- ---------------------------------------------------------------------------
-- Private file storage: each user can only touch files under their own folder
-- (path = <user id>/<document id>/<file name>).
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 20971520)
on conflict (id) do nothing;

create policy "Own documents: read" on storage.objects
  for select to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own documents: upload" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "Own documents: delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'documents' and (storage.foldername(name))[1] = (select auth.uid())::text);
