-- Remove overlapping permissive SELECT policies on the original Estimation tables.
-- Read access remains governed by the existing *_select policies.
-- Configure/test permissions are retained for INSERT, UPDATE and DELETE only.

-- Services
drop policy if exists estimation_services_manage on public.estimation_services;
drop policy if exists estimation_services_insert on public.estimation_services;
create policy estimation_services_insert on public.estimation_services
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_services_update on public.estimation_services;
create policy estimation_services_update on public.estimation_services
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_services_delete on public.estimation_services;
create policy estimation_services_delete on public.estimation_services
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Product and brand catalogue
drop policy if exists estimation_catalog_items_manage on public.estimation_catalog_items;
drop policy if exists estimation_catalog_items_insert on public.estimation_catalog_items;
create policy estimation_catalog_items_insert on public.estimation_catalog_items
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_catalog_items_update on public.estimation_catalog_items;
create policy estimation_catalog_items_update on public.estimation_catalog_items
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_catalog_items_delete on public.estimation_catalog_items;
create policy estimation_catalog_items_delete on public.estimation_catalog_items
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Commercial catalogue pricing: pricing access remains required for each write.
drop policy if exists estimation_catalog_prices_manage on public.estimation_catalog_prices;
drop policy if exists estimation_catalog_prices_insert on public.estimation_catalog_prices;
create policy estimation_catalog_prices_insert on public.estimation_catalog_prices
for insert to authenticated
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
);
drop policy if exists estimation_catalog_prices_update on public.estimation_catalog_prices;
create policy estimation_catalog_prices_update on public.estimation_catalog_prices
for update to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
)
with check (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
);
drop policy if exists estimation_catalog_prices_delete on public.estimation_catalog_prices;
create policy estimation_catalog_prices_delete on public.estimation_catalog_prices
for delete to authenticated
using (
  public.auth_has_company_id_access(company_id)
  and public.auth_has_permission('estimation.configure')
  and public.auth_has_permission('estimation.pricing.view')
);

-- Technical knowledge identities
drop policy if exists estimation_knowledge_items_manage on public.estimation_knowledge_items;
drop policy if exists estimation_knowledge_items_insert on public.estimation_knowledge_items;
create policy estimation_knowledge_items_insert on public.estimation_knowledge_items
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_knowledge_items_update on public.estimation_knowledge_items;
create policy estimation_knowledge_items_update on public.estimation_knowledge_items
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_knowledge_items_delete on public.estimation_knowledge_items;
create policy estimation_knowledge_items_delete on public.estimation_knowledge_items
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Versioned technical knowledge
drop policy if exists estimation_knowledge_versions_manage on public.estimation_knowledge_versions;
drop policy if exists estimation_knowledge_versions_insert on public.estimation_knowledge_versions;
create policy estimation_knowledge_versions_insert on public.estimation_knowledge_versions
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_knowledge_versions_update on public.estimation_knowledge_versions;
create policy estimation_knowledge_versions_update on public.estimation_knowledge_versions
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_knowledge_versions_delete on public.estimation_knowledge_versions;
create policy estimation_knowledge_versions_delete on public.estimation_knowledge_versions
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Formula identities
drop policy if exists estimation_formulas_manage on public.estimation_formulas;
drop policy if exists estimation_formulas_insert on public.estimation_formulas;
create policy estimation_formulas_insert on public.estimation_formulas
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_formulas_update on public.estimation_formulas;
create policy estimation_formulas_update on public.estimation_formulas
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_formulas_delete on public.estimation_formulas;
create policy estimation_formulas_delete on public.estimation_formulas
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Versioned formulas
drop policy if exists estimation_formula_versions_manage on public.estimation_formula_versions;
drop policy if exists estimation_formula_versions_insert on public.estimation_formula_versions;
create policy estimation_formula_versions_insert on public.estimation_formula_versions
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_formula_versions_update on public.estimation_formula_versions;
create policy estimation_formula_versions_update on public.estimation_formula_versions
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));
drop policy if exists estimation_formula_versions_delete on public.estimation_formula_versions;
create policy estimation_formula_versions_delete on public.estimation_formula_versions
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.configure'));

-- Formula test cases
drop policy if exists estimation_formula_test_cases_manage on public.estimation_formula_test_cases;
drop policy if exists estimation_formula_test_cases_insert on public.estimation_formula_test_cases;
create policy estimation_formula_test_cases_insert on public.estimation_formula_test_cases
for insert to authenticated
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'));
drop policy if exists estimation_formula_test_cases_update on public.estimation_formula_test_cases;
create policy estimation_formula_test_cases_update on public.estimation_formula_test_cases
for update to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'))
with check (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'));
drop policy if exists estimation_formula_test_cases_delete on public.estimation_formula_test_cases;
create policy estimation_formula_test_cases_delete on public.estimation_formula_test_cases
for delete to authenticated
using (public.auth_has_company_id_access(company_id) and public.auth_has_permission('estimation.test'));

