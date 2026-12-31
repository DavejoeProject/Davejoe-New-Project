-- Link the wall-paint and primer outputs to their company-scoped technical knowledge versions.
-- Both referenced knowledge versions are draft/demo-only. This records provenance without approving it.

update public.estimation_calculator_versions v
set outputs = (
  select jsonb_agg(
    case
      when o.value->>'key' = 'finish_paint_l' then
        jsonb_set(
          o.value, '{knowledge_version_refs}',
          jsonb_build_array((
            select kv.id::text
            from public.estimation_knowledge_versions kv
            join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id
            where ki.company_id=v.company_id
              and ki.knowledge_code='PAINT-EMULSION-COVERAGE-CEO-R1'
              and kv.status='draft' and kv.demo_only=true
            order by kv.version_number desc limit 1
          ))
        )
      when o.value->>'key' = 'primer_l' then
        jsonb_set(
          o.value, '{knowledge_version_refs}',
          jsonb_build_array((
            select kv.id::text
            from public.estimation_knowledge_versions kv
            join public.estimation_knowledge_items ki on ki.id=kv.knowledge_item_id
            where ki.company_id=v.company_id
              and ki.knowledge_code='PAINT-PRIMER-COVERAGE-PENDING-R1'
              and kv.status='draft' and kv.demo_only=true
            order by kv.version_number desc limit 1
          ))
        )
      else o.value
    end
    order by o.ordinality
  )
  from jsonb_array_elements(v.outputs) with ordinality as o(value, ordinality)
)
where v.id='6e5719fa-b275-4add-a3f8-c62b12b2bc50'
  and v.status='draft'
  and v.demo_only=true
  and exists (
    select 1
    from public.estimation_knowledge_items ki
    join public.estimation_knowledge_versions kv on kv.knowledge_item_id=ki.id
    where ki.company_id=v.company_id
      and ki.knowledge_code='PAINT-EMULSION-COVERAGE-CEO-R1'
      and kv.status='draft' and kv.demo_only=true
  )
  and exists (
    select 1
    from public.estimation_knowledge_items ki
    join public.estimation_knowledge_versions kv on kv.knowledge_item_id=ki.id
    where ki.company_id=v.company_id
      and ki.knowledge_code='PAINT-PRIMER-COVERAGE-PENDING-R1'
      and kv.status='draft' and kv.demo_only=true
  );
