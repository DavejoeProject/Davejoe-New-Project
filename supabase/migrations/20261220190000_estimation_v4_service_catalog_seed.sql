-- Seed the V4 service catalogue structure for the canonical Davejoe company.
-- This migration adds category and service-template records only.
-- It deliberately does not invent rates, product coverage, labour productivity,
-- prices, formula versions, or approvals. Operational standards must be supplied
-- and approved by Davejoe's technical and management owners.


-- No estimation table is public-facing. Remove inherited/direct anonymous table grants;
-- authenticated and service_role grants plus each table's RLS policy remain intact.
revoke all on table public.estimation_approval_events from public, anon;
revoke all on table public.estimation_catalog_items from public, anon;
revoke all on table public.estimation_catalog_prices from public, anon;
revoke all on table public.estimation_drawing_sheets from public, anon;
revoke all on table public.estimation_estimate_costs from public, anon;
revoke all on table public.estimation_estimates from public, anon;
revoke all on table public.estimation_formula_test_cases from public, anon;
revoke all on table public.estimation_formula_test_runs from public, anon;
revoke all on table public.estimation_formula_versions from public, anon;
revoke all on table public.estimation_formulas from public, anon;
revoke all on table public.estimation_knowledge_items from public, anon;
revoke all on table public.estimation_knowledge_versions from public, anon;
revoke all on table public.estimation_measurements from public, anon;
revoke all on table public.estimation_services from public, anon;
revoke all on table public.estimation_work_packages from public, anon;

do $seed$
begin
  if (select count(*) from public.companies where slug = 'davejoe-interiors') <> 1 then
    raise exception 'Expected exactly one canonical Davejoe company record with slug davejoe-interiors';
  end if;
end;
$seed$;

insert into public.estimation_services (
  company_id, parent_service_id, service_code, name, description,
  unit_of_measure, sort_order, is_active
)
select
  c.id, null, v.service_code, v.name, v.description, null, v.sort_order, true
from public.companies c
cross join (values
  ('CAT-PAINTING', 'Painting',
   'V4 category. The specialised painting calculator covers interior, exterior, ceiling, door/wood, metal, pattern/geometric, mural and stencil work. Product-specific rates and technical rules must be approved before operational use.', 10),
  ('CAT-FURNITURE-WOODWORK', 'Furniture & Woodwork',
   'V4 specialised furniture and woodwork category. Carcass templates, component schedules, cutting, offcut and production rules require separate implementation and technical sign-off.', 20),
  ('CAT-POP-CEILINGS', 'POP & Ceilings',
   'V4 specialised POP and ceiling category. Confirm installation methods, profiles, material take-off and labour standards before publishing calculators.', 30),
  ('CAT-SURFACE-PREPARATION', 'Surface Preparation',
   'V4 service group for substrate preparation and levelling systems.', 40),
  ('CAT-SPECIAL-EFFECTS', 'Special Effects',
   'V4 service group for decorative and textured wall finishes. Exact product system and application method must be versioned.', 50),
  ('CAT-CEILINGS-PARTITIONS', 'Ceilings & Partitions',
   'V4 service group for drywall, gypsum, suspended grid and tile-ceiling systems.', 60),
  ('CAT-WALL-COVERINGS', 'Wall Coverings',
   'V4 service group for wallpaper and patterned roll systems.', 70),
  ('CAT-WALL-CLADDING', 'Wall Cladding',
   'V4 service group for sheet, panel, slab and decorative wall-cladding systems.', 80),
  ('CAT-FLOORING', 'Flooring',
   'V4 service group for resin, tile, concrete, SPC, vinyl and laminate floor systems.', 90),
  ('CAT-FURNITURE-UPHOLSTERY', 'Furniture & Upholstery',
   'V4 service group for upholstery and padded wall/furniture panels.', 100),
  ('CAT-JOINERY', 'Joinery',
   'V4 service group for door installation and joinery work.', 110)
) as v(service_code,name,description,sort_order)
where c.slug = 'davejoe-interiors'
on conflict (company_id, service_code) do nothing;

insert into public.estimation_services (
  company_id, parent_service_id, service_code, name, description,
  unit_of_measure, sort_order, is_active
)
select
  c.id, parent.id, v.service_code, v.name,
  'V4 reference template only. Configure exact products, consumption, wastage, labour and tools; do not use operationally until technical evidence and approval are recorded.',
  v.unit_of_measure, v.sort_order, true
