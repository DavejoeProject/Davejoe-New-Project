import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BookOpen, CheckCircle2, FlaskConical, Layers3, Loader2, Plus, ShieldCheck } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { evaluateFormula, parseFormulaDefinition } from '../../services/estimationFormulaEngine';

type Row = Record<string, any>;
type Props = { company: Row | null; user: Row | null; services: Row[]; estimates: Row[]; workPackages: Row[]; canConfigure: boolean; canSubmit: boolean; canApprove: boolean; canVerify: boolean; canTest: boolean; onRefresh: () => Promise<void> };
const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#22372a] px-3.5 py-2.5 text-xs font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50';
const secondaryClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 disabled:opacity-50';
const pill = (status: string) => <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-semibold text-slate-600">{(status || 'draft').replaceAll('_',' ')}</span>;
const pretty = (value: unknown) => JSON.stringify(value, null, 2);
const messageFor = (error: unknown) => error && typeof error === 'object' && 'message' in error ? String((error as {message:unknown}).message) : String(error || 'Operation failed.');
const PAINT_SEED_PREVIEW = '{"area_m2":250,"coats":2,"coverage_m2_per_litre":8,"waste_rate":0.1}';
const PAINT_SEED_AST = pretty({op:'divide',args:[{op:'multiply',args:[{op:'input',key:'area_m2'},{op:'input',key:'coats'},{op:'add',args:[{op:'const',value:1},{op:'input',key:'waste_rate'}]}]},{op:'input',key:'coverage_m2_per_litre'}]});

