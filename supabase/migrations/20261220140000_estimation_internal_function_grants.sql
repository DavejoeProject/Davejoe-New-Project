-- Keep evaluator/validator and trigger functions internal to trusted server-side workflows.
revoke all on function public.estimation_eval_formula_node(jsonb,jsonb,integer) from public, anon, authenticated;
grant execute on function public.estimation_eval_formula_node(jsonb,jsonb,integer) to service_role;

revoke all on function public.estimation_validate_formula_inputs(jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.estimation_validate_formula_inputs(jsonb,jsonb) to service_role;

revoke all on function public.estimation_enforce_company_references() from public, anon, authenticated;
revoke all on function public.estimation_guard_approval_event() from public, anon, authenticated;
revoke all on function public.estimation_guard_approved_estimate() from public, anon, authenticated;
revoke all on function public.estimation_guard_approved_version() from public, anon, authenticated;
