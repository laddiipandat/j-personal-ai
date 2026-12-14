-- Newer Supabase projects do not grant table privileges to the API roles automatically.
-- Grant them explicitly. Row Level Security (already enabled on every table) still
-- limits each signed-in user to their own rows. The anon (signed-out) role gets nothing.

grant usage on schema public to authenticated, service_role;

grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

-- The audit log is append-only for users.
revoke update, delete on public.action_logs from authenticated;

grant execute on function public.or_tsquery(text) to authenticated, service_role;
grant execute on function public.search_memories(text, integer) to authenticated, service_role;
grant execute on function public.search_messages(text, integer) to authenticated, service_role;
grant execute on function public.search_knowledge(text, integer) to authenticated, service_role;

-- Tables added by future migrations get the same access.
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant usage, select on sequences to authenticated, service_role;
