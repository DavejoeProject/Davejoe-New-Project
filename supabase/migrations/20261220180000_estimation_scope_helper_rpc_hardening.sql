-- The scope-edit predicate is called by RLS policies and trigger guards, not as a public RPC.
-- Keep authenticated policy evaluation while closing direct anonymous RPC access.
revoke all on function public.estimation_can_edit_scope(uuid,uuid) from public, anon;
grant execute on function public.estimation_can_edit_scope(uuid,uuid) to authenticated;
