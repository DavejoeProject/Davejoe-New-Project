-- Add named painting and ceiling work-method calculator profiles.
-- Calculator definitions are added separately as demo-only, parameterised starters.
-- Product coverage, wastage, board sizes, fixing densities and labour rates are NEVER assumed here.

do $migration$
declare
  v_company_id uuid;
begin
  select id into v_company_id
  from public.companies
  where slug='davejoe-interiors';

  if v_company_id is null then
    raise exception 'Davejoe Interiors company was not found; calculator profiles were not seeded';
  end if;

  -- Rename the existing category shell to the first supported painting method.
  update public.estimation_calculators c
  set name='Interior wall emulsion painting',
      calculator_type='painting',
      description='Parametric interior wall coating calculator. Product coverage, coat count, wastage and labour inputs must be supported by approved technical evidence.',
      updated_at=now()
  from public.estimation_services s
  where c.company_id=v_company_id
    and c.service_id=s.id
    and s.company_id=v_company_id
    and s.service_code='CAT-PAINTING'
    and c.calculator_code='CALC-CAT-PAINTING';

  -- Preserve the existing exterior profile but make its engine classification explicit.
  update public.estimation_calculators c
  set calculator_type='painting',
      description='Exterior/weather-shield coating system. Confirm substrate, exposure, primer/topcoat compatibility and product-specific coverage before publication.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code='CALC-SVC-EXTERIOR-WEATHER-SHIELD-PAINTING';

  -- Named method profiles under Painting allow one service area to support
  -- distinct coating systems without forcing them into one blended calculator.
  insert into public.estimation_calculators(
    company_id,service_id,calculator_code,name,calculator_type,description,is_active
  )
  select
    v_company_id,s.id,v.calculator_code,v.name,v.calculator_type,v.description,true
  from public.estimation_services s
  cross join (values
    (
      'CALC-CAT-PAINTING-CEILING-EMULSION',
      'Interior ceiling emulsion painting',
      'painting',
      'Ceiling coating system with explicit coverage, coats, wastage and labour inputs.'
    ),
    (
      'CALC-CAT-PAINTING-WOOD-DOORS',
      'Wood, doors and joinery coating',
      'painting',
      'Wood primer and enamel/topcoat quantities. Confirm coated faces, substrate preparation and product coverage.'
    ),
    (
      'CALC-CAT-PAINTING-METAL',
      'Metal and steel protective coating',
      'painting',
      'Anti-corrosion primer and protective enamel quantities. Confirm exposure class, surface preparation and coating system.'
    )
  ) as v(calculator_code,name,calculator_type,description)
  where s.company_id=v_company_id
    and s.service_code='CAT-PAINTING'
  on conflict (company_id,calculator_code) do nothing;

  -- Keep specialist decorative finishes separate. A decorative coating system
  -- must never inherit a standard emulsion consumption rate by accident.
  update public.estimation_calculators c
  set calculator_type='specialist',
      description=coalesce(c.description,'') || ' Product-specific coverage and application system must be evidenced and approved before operational use.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code in (
      'CALC-SVC-PATTERN-PAINTING-MURALS',
      'CALC-SVC-MARBLE-EFFECT',
      'CALC-SVC-TRAVERTINO',
      'CALC-SVC-SAVANNA',
      'CALC-SVC-ROYAL-PALACE',
      'CALC-SVC-VELVET-VELVETO'
    );

  update public.estimation_calculators c
  set calculator_type='specialist',
      description='Wall putty/screeding system. Consumption must reference approved product kg per m² per mm, application thickness and preparation productivity.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code='CALC-SVC-WALL-SCREEDING-PUTTY';

  -- The existing POP category calculator becomes the plain POP ceiling system.
  update public.estimation_calculators c
  set name='Plain POP ceiling system',
      calculator_type='ceiling_pop',
      description='POP ceiling material and labour take-off using approved powder, mesh, channel, hanger and fixing rates.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code='CALC-CAT-POP-CEILINGS';

  update public.estimation_calculators c
  set calculator_type='ceiling_pop',
      description='Drywall/gypsum partition quantity take-off. Confirm board faces, board format, framing detail, jointing and installation productivity.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code='CALC-SVC-DRYWALL-GYPSUM-PARTITIONS';

  update public.estimation_calculators c
  set calculator_type='ceiling_pop',
      description='Suspended grid/tile ceiling quantity take-off. Confirm tile format, runner/tee layout, hangers, perimeter angle and manufacturer system.',
      updated_at=now()
  where c.company_id=v_company_id
    and c.calculator_code='CALC-SVC-SUSPENDED-GRID-TILE-CEILING';

  insert into public.estimation_calculators(
    company_id,service_id,calculator_code,name,calculator_type,description,is_active
  )
  select
    v_company_id,s.id,v.calculator_code,v.name,'ceiling_pop',v.description,true
  from public.estimation_services s
  cross join (values
    (
      'CALC-CAT-POP-CEILINGS-FEATURE',
      'POP feature, stepped ceiling and bulkhead',
      'Feature ceiling with additional edge length, feature framing, board strips and labour measured separately.'
    ),
    (
      'CALC-CAT-POP-CEILINGS-CORNICE',
      'POP cornice and perimeter moulding',
      'Linear cornice profile. Stock piece length, adhesive consumption, cutting waste and labour are explicit inputs.'
    ),
    (
      'CALC-CAT-POP-CEILINGS-GYPSUM-BOARD',
      'Gypsum board ceiling system',
      'Board sheet, framing, furring, fixing, jointing, insulation and labour take-off from approved system data.'
    )
  ) as v(calculator_code,name,description)
  where s.company_id=v_company_id
    and s.service_code='CAT-POP-CEILINGS'
  on conflict (company_id,calculator_code) do nothing;

end;
$migration$;

comment on table public.estimation_calculators is
  'Company-scoped service/work-method calculator profiles. Operational versions require approved technical evidence and passing full-output tests.';
