-- Davejoe Estimation V4: stage the known interior emulsion/primer inputs as unverified data.
-- This migration intentionally creates draft/demo records only. It does not publish a calculator,
-- create price records, infer manufacturer coverage, or set an active calculator version.

begin;

do $$
declare
  v_company uuid := 'd680065d-71f3-4958-be6b-bbf6d0149c3f';
  v_service uuid := '3375b5c8-2606-42ea-a47b-6b4f94d6a264';
  v_calculator uuid := 'cbe1155c-39a2-4db1-924b-daef38abedf5';
  v_emulsion uuid;
  v_primer uuid;
  v_ref text := 'Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html — Technical Addendum 01 / PAINT-01-r3-draft (13 December 2026; stored in Davejoe Library)';
  v_evidence jsonb;
  v_input_schema jsonb;
  v_outputs jsonb;
  v_version integer;
begin
  if not exists (
    select 1 from public.estimation_services
    where id = v_service and company_id = v_company and service_code = 'CAT-PAINTING'
  ) then
    raise exception 'Davejoe Painting service was not found in the expected company scope';
  end if;

  if not exists (
    select 1 from public.estimation_calculators
    where id = v_calculator and company_id = v_company and service_id = v_service
      and calculator_code = 'CALC-CAT-PAINTING'
  ) then
    raise exception 'Davejoe interior wall emulsion calculator profile was not found';
  end if;

  insert into public.estimation_catalog_items
    (company_id, item_code, item_type, name, brand, product_model, specification, unit_of_measure, is_active)
  values
    (
      v_company, 'LEGACY-REHAB-EMULSION-STANDARD', 'material',
      'Emulsion (standard)', 'Rehab Global Resources Ltd', null,
      jsonb_build_object(
        'source_type','legacy_inventory_material',
        'source_material_id','15d563aa-ef8d-4b1e-8cbd-b3b2f7574d9c',
        'source_material_code','STAND EMULSION S/E',
        'legacy_description','Emulsion standard',
        'legacy_unit_of_measure','liters',
        'technical_status','unverified',
        'brand_identity_status','legacy supplier/brand label; manufacturer identity not verified',
        'pack_volume_l',null,
        'coverage_m2_per_litre_per_coat',null,
        'technical_data_sheet_url',null,
        'validation_gaps',jsonb_build_array(
          'Exact manufacturer and product/SKU label required',
          'Pack size and net volume required',
          'Current manufacturer TDS/SDS required',
          'Product-specific coverage and application method not validated',
          'No accepted site trial is recorded'
        )
      ),
      'L', true
    ),
    (
      v_company, 'LEGACY-REHAB-PRIMER-EMULSION', 'material',
      'Primer Emulsion', 'Rehab Global Resources Ltd', null,
      jsonb_build_object(
        'source_type','legacy_inventory_material',
        'source_material_id','cbea744e-4533-4c27-adc3-127e3ad3f4e4',
        'source_material_code','PRIM-EMU E/E',
        'legacy_description','Primer Emulsion standard',
        'legacy_unit_of_measure','liters',
        'technical_status','unverified',
        'brand_identity_status','legacy supplier/brand label; manufacturer identity not verified',
        'pack_volume_l',null,
        'coverage_m2_per_litre_per_coat',null,
        'technical_data_sheet_url',null,
        'validation_gaps',jsonb_build_array(
          'Exact manufacturer and product/SKU label required',
          'Pack size and net volume required',
          'Current manufacturer TDS/SDS required',
          'Primer coverage and substrate suitability not validated',
          'No accepted site trial is recorded'
        )
      ),
      'L', true
    )
  on conflict (company_id, item_code) do nothing;

  select id into v_emulsion from public.estimation_catalog_items
  where company_id = v_company and item_code = 'LEGACY-REHAB-EMULSION-STANDARD';
  select id into v_primer from public.estimation_catalog_items
  where company_id = v_company and item_code = 'LEGACY-REHAB-PRIMER-EMULSION';

  if v_emulsion is null or v_primer is null then
    raise exception 'Could not resolve the staged emulsion and primer catalogue entries';
  end if;

  v_evidence := jsonb_build_array(v_ref);

  -- CEO-stated figure recorded as knowledge, not as a product-approved specification.
  insert into public.estimation_knowledge_items
    (company_id, service_id, catalog_item_id, knowledge_code, knowledge_type, name, description, is_active)
  values
    (
      v_company, v_service, v_emulsion,
      'PAINT-EMULSION-COVERAGE-CEO-R1',
      'material_consumption',
      'Regular emulsion coverage — CEO-stated baseline',
      '8 m² per litre per coat is recorded in the Davejoe technical package as a CEO-stated baseline. It is not a manufacturer TDS rate or verified Rehab product rate.',
      true
    ),
    (
      v_company, v_service, v_primer,
      'PAINT-PRIMER-COVERAGE-PENDING-R1',
      'material_consumption',
      'Interior masonry primer coverage — pending product evidence',
      'The Davejoe technical package records one primer coat normally and a second only where the specified undercoat/stain-blocking system requires it. Exact product coverage remains pending.',
      true
    ),
    (
      v_company, v_service, null,
      'PAINT-COAT-POLICY-CEO-R1',
      'installation_method',
      'Interior wall coating coat policy — CEO-stated',
      'The Davejoe technical package records two to three finish coats and normally one primer coat. Product TDS, colour/hiding requirements, substrate and approved system govern the final specification.',
      true
    ),
    (
      v_company, v_service, null,
      'PAINT-WALL-LABOUR-PRODUCTIVITY-PENDING-R1',
      'labour_productivity',
      'Interior wall painting task productivity — pending site trials',
      'No measured Davejoe wall-painting productivity records or completed comparable painting-job records were found in production.',
      true
    ),
    (
      v_company, v_service, null,
      'PAINT-WALL-WASTAGE-PENDING-R1',
      'wastage_allowance',
      'Interior wall coating wastage — pending site trials',
      'No approved product-specific or measured site wastage percentage is available. Do not infer a default.',
      true
    )
  on conflict (company_id, knowledge_code) do nothing;

  -- Add first immutable-after-approval knowledge drafts only when no version exists.
  insert into public.estimation_knowledge_versions
    (company_id, knowledge_item_id, version_number, definition, input_schema, evidence_refs,
     technical_notes, demo_only, status)
  select
    v_company, k.id, 1,
    case k.knowledge_code
      when 'PAINT-EMULSION-COVERAGE-CEO-R1' then
        jsonb_build_object(
          'parameter','coverage_m2_per_litre_per_coat',
          'value',8,
          'unit','m²/L/coat',
          'provenance','CEO-stated baseline recorded in Davejoe Technical Addendum 01',
          'status','unverified_ceo_benchmark',
          'product_specific',false,
          'catalog_item_code','LEGACY-REHAB-EMULSION-STANDARD',
          'release_conditions',jsonb_build_array(
            'Confirm exact manufacturer and product SKU',
            'Attach current manufacturer TDS/SDS',
            'Run at least three comparable accepted site trials',
            'Record substrate condition, coats, net product consumed, accepted area and direct task hours',
            'Technical Officer review and authorised approval'
          )
        )
      when 'PAINT-PRIMER-COVERAGE-PENDING-R1' then
        jsonb_build_object(
          'parameter','coverage_m2_per_litre_per_coat',
          'value',null,
          'unit','m²/L/coat',
          'primer_coat_policy',jsonb_build_object(
            'normal_coats',1,
            'additional_coats',2,
            'additional_coats_condition','only where an approved undercoat/stain-blocking system and its product instructions require it'
          ),
          'status','pending_product_evidence',
          'product_specific',true,
          'catalog_item_code','LEGACY-REHAB-PRIMER-EMULSION',
          'release_conditions',jsonb_build_array(
            'Confirm exact primer manufacturer and product SKU',
            'Attach current manufacturer TDS/SDS',
            'Confirm substrate, surface preparation and compatibility',
            'Run at least three comparable accepted site trials',
            'Technical Officer review and authorised approval'
          )
        )
      when 'PAINT-COAT-POLICY-CEO-R1' then
        jsonb_build_object(
          'finish_coats',jsonb_build_object('minimum',2,'maximum',3,'provenance','CEO-stated','status','draft_policy'),
          'primer_coats',jsonb_build_object('normal',1,'exceptional',2,'exceptional_condition','specified undercoat/stain-blocking system requires it','provenance','CEO-stated','status','draft_policy'),
          'decision_inputs',jsonb_build_array('product TDS','substrate condition','colour change and hiding','approved system specification')
        )
      when 'PAINT-WALL-LABOUR-PRODUCTIVITY-PENDING-R1' then
        jsonb_build_object(
          'status','pending_site_trials',
          'approved_rate',null,
          'unit','person-hours/m²',
          'required_trial_fields',jsonb_build_array(
            'accepted measured area','number of coats','exact product and application method',
            'substrate and preparation state','direct application person-hours by coat',
            'setup/cleanup time','interruptions','quality acceptance and rework'
          ),
          'minimum_comparable_accepted_trials',3
        )
      else
        jsonb_build_object(
          'status','pending_site_trials',
          'approved_percentage',null,
          'unit','%',
          'required_trial_fields',jsonb_build_array(
            'product issued','net product consumed','returned unused material',
            'measured spills/residue','accepted area','substrate and application method'
          ),
          'minimum_comparable_accepted_trials',3
        )
    end,
    '[]'::jsonb, v_evidence,
    'Draft technical knowledge only. No production default, no approved rate and no automatic estimate release. See the cited Davejoe technical package and complete outstanding validation conditions.',
    true, 'draft'
  from public.estimation_knowledge_items k
  where k.company_id = v_company
    and k.knowledge_code in (
      'PAINT-EMULSION-COVERAGE-CEO-R1',
      'PAINT-PRIMER-COVERAGE-PENDING-R1',
      'PAINT-COAT-POLICY-CEO-R1',
      'PAINT-WALL-LABOUR-PRODUCTIVITY-PENDING-R1',
      'PAINT-WALL-WASTAGE-PENDING-R1'
    )
    and not exists (
      select 1 from public.estimation_knowledge_versions kv
      where kv.knowledge_item_id = k.id
    );

  -- The first calculator version deliberately has no defaults for any technically unvalidated input.
  -- Demo-only status prevents it from becoming the active production version.
  v_input_schema := jsonb_build_array(
    jsonb_build_object('key','measured_area_m2','label','Measured surface area','type','number','unit','m²','required',true,'source','measurement.total_quantity','min',0),
    jsonb_build_object('key','finish_coats','label','Finish coat count','type','number','unit','coat','required',true,'min',0,'max',20),
    jsonb_build_object('key','finish_coverage_m2_per_litre','label','Approved finish coverage per litre per coat','type','number','unit','m²/L','required',true,'min',0.000001),
    jsonb_build_object('key','finish_waste_pct','label','Finish material wastage percentage','type','number','unit','%','required',true,'min',0,'max',100),
    jsonb_build_object('key','primer_coats','label','Primer coat count','type','number','unit','coat','required',true,'min',0,'max',20),
    jsonb_build_object('key','primer_coverage_m2_per_litre','label','Approved primer coverage per litre per coat','type','number','unit','m²/L','required',true,'min',0.000001),
    jsonb_build_object('key','primer_waste_pct','label','Primer material wastage percentage','type','number','unit','%','required',true,'min',0,'max',100),
    jsonb_build_object('key','labour_hours_per_m2','label','Approved labour hours per square metre','type','number','unit','h/m²','required',true,'min',0)
  );

  v_outputs := jsonb_build_array(
    jsonb_build_object(
      'key','finish_paint_l','label','Interior emulsion paint requirement',
      'output_type','material','unit','L','catalog_item_id',v_emulsion,
      'formula',jsonb_build_object(
        'op','multiply',
        'args',jsonb_build_array(
          jsonb_build_object(
            'op','divide',
            'args',jsonb_build_array(
              jsonb_build_object('op','multiply','args',jsonb_build_array(
                jsonb_build_object('op','input','key','measured_area_m2'),
                jsonb_build_object('op','input','key','finish_coats')
              )),
              jsonb_build_object('op','input','key','finish_coverage_m2_per_litre')
            )
          ),
          jsonb_build_object('op','add','args',jsonb_build_array(
            jsonb_build_object('op','const','value',1),
            jsonb_build_object('op','divide','args',jsonb_build_array(
              jsonb_build_object('op','input','key','finish_waste_pct'),
              jsonb_build_object('op','const','value',100)
            ))
          ))
        )
      )
    ),
    jsonb_build_object(
      'key','primer_l','label','Primer requirement',
      'output_type','material','unit','L','catalog_item_id',v_primer,
      'formula',jsonb_build_object(
        'op','multiply',
        'args',jsonb_build_array(
          jsonb_build_object(
            'op','divide',
            'args',jsonb_build_array(
              jsonb_build_object('op','multiply','args',jsonb_build_array(
                jsonb_build_object('op','input','key','measured_area_m2'),
                jsonb_build_object('op','input','key','primer_coats')
              )),
              jsonb_build_object('op','input','key','primer_coverage_m2_per_litre')
            )
          ),
          jsonb_build_object('op','add','args',jsonb_build_array(
            jsonb_build_object('op','const','value',1),
            jsonb_build_object('op','divide','args',jsonb_build_array(
              jsonb_build_object('op','input','key','primer_waste_pct'),
              jsonb_build_object('op','const','value',100)
            ))
          ))
        )
      )
    ),
    jsonb_build_object(
      'key','painting_labour_hours','label','Painting labour allowance',
      'output_type','labour','unit','h',
      'formula',jsonb_build_object(
        'op','multiply',
        'args',jsonb_build_array(
          jsonb_build_object('op','input','key','measured_area_m2'),
          jsonb_build_object('op','input','key','labour_hours_per_m2')
        )
      )
    )
  );

  select coalesce(max(version_number),0)+1 into v_version
  from public.estimation_calculator_versions
  where company_id=v_company and calculator_id=v_calculator;

  if not exists (
    select 1 from public.estimation_calculator_versions
    where company_id=v_company and calculator_id=v_calculator
  ) then
    insert into public.estimation_calculator_versions
      (company_id,calculator_id,version_number,input_schema,outputs,evidence_refs,
       technical_notes,demo_only,status)
    values
      (
        v_company,v_calculator,v_version,v_input_schema,v_outputs,v_evidence,
        'Demo-only draft for interior wall emulsion. The 8 m²/L/coat CEO figure is recorded in Technical Library but is not set as a default and is not approved for the Rehab item. Primer coverage, wastage and labour rates remain required inputs with no defaults. Use only illustrative fixtures in sandbox until product TDS and accepted site trials are attached. This version is not active and cannot generate production BOQ.',
        true,'draft'
      );
  end if;
end $$;

commit;