from (values
  ('SVC-WALL-SCREEDING-PUTTY', 'CAT-SURFACE-PREPARATION', 'Wall screeding / putty', 'm²', 10),
  ('SVC-MARBLE-EFFECT', 'CAT-SPECIAL-EFFECTS', 'Marble effect', 'm²', 10),
  ('SVC-TRAVERTINO', 'CAT-SPECIAL-EFFECTS', 'Travertino', 'm²', 20),
  ('SVC-SAVANNA', 'CAT-SPECIAL-EFFECTS', 'Savanna', 'm²', 30),
  ('SVC-ROYAL-PALACE', 'CAT-SPECIAL-EFFECTS', 'Royal Palace', 'm²', 40),
  ('SVC-VELVET-VELVETO', 'CAT-SPECIAL-EFFECTS', 'Velvet / Velveto', 'm²', 50),
  ('SVC-PATTERN-PAINTING-MURALS', 'CAT-SPECIAL-EFFECTS', 'Pattern painting / murals', 'm²', 60),
  ('SVC-DRYWALL-GYPSUM-PARTITIONS', 'CAT-CEILINGS-PARTITIONS', 'Drywall / gypsum partitions', 'm²', 10),
  ('SVC-SUSPENDED-GRID-TILE-CEILING', 'CAT-CEILINGS-PARTITIONS', 'Suspended grid / tile ceiling', 'm²', 20),
  ('SVC-WALLPAPER-PATTERNED-ROLLS', 'CAT-WALL-COVERINGS', 'Wallpaper / patterned rolls', 'm²', 10),
  ('SVC-UV-MARBLE-PVC-CLADDING', 'CAT-WALL-CLADDING', 'UV marble / PVC cladding', 'm²', 10),
  ('SVC-WPC-FLUTED-CLADDING', 'CAT-WALL-CLADDING', 'WPC / fluted cladding', 'm²', 20),
  ('SVC-MDF-HDF-CLADDING', 'CAT-WALL-CLADDING', 'MDF / HDF cladding', 'm²', 30),
  ('SVC-3D-DECORATIVE-PANELS', 'CAT-WALL-CLADDING', '3D / decorative panels', 'm²', 40),
  ('SVC-STONE-PORCELAIN-MARBLE-SLABS', 'CAT-WALL-CLADDING', 'Stone / porcelain / marble slabs', 'm²', 50),
  ('SVC-ACP-CLADDING', 'CAT-WALL-CLADDING', 'ACP cladding', 'm²', 60),
  ('SVC-EPOXY-FLOORING', 'CAT-FLOORING', 'Epoxy flooring', 'm²', 10),
  ('SVC-3D-EPOXY-FLOORING', 'CAT-FLOORING', '3D epoxy flooring', 'm²', 20),
  ('SVC-STAMPED-CONCRETE', 'CAT-FLOORING', 'Stamped concrete', 'm²', 30),
  ('SVC-FLOOR-WALL-TILING', 'CAT-FLOORING', 'Floor / wall tiling', 'm²', 40),
  ('SVC-SPC-CLICK-FLOORING', 'CAT-FLOORING', 'SPC click flooring', 'm²', 50),
  ('SVC-VINYL-PLANK-TILE', 'CAT-FLOORING', 'Vinyl plank / tile', 'm²', 60),
  ('SVC-LAMINATE-FLOORING', 'CAT-FLOORING', 'Laminate flooring', 'm²', 70),
  ('SVC-SHEET-VINYL-FLOORING', 'CAT-FLOORING', 'Sheet vinyl flooring', 'm²', 80),
  ('SVC-UPHOLSTERY-PADDED-PANELS', 'CAT-FURNITURE-UPHOLSTERY', 'Upholstery / padded panels', 'm²', 10),
  ('SVC-DOOR-INSTALLATION', 'CAT-JOINERY', 'Door installation', 'set', 10),
  ('SVC-EXTERIOR-WEATHER-SHIELD-PAINTING', 'CAT-PAINTING', 'Exterior / weather-shield painting', 'm²', 10)
) as v(service_code,parent_code,name,unit_of_measure,sort_order)
join public.companies c on c.slug = 'davejoe-interiors'
join public.estimation_services parent
  on parent.company_id = c.id
 and parent.service_code = v.parent_code
where c.slug = 'davejoe-interiors'
on conflict (company_id, service_code) do nothing;