const EstimationTechnicalPackages: React.FC<Props> = ({ company,user,services,estimates,workPackages,canConfigure,canSubmit,canApprove,canVerify,canTest,onRefresh }) => {
  const [packages,setPackages]=useState<Row[]>([]);
  const [versions,setVersions]=useState<Row[]>([]);
  const [schemas,setSchemas]=useState<Row[]>([]);
  const [runs,setRuns]=useState<Row[]>([]);
  const [loading,setLoading]=useState(true);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [packageCode,setPackageCode]=useState('');
  const [packageName,setPackageName]=useState('');
  const [packageRevision,setPackageRevision]=useState('');
  const [packageSource,setPackageSource]=useState('Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html');
  const [packageSummary,setPackageSummary]=useState('');
  const [packageDefinition,setPackageDefinition]=useState('{}');
  const [packageEvidence,setPackageEvidence]=useState('[{"type":"user_supplied_source","file":"Davejoe_Consolidated_Technical_Packages_01_03_Custom_R1.html"}]');
  const [schemaScope,setSchemaScope]=useState<'custom_reusable'|'custom_project_only'>('custom_reusable');
  const [schemaCode,setSchemaCode]=useState('');
  const [schemaName,setSchemaName]=useState('');
  const [schemaFamily,setSchemaFamily]=useState('');
  const [schemaUnit,setSchemaUnit]=useState('m²');
  const [schemaDemoOnly,setSchemaDemoOnly]=useState(true);
  const [schemaService,setSchemaService]=useState('');
  const [schemaEstimate,setSchemaEstimate]=useState('');
  const [schemaInputs,setSchemaInputs]=useState('[{"key":"area_m2","type":"number","unit":"m²","required":true}]');
  const [schemaFormula,setSchemaFormula]=useState(PAINT_SEED_AST);
  const [schemaDefinition,setSchemaDefinition]=useState('{"material_lines":[],"labour_activities":[],"tools":[],"method_steps":[],"decision_rules":[],"quality_checks":[],"safety_holds":[]}');
  const [schemaEvidence,setSchemaEvidence]=useState('[{"type":"technical_source","reference":"Add source document, TDS, site trial or CEO instruction"}]');
  const [activeSchema,setActiveSchema]=useState('');
  const [projectWorkPackageId,setProjectWorkPackageId]=useState('');
  const [testInputs,setTestInputs]=useState(PAINT_SEED_PREVIEW);
  const [testExpected,setTestExpected]=useState('68.75');
  const [testName,setTestName]=useState('250m² emulsion, two coats, 10% planning waste');
  const [testResult,setTestResult]=useState<Row|null>(null);

  const reload=useCallback(async()=>{
    if(!company?.id){setLoading(false);return;}
    setLoading(true);setError('');
    try{
      const [p,v,s,r]=await Promise.all([
        supabase.from('estimation_technical_packages').select('*').eq('company_id',company.id).order('package_code'),
        supabase.from('estimation_technical_package_versions').select('*').eq('company_id',company.id).order('created_at',{ascending:false}),
        supabase.from('estimation_service_calculator_schemas').select('*').eq('company_id',company.id).order('schema_code').order('version_number',{ascending:false}),
        supabase.from('estimation_calculator_schema_test_runs').select('*').eq('company_id',company.id).order('run_at',{ascending:false}).limit(40),
      ]);
      for(const result of [p,v,s,r]) if(result.error) throw result.error;
      setPackages(p.data||[]);setVersions(v.data||[]);setSchemas(s.data||[]);setRuns(r.data||[]);
      if(activeSchema && !(s.data||[]).some((x:Row)=>x.id===activeSchema)) setActiveSchema('');
    }catch(err){setError(messageFor(err));}
    finally{setLoading(false);}
  },[company?.id,activeSchema]);
  useEffect(()=>{void reload();},[reload]);

  const selectedSchema=useMemo(()=>schemas.find(s=>s.id===activeSchema)||null,[schemas,activeSchema]);
  const selectedRuns=useMemo(()=>runs.filter(r=>r.schema_id===activeSchema),[runs,activeSchema]);
  const selectedWorkPackages=useMemo(()=>selectedSchema?.schema_scope==='custom_project_only'?workPackages.filter(p=>p.estimate_id===selectedSchema.estimate_id):[],[workPackages,selectedSchema]);
  const runMutation=async(action:()=>Promise<void>,success:string)=>{
    setSaving(true);setError('');setNotice('');
    try{await action();setNotice(success);await reload();}
    catch(err){setError(messageFor(err));}
    finally{setSaving(false);}
  };

  const savePackage=(event:React.FormEvent)=>{
    event.preventDefault();if(!company?.id||!user?.id)return;
    void runMutation(async()=>{
      let definition:Row,evidence:unknown;
      try{definition=JSON.parse(packageDefinition||'{}');}catch{throw new Error('Package definition must be valid JSON.');}
      try{evidence=JSON.parse(packageEvidence||'[]');}catch{throw new Error('Package evidence must be valid JSON.');}
      if(!definition||typeof definition!=='object'||Array.isArray(definition))throw new Error('Package definition must be a JSON object.');
      if(!Array.isArray(evidence))throw new Error('Package evidence references must be a JSON array.');
      if(!packageCode.trim()||!packageName.trim()||!packageRevision.trim())throw new Error('Enter package code, name and revision.');
      const existing=packages.find(p=>p.package_code.toLowerCase()===packageCode.trim().toLowerCase());
      let packageId=existing?.id;
      if(!packageId){
        const {data,error:insertError}=await supabase.from('estimation_technical_packages').insert({
          company_id:company.id,package_code:packageCode.trim(),package_name:packageName.trim(),
          description:packageSummary.trim()||null,source_document:packageSource.trim()||null,
          owner_source:'user_supplied_or_approved_technical_package',created_by:user.id,
        }).select('id').single();
        if(insertError)throw insertError;packageId=data.id;
      }
      const latest=versions.filter(v=>v.package_id===packageId).reduce((n,v)=>Math.max(n,Number(v.version_number)||0),0);
      if(versions.some(v=>v.package_id===packageId&&v.revision_code===packageRevision.trim()))throw new Error('That package revision already exists. Use a new revision code.');
      const {error:versionError}=await supabase.from('estimation_technical_package_versions').insert({
        company_id:company.id,package_id:packageId,version_number:latest+1,revision_code:packageRevision.trim(),
        status:'draft',validation_status:'pending_validation',definition,evidence_refs:evidence,
        source_summary:packageSummary.trim()||null,demo_only:true,commercial_eligible:false,created_by:user.id,
      });
      if(versionError)throw versionError;
      setPackageCode('');setPackageName('');setPackageRevision('');setPackageSummary('');setPackageDefinition('{}');
    },'New package revision saved as a draft. Provisional standards remain blocked.');
  };

  const saveSchema=(event:React.FormEvent)=>{
    event.preventDefault();if(!company?.id||!user?.id)return;
    void runMutation(async()=>{
      let inputSchema:unknown,definition:Row,evidence:unknown,formula:unknown;
      try{inputSchema=JSON.parse(schemaInputs||'[]');}catch{throw new Error('Input schema must be valid JSON.');}
      try{definition=JSON.parse(schemaDefinition||'{}');}catch{throw new Error('Service configuration must be valid JSON.');}
      try{evidence=JSON.parse(schemaEvidence||'[]');}catch{throw new Error('Evidence references must be valid JSON.');}
      if(!Array.isArray(inputSchema))throw new Error('Input schema must be a JSON array.');
      if(!definition||typeof definition!=='object'||Array.isArray(definition))throw new Error('Service configuration must be a JSON object.');
      if(!Array.isArray(evidence))throw new Error('Evidence references must be a JSON array.');
      if(!schemaCode.trim()||!schemaName.trim()||!schemaUnit.trim())throw new Error('Enter schema code, service name and output unit.');
      try{formula=schemaFormula.trim()?parseFormulaDefinition(schemaFormula):null;}catch(err){throw new Error(messageFor(err));}
      if(!formula)throw new Error('A calculator formula is required. Use a separate one-off work-package note for non-calculated scope.');
      if(schemaScope==='custom_reusable'&&!schemaService)throw new Error('Choose an existing service catalogue record for a reusable calculator.');
      if(schemaScope==='custom_project_only'&&!schemaEstimate)throw new Error('Choose the estimate that will own this one-off service.');
      const versionNumber=schemas.filter(s=>s.schema_code.toLowerCase()===schemaCode.trim().toLowerCase()).reduce((n,s)=>Math.max(n,Number(s.version_number)||0),0)+1;
      let formulaVersionId:string|null=null;
      let knowledgeVersionId:string|null=null;
      if(schemaScope==='custom_reusable'){
        const knowledgeCode=('CUSTOM-SCHEMA-'+schemaCode.trim()).toUpperCase();
        let {data:knowledgeItem,error:knowledgeLookupError}=await supabase.from('estimation_knowledge_items')
          .select('id').eq('company_id',company.id).eq('knowledge_code',knowledgeCode).maybeSingle();
        if(knowledgeLookupError)throw knowledgeLookupError;
        if(!knowledgeItem){
          const {data,error:knowledgeCreateError}=await supabase.from('estimation_knowledge_items').insert({
            company_id:company.id,service_id:schemaService,knowledge_code:knowledgeCode,
            knowledge_type:'technical_specification',name:schemaName.trim()+' — technical schema',
            description:'Versioned technical source and calculation assumptions for '+schemaCode.trim(),
            created_by:user.id,
          }).select('id').single();
          if(knowledgeCreateError)throw knowledgeCreateError;
          knowledgeItem=data;
        }
        const {data:knownVersions,error:knowledgeVersionsError}=await supabase.from('estimation_knowledge_versions')
          .select('version_number').eq('company_id',company.id).eq('knowledge_item_id',knowledgeItem.id);
        if(knowledgeVersionsError)throw knowledgeVersionsError;
        const nextKnowledgeVersion=Math.max(0,...(knownVersions||[]).map((x:Row)=>Number(x.version_number)||0))+1;
        const {data:knowledgeVersion,error:knowledgeVersionError}=await supabase.from('estimation_knowledge_versions').insert({
          company_id:company.id,knowledge_item_id:knowledgeItem.id,version_number:nextKnowledgeVersion,
          definition,input_schema:evidence&&Array.isArray(inputSchema)?inputSchema:[],evidence_refs:evidence,
          technical_notes:'Custom calculator source/configuration. Must be independently reviewed and approved before production use.',
          demo_only:schemaDemoOnly,status:'draft',created_by:user.id,
        }).select('id').single();
        if(knowledgeVersionError)throw knowledgeVersionError;
        knowledgeVersionId=knowledgeVersion.id;

        let {data:formulaRow,error:formulaLookupError}=await supabase.from('estimation_formulas')
          .select('id,service_id').eq('company_id',company.id).eq('formula_code',schemaCode.trim()).maybeSingle();
        if(formulaLookupError)throw formulaLookupError;
        if(formulaRow&&formulaRow.service_id!==schemaService)throw new Error('This formula code is already bound to another service. Choose a unique code.');
        if(!formulaRow){
          const {data,error:formulaCreateError}=await supabase.from('estimation_formulas').insert({
            company_id:company.id,service_id:schemaService,formula_code:schemaCode.trim(),
            name:schemaName.trim(),purpose:'Custom service calculator created through the versioned schema builder.',
            output_unit:schemaUnit.trim(),created_by:user.id,
          }).select('id,service_id').single();
          if(formulaCreateError)throw formulaCreateError;
          formulaRow=data;
        }
        const formulaId=formulaRow?.id;
        if(!formulaId) throw new Error('Unable to create or resolve the linked Formula Studio record.');
        const {data:formulaVersions,error:formulaVersionsError}=await supabase.from('estimation_formula_versions')
          .select('version_number').eq('company_id',company.id).eq('formula_id',formulaId);
        if(formulaVersionsError)throw formulaVersionsError;
        const nextFormulaVersion=Math.max(0,...(formulaVersions||[]).map((x:Row)=>Number(x.version_number)||0))+1;
        const {data:formulaVersion,error:formulaVersionError}=await supabase.from('estimation_formula_versions').insert({
          company_id:company.id,formula_id:formulaId,version_number:nextFormulaVersion,
          formula_definition:formula,input_schema:inputSchema,knowledge_version_refs:[knowledgeVersionId],
          output_unit:schemaUnit.trim(),demo_only:schemaDemoOnly,status:'draft',created_by:user.id,
          formula_notes:'Created by Custom Service Builder. Test, submit and approve the linked knowledge and formula versions before releasing the schema.',
        }).select('id').single();
        if(formulaVersionError)throw formulaVersionError;
        formulaVersionId=formulaVersion.id;
      }
      const {error:insertError}=await supabase.from('estimation_service_calculator_schemas').insert({
        company_id:company.id,schema_code:schemaCode.trim(),schema_name:schemaName.trim(),
        service_family:schemaFamily.trim()||null,schema_scope:schemaScope,
        service_id:schemaScope==='custom_reusable'?schemaService:null,
        estimate_id:schemaScope==='custom_project_only'?schemaEstimate:null,
        formula_version_id:formulaVersionId,knowledge_version_id:knowledgeVersionId,
        version_number:versionNumber,output_unit:schemaUnit.trim(),input_schema:inputSchema,
        formula_definition:formula,configuration_definition:definition,evidence_refs:evidence,
        validation_status:'pending_validation',status:'draft',
        technical_notes:'User-authored schema. Test with representative inputs, then obtain technical validation and management approval.',
        demo_only:schemaDemoOnly,commercial_eligible:false,created_by:user.id,
      });
      if(insertError)throw insertError;
      setSchemaCode('');setSchemaName('');setSchemaFamily('');setSchemaFormula(PAINT_SEED_AST);
      setSchemaDemoOnly(true);setActiveSchema('');setTestResult(null);
    },'Custom calculator schema saved as a draft. It is not yet eligible for commercial estimation.');
  };

  const runTest=()=>{
    if(!selectedSchema)return;
    void runMutation(async()=>{
      let inputs:Record<string,unknown>;
      try{inputs=JSON.parse(testInputs);}catch{throw new Error('Test inputs must be valid JSON.');}
      if(!inputs||typeof inputs!=='object'||Array.isArray(inputs))throw new Error('Test inputs must be a JSON object.');
      const expected=testExpected.trim()===''?null:Number(testExpected);
      if(expected!==null&&!Number.isFinite(expected))throw new Error('Expected result must be a number.');
      const {data,error:rpcError}=await supabase.rpc('estimation_run_custom_calculator_test',{
        p_schema_id:selectedSchema.id,p_test_name:testName.trim()||'Calculator schema test',
        p_input_values:inputs,p_expected_result:expected,p_tolerance:0.0001,
      });
      if(rpcError)throw rpcError;
      let formulaRun:Row|null=null;
      if(selectedSchema.formula_version_id){
        const {data:formulaData,error:formulaTestError}=await supabase.rpc('estimation_run_formula_test',{
          p_formula_version_id:selectedSchema.formula_version_id,p_test_name:testName.trim()||'Custom service formula test',
          p_input_values:inputs,p_expected_result:expected,p_tolerance:0.0001,
        });
        if(formulaTestError)throw formulaTestError;
        formulaRun=formulaData as Row;
      }
      setTestResult({...data as Row,linked_formula_test:formulaRun});setActiveSchema(selectedSchema.id);
      await onRefresh();
    },'Server-side calculator test completed and saved.');
  };
  const addProjectCalculation=()=>{
    if(!selectedSchema || selectedSchema.schema_scope!=='custom_project_only') return;
    void runMutation(async()=>{
      let inputs:Record<string,unknown>;
      try{inputs=JSON.parse(testInputs);}catch{throw new Error('Calculation inputs must be valid JSON.');}
      if(!inputs || typeof inputs!=='object' || Array.isArray(inputs)) throw new Error('Calculation inputs must be a JSON object.');
      const {data,error:rpcError}=await supabase.rpc('estimation_add_project_custom_calculation',{
        p_schema_id:selectedSchema.id,p_input_values:inputs,p_work_package_id:projectWorkPackageId||null,
      });
      if(rpcError)throw rpcError;
      setTestResult({actual_result:(data as Row)?.quantity,expected_result:null,passed:true,line_saved:true,calculation_id:(data as Row)?.calculation_id});
      await onRefresh();
    },'Approved one-off calculation recorded in the draft estimate snapshot.');
  };

  const verifySchema=(schema:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_verify_custom_calculator',{p_schema_id:schema.id,p_notes:'Technical Officer verified package source, calculation basis, units, applicability and recorded passing test.'});
    if(rpcError)throw rpcError;
  },'Technical verification recorded. Management approval is still required.');
  const submitSchema=(schema:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_submit_custom_calculator',{p_schema_id:schema.id});if(rpcError)throw rpcError;
  },'Calculator submitted to Management approval.');
  const approveSchema=(schema:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_approve_custom_calculator',{p_schema_id:schema.id,p_notes:'Management approval recorded after technical verification and sandbox test.'});
    if(rpcError)throw rpcError;
  },'Calculator approval recorded. A reusable non-demo schema can now become commercially eligible.');
  const verifyPackage=(version:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_verify_technical_package_version',{p_version_id:version.id,p_notes:'Technical review of package source, revision and validation boundaries.'});
    if(rpcError)throw rpcError;
  },'Package revision technically validated. Individual calculator schemas retain their own validation gates.');
  const submitPackage=(version:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_submit_technical_package_version',{p_version_id:version.id});if(rpcError)throw rpcError;
  },'Package revision submitted for approval.');
  const approvePackage=(version:Row)=>void runMutation(async()=>{
    const {error:rpcError}=await supabase.rpc('estimation_approve_technical_package_version',{p_version_id:version.id,p_notes:'Management approval of package revision as a technical reference library. Individual calculator approval remains separate.'});
    if(rpcError)throw rpcError;
  },'Package reference revision approved. Individual calculator templates are not automatically commercially eligible.');

  const preview=()=>{
    try{
      const formula=selectedSchema?.formula_definition
        ? parseFormulaDefinition(pretty(selectedSchema.formula_definition))
        : parseFormulaDefinition(schemaFormula);
      const inputs=JSON.parse(testInputs);
      const result=evaluateFormula(formula,inputs);
      setTestResult({actual_result:result.value,passed:null,error_message:null,trace:result.trace,local_preview:true});
      setError('');setNotice('Local formula preview only. Use the server-side test runner to create an auditable test record.');
    }catch(err){setTestResult({error_message:messageFor(err)});setError(messageFor(err));}
  };

  if(loading)return <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-12 text-sm text-slate-500"><Loader2 className="mr-2 h-4 w-4 animate-spin"/>Loading technical packages…</div>;

  return <div className="space-y-5">
    <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4">
      <div className="flex items-center gap-2 text-sm font-bold text-emerald-950"><Layers3 className="h-4 w-4"/>Versioned technical package library</div>
      <p className="mt-2 text-xs leading-5 text-emerald-900">Technical content is stored as versioned data. Package approval acknowledges the reference revision; each calculator still requires its own server-side test, technical verification and management approval before commercial use. Existing approved estimates retain their original snapshots.</p>
      <p className="mt-1 text-[11px] font-semibold text-emerald-950">Future furniture, upholstery, flooring, wall cladding and specialist services can be added as new package versions and calculator schemas without replacing the calculation engine.</p>
    </div>
    {error&&<div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">{error}</div>}
    {notice&&<div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">{notice}</div>}
    <div className="grid gap-3 sm:grid-cols-3">
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Technical packages</p><p className="mt-2 text-2xl font-bold">{packages.length}</p><p className="text-[10px] text-slate-400">Versioned package identities</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Service calculator schemas</p><p className="mt-2 text-2xl font-bold">{schemas.length}</p><p className="text-[10px] text-slate-400">Package and custom templates</p></div>
      <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-xs text-slate-500">Validation holds</p><p className="mt-2 text-2xl font-bold">{schemas.filter(s=>s.validation_status!=='validated'||s.status!=='approved').length}</p><p className="text-[10px] text-slate-400">Not cleared for commercial use</p></div>
    </div>

    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center gap-2"><BookOpen className="h-4 w-4 text-emerald-700"/><h2 className="text-sm font-bold">Imported package revisions</h2></div>
      <div className="space-y-3">
        {packages.map(pkg=><div key={pkg.id} className="rounded-lg border border-slate-100 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-bold text-slate-800">{pkg.package_name}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{pkg.package_code} · {pkg.source_document||'No source file recorded'}</p></div><span className="text-[10px] text-slate-500">{versions.filter(v=>v.package_id===pkg.id).length} revisions</span></div>
          <div className="mt-3 space-y-2">{versions.filter(v=>v.package_id===pkg.id).map(version=><div key={version.id} className="rounded-md bg-slate-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-semibold">{version.revision_code} · v{version.version_number}</p><p className="mt-1 text-[10px] text-slate-500">{version.source_summary||'Technical package import'} · {version.demo_only?'Demo / unvalidated':'Production candidate'}</p></div><div className="flex flex-wrap gap-1">{pill(version.validation_status)}{pill(version.status)}</div></div>
            <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-slate-600">View structured source content</summary><pre className="mt-2 max-h-72 overflow-auto rounded bg-white p-3 text-[10px] leading-4 text-slate-600">{pretty(version.definition)}</pre><p className="mt-2 text-[10px] text-slate-500">Evidence: {pretty(version.evidence_refs)}</p></details>
            <div className="mt-2 flex flex-wrap gap-2">
              {canVerify&&version.status!=='approved'&&version.validation_status!=='validated'&&<button className={secondaryClass} onClick={()=>verifyPackage(version)} disabled={saving}>Technical validate package</button>}
              {canSubmit&&version.status!=='approved'&&version.validation_status==='validated'&&version.status!=='pending_approval'&&<button className={secondaryClass} onClick={()=>submitPackage(version)} disabled={saving}>Submit package</button>}
              {canApprove&&version.status==='pending_approval'&&version.validation_status==='validated'&&<button className={buttonClass} onClick={()=>approvePackage(version)} disabled={saving}>Approve package reference</button>}
            </div>
            {version.status==='approved'&&<p className="mt-2 text-[10px] text-emerald-700">Package reference approved. Child calculators still need individual approval.</p>}
          </div>)}</div>
        </div>)}
        {packages.length===0&&<p className="py-6 text-center text-xs text-slate-400">No technical packages registered yet.</p>}
      </div>
      {canConfigure&&<details className="mt-4 rounded-lg border border-dashed border-slate-300 p-4">
        <summary className="cursor-pointer text-xs font-bold text-slate-700"><Plus className="mr-1 inline h-3.5 w-3.5"/>Register a package or add a revision</summary>
        <form onSubmit={savePackage} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Package code<input required value={packageCode} onChange={e=>setPackageCode(e.target.value)} className={inputClass} placeholder="e.g. FL-04"/></label>
            <label className="text-xs font-semibold text-slate-600">Package name<input required value={packageName} onChange={e=>setPackageName(e.target.value)} className={inputClass}/></label>
            <label className="text-xs font-semibold text-slate-600">Revision code<input required value={packageRevision} onChange={e=>setPackageRevision(e.target.value)} className={inputClass} placeholder="e.g. FL-04-R1-draft"/></label>
            <label className="text-xs font-semibold text-slate-600">Source document<input value={packageSource} onChange={e=>setPackageSource(e.target.value)} className={inputClass}/></label>
          </div>
          <label className="block text-xs font-semibold text-slate-600">Source summary<textarea rows={2} value={packageSummary} onChange={e=>setPackageSummary(e.target.value)} className={inputClass}/></label>
          <label className="block text-xs font-semibold text-slate-600">Structured package definition (JSON)<textarea required rows={8} value={packageDefinition} onChange={e=>setPackageDefinition(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <label className="block text-xs font-semibold text-slate-600">Evidence references (JSON array)<textarea rows={3} value={packageEvidence} onChange={e=>setPackageEvidence(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <button type="submit" className={buttonClass} disabled={saving}>Save draft package revision</button>
        </form>
      </details>}
    </section>

    <section className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="mb-3 flex items-center gap-2"><FlaskConical className="h-4 w-4 text-emerald-700"/><h2 className="text-sm font-bold">Service calculators & custom builder</h2></div>
      <p className="mb-4 text-xs leading-5 text-slate-500">Each calculator is a versioned service schema. A reusable custom calculator binds to a service catalogue record; a one-off service is tied to one draft estimate and cannot become a shared catalogue service. Formula expressions use the existing bounded JSON AST; JavaScript and SQL expressions are not accepted.</p>
      <div className="space-y-3">
        {schemas.map(schema=><div key={schema.id} className={activeSchema===schema.id?'rounded-lg border border-emerald-300 bg-emerald-50/20 p-4':'rounded-lg border border-slate-100 p-4'}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <button className="text-left" onClick={()=>{setActiveSchema(schema.id);setTestResult(null);setTestInputs(schema.configuration_definition?.test_inputs?pretty(schema.configuration_definition.test_inputs):'{}');setTestExpected(schema.configuration_definition?.expected_result!=null?String(schema.configuration_definition.expected_result):'');}}>
              <p className="text-xs font-bold text-slate-800">{schema.schema_name}</p><p className="mt-1 font-mono text-[10px] text-slate-500">{schema.schema_code} · v{schema.version_number} · {schema.schema_scope.replaceAll('_',' ')}</p>
            </button>
            <div className="flex flex-wrap gap-1">{pill(schema.validation_status)}{pill(schema.status)}{schema.demo_only&&<span className="rounded-full bg-amber-50 px-2 py-1 text-[10px] font-semibold text-amber-800">Demo only</span>}</div>
          </div>
          <p className="mt-2 text-[11px] text-slate-500">Output: {schema.output_unit} · {schema.service_family||'Unclassified'} · {schema.formula_definition?'Calculator available':'No numeric calculator — retain hold'}</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {canTest&&schema.formula_definition&&<button className={secondaryClass} onClick={()=>{setActiveSchema(schema.id);setTestInputs(schema.configuration_definition?.test_inputs?pretty(schema.configuration_definition.test_inputs):'{}');setTestExpected(schema.configuration_definition?.expected_result!=null?String(schema.configuration_definition.expected_result):'');setTestResult(null);}}>Open test bench</button>}
            {canVerify&&schema.formula_definition&&['draft','testing'].includes(schema.status)&&schema.validation_status!=='validated'&&<button className={secondaryClass} onClick={()=>verifySchema(schema)} disabled={saving}>Technical verify</button>}
            {canSubmit&&schema.validation_status==='validated'&&['draft','testing'].includes(schema.status)&&<button className={secondaryClass} onClick={()=>submitSchema(schema)} disabled={saving}>Submit for approval</button>}
            {canApprove&&schema.status==='pending_approval'&&schema.validation_status==='validated'&&<button className={buttonClass} onClick={()=>approveSchema(schema)} disabled={saving}>Approve schema</button>}
          </div>
          <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-slate-600">Technical configuration, stages and evidence</summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded bg-slate-50 p-3 text-[10px] leading-4 text-slate-600">{pretty({input_schema:schema.input_schema,formula_definition:schema.formula_definition,configuration_definition:schema.configuration_definition,method_sequence:schema.method_sequence,decision_rules:schema.decision_rules,qc_rules:schema.qc_rules,safety_holds:schema.safety_holds,evidence_refs:schema.evidence_refs})}</pre>
          </details>
        </div>)}
      </div>
      {schemas.length===0&&<p className="py-6 text-center text-xs text-slate-400">No calculator schemas found.</p>}

      {selectedSchema&&<div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50/40 p-4">
        <div className="mb-3 flex items-center gap-2"><CheckCircle2 className="h-4 w-4 text-emerald-800"/><h3 className="text-xs font-bold">Server-side calculator test bench · {selectedSchema.schema_name}</h3></div>
        <div className="grid gap-3 lg:grid-cols-2">
          <label className="text-xs font-semibold text-slate-600">Input values (JSON)<textarea rows={5} value={testInputs} onChange={e=>setTestInputs(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <div className="space-y-3">
            <label className="block text-xs font-semibold text-slate-600">Test case name<input value={testName} onChange={e=>setTestName(e.target.value)} className={inputClass}/></label>
            <label className="block text-xs font-semibold text-slate-600">Expected numeric result<input value={testExpected} onChange={e=>setTestExpected(e.target.value)} className={inputClass} placeholder="Required for a passing test"/></label>
            <div className="flex flex-wrap gap-2"><button type="button" className={secondaryClass} onClick={preview}>Local preview only</button><button type="button" className={buttonClass} onClick={runTest} disabled={!canTest||saving||!selectedSchema.formula_definition}><FlaskConical className="h-3.5 w-3.5"/>Run server test</button></div>
            {testResult&&<div className="rounded-md bg-white p-3 text-xs"><p className="font-bold">{testResult.error_message?'Test error':testResult.local_preview?'Local preview (not recorded)':testResult.passed?'PASS':'FAIL / trial only'}</p><p className="mt-1">Actual result: {String(testResult.actual_result??'—')}</p>{testResult.expected_result!=null&&<p>Expected: {String(testResult.expected_result)}</p>}{testResult.error_message&&<p className="mt-1 text-rose-700">{testResult.error_message}</p>}{testResult.trace&&<pre className="mt-2 max-h-36 overflow-auto text-[10px]">{pretty(testResult.trace)}</pre>}</div>}
          </div>
        </div>
        <div className="mt-4 border-t border-emerald-100 pt-3">
          <p className="mb-2 flex items-center gap-2 text-[11px] font-bold text-emerald-950"><ShieldCheck className="h-3.5 w-3.5"/>Approval route: sandbox test → Technical verification → Management approval.</p>
          <div className="space-y-1">{selectedRuns.slice(0,5).map(run=><p key={run.id} className="text-[10px] text-slate-600">{run.passed?'PASS':'FAIL'} · {run.test_name} · actual {run.actual_result??'—'} · {new Date(run.run_at).toLocaleString()}</p>)}</div>
          {selectedSchema.schema_scope==='custom_project_only'&&selectedSchema.status==='approved'&&selectedSchema.validation_status==='validated'&&!selectedSchema.demo_only&&<div className="mt-3 rounded-md border border-emerald-200 bg-white p-3">
            <p className="text-[11px] font-bold text-slate-800">Add this approved one-off service to its estimate</p>
            <p className="mt-1 text-[10px] text-slate-500">The calculation is appended to the selected estimate revision with its exact formula, input and evidence snapshot. It remains project-specific and is not published to the shared service catalogue.</p>
            {selectedWorkPackages.length>0&&<label className="mt-2 block text-[10px] font-semibold text-slate-600">Work package / room (optional)<select value={projectWorkPackageId} onChange={e=>setProjectWorkPackageId(e.target.value)} className={inputClass}><option value="">No work package link</option>{selectedWorkPackages.map(p=><option key={p.id} value={p.id}>{p.name} · {p.package_type}</option>)}</select></label>}
            <button type="button" className={buttonClass+' mt-3'} onClick={addProjectCalculation} disabled={!canConfigure||saving}>Add calculation to estimate</button>
          </div>}
          <p className="mt-2 text-[10px] text-slate-500">A passing formula test alone does not validate a building method, product, substrate, productivity rate or safety requirement. The Technical Officer must verify evidence and actual applicability separately.</p>
        </div>
      </div>}
      {canConfigure&&<details className="mt-4 rounded-lg border border-dashed border-slate-300 p-4">
        <summary className="cursor-pointer text-xs font-bold text-slate-700"><Plus className="mr-1 inline h-3.5 w-3.5"/>Create a custom service calculator</summary>
        <form onSubmit={saveSchema} className="mt-4 space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Schema scope<select value={schemaScope} onChange={e=>setSchemaScope(e.target.value as 'custom_reusable'|'custom_project_only')} className={inputClass}><option value="custom_reusable">Reusable calculator schema</option><option value="custom_project_only">One-off project-held service</option></select></label>
            <label className="text-xs font-semibold text-slate-600">Output unit<input required value={schemaUnit} onChange={e=>setSchemaUnit(e.target.value)} className={inputClass}/></label>
            <label className="text-xs font-semibold text-slate-600">Schema code<input required value={schemaCode} onChange={e=>setSchemaCode(e.target.value)} className={inputClass} placeholder="e.g. CUSTOM-ACOUSTIC-PANEL"/></label>
            <label className="text-xs font-semibold text-slate-600">Service / calculator name<input required value={schemaName} onChange={e=>setSchemaName(e.target.value)} className={inputClass}/></label>
            <label className="text-xs font-semibold text-slate-600">Service family<input value={schemaFamily} onChange={e=>setSchemaFamily(e.target.value)} className={inputClass} placeholder="e.g. specialist wall finish"/></label>
            {schemaScope==='custom_reusable'?<label className="text-xs font-semibold text-slate-600">Catalogue service to bind<select required value={schemaService} onChange={e=>setSchemaService(e.target.value)} className={inputClass}><option value="">Select existing service</option>{services.map(s=><option key={s.id} value={s.id}>{s.service_code} · {s.name}</option>)}</select></label>:<label className="text-xs font-semibold text-slate-600">Draft estimate<select required value={schemaEstimate} onChange={e=>setSchemaEstimate(e.target.value)} className={inputClass}><option value="">Select estimate</option>{estimates.filter(e=>['draft','pending_approval','rejected'].includes(e.status)&&['draft','technical_review'].includes(e.workflow_stage||'draft')).map(e=><option key={e.id} value={e.id}>{e.estimate_ref} · {e.project_name||e.client_name||'Estimate'}</option>)}</select></label>}
          </div>
          <label className="block text-xs font-semibold text-slate-600">Input schema (JSON array)<textarea required rows={4} value={schemaInputs} onChange={e=>setSchemaInputs(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <label className="block text-xs font-semibold text-slate-600">Safe formula AST (JSON)<textarea required rows={7} value={schemaFormula} onChange={e=>setSchemaFormula(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <label className="block text-xs font-semibold text-slate-600">Materials, labour, tools, methods, QC and safety (JSON object)<textarea required rows={8} value={schemaDefinition} onChange={e=>setSchemaDefinition(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <label className="block text-xs font-semibold text-slate-600">Source and validation evidence (JSON array)<textarea required rows={3} value={schemaEvidence} onChange={e=>setSchemaEvidence(e.target.value)} className={inputClass+' font-mono text-[11px]'}/></label>
          <label className="flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={schemaDemoOnly} onChange={e=>setSchemaDemoOnly(e.target.checked)}/> Demonstration only — keep enabled until evidence and rates are validated</label>
          <button type="submit" className={buttonClass} disabled={saving||!canConfigure}>Save calculator draft</button>
          <p className="text-[10px] leading-4 text-slate-500">New records start as demonstration-only drafts, with no commercial eligibility. Reusable schemas create linked draft knowledge and formula versions; complete their separate review queues before schema approval. One-off schemas are tied to the chosen estimate and cannot become catalogue items.</p>
        </form>
      </details>}
    </section>
    <p className="text-[10px] leading-4 text-slate-400">Imported PAINT-01, FX-02 and CE-03 calculator templates currently retain pending-validation status. Package approval does not approve each product consumption rate or assembly. No Rehab factory formulation or inventory data is connected to Davejoe.</p>
  </div>;
};
export default EstimationTechnicalPackages;
