import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Beaker, CheckCircle2, ChevronRight, ClipboardList, Loader2, Plus, RefreshCw, ShieldCheck, Wrench } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { parseFormulaDefinition } from '../../services/estimationFormulaEngine';
import { getCalculatorStarterTemplate } from './calculatorStarterTemplates';

type Row = Record<string, any>;
type ServiceCalculatorStudioProps = {
  companyId: string;
  userId?: string;
  services: Row[];
  canConfigure: boolean;
  canTest: boolean;
  canSubmit: boolean;
  canApprove: boolean;
};

const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#22372a] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#304936] disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function parseJson(value: string, label: string) {
  try {
    return JSON.parse(value);
  } catch {
    throw new Error(label + ' must be valid JSON.');
  }
}

function pretty(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function dateLabel(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

function isCatalogTypeCompatible(itemType: unknown, outputType: unknown) {
  const item = String(itemType || '');
  const output = String(outputType || '');
  if (output === 'material') return ['material', 'product'].includes(item);
  if (output === 'accessory') return item === 'accessory';
  if (output === 'consumable') return item === 'consumable';
  if (output === 'equipment') return ['equipment', 'tool'].includes(item);
  if (output === 'waste') return ['material', 'consumable'].includes(item);
  return false;
}

function Status({ value }: { value?: string }) {
  const styles: Record<string,string> = {
    approved: 'border-emerald-200 bg-emerald-50 text-emerald-700',
    pending_approval: 'border-amber-200 bg-amber-50 text-amber-700',
    rejected: 'border-rose-200 bg-rose-50 text-rose-700',
    testing: 'border-sky-200 bg-sky-50 text-sky-700',
  };
  const label = (value || 'draft').replaceAll('_',' ');
  return <span className={`inline-flex rounded-full border px-2 py-1 text-[10px] font-semibold capitalize ${styles[value || 'draft'] || 'border-slate-200 bg-slate-100 text-slate-600'}`}>{label}</span>;
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return <label className="block space-y-1.5"><span className="block text-xs font-semibold text-slate-700">{label}</span>{children}{hint && <span className="block text-[11px] leading-4 text-slate-500">{hint}</span>}</label>;
}

export const EstimationCalculatorStudio: React.FC<ServiceCalculatorStudioProps> = ({
  companyId, userId, services, canConfigure, canTest, canSubmit, canApprove,
}) => {
  const [calculators, setCalculators] = useState<Row[]>([]);
  const [versions, setVersions] = useState<Row[]>([]);
  const [catalogItems, setCatalogItems] = useState<Row[]>([]);
  const [testRuns, setTestRuns] = useState<Row[]>([]);
  const [selectedCalculatorId, setSelectedCalculatorId] = useState('');
  const [selectedVersionId, setSelectedVersionId] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [testResult, setTestResult] = useState<Row | null>(null);

  const [newServiceId, setNewServiceId] = useState('');
  const [newCalculatorCode, setNewCalculatorCode] = useState('');
  const [newCalculatorName, setNewCalculatorName] = useState('');
  const [newCalculatorType, setNewCalculatorType] = useState('generic');
  const [newCalculatorDescription, setNewCalculatorDescription] = useState('');

  const [inputSchemaText, setInputSchemaText] = useState('[]');
  const [outputsText, setOutputsText] = useState('[]');
  const [evidenceRefsText, setEvidenceRefsText] = useState('[]');
  const [technicalNotes, setTechnicalNotes] = useState('');
  const [demoOnly, setDemoOnly] = useState(true);

  const [testName, setTestName] = useState('Service calculator sandbox run');
  const [testInputsText, setTestInputsText] = useState('{}');
  const [expectedOutputsText, setExpectedOutputsText] = useState('');

  const load = useCallback(async (showSpinner = true) => {
    if (!companyId) {
      setLoading(false);
      setError('Davejoe company context is not available.');
      return;
    }
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const [calculatorRes, versionRes, runRes, catalogRes] = await Promise.all([
        supabase.from('estimation_calculators').select('*').eq('company_id', companyId).order('calculator_code'),
        supabase.from('estimation_calculator_versions').select('*').eq('company_id', companyId).order('created_at', { ascending: false }),
        supabase.from('estimation_calculator_test_runs').select('*').eq('company_id', companyId).order('run_at', { ascending: false }).limit(20),
        supabase.from('estimation_catalog_items').select('id,item_code,item_type,name,brand,product_model,unit_of_measure,is_active').eq('company_id', companyId).order('name'),
      ]);
      const failure = [calculatorRes, versionRes, runRes, catalogRes].find((result) => result.error);
      if (failure?.error) throw failure.error;
      setCalculators(calculatorRes.data || []);
      setVersions(versionRes.data || []);
      setTestRuns(runRes.data || []);
      setCatalogItems(catalogRes.data || []);
    } catch (loadError) {
      setError(loadError && typeof loadError === 'object' && 'message' in loadError
        ? String((loadError as { message: unknown }).message)
        : String(loadError));
    } finally {
      setLoading(false);
    }
  }, [companyId, selectedCalculatorId, selectedVersionId]);

  useEffect(() => {
    void load();
  }, [load]);

  const selectedCalculator = useMemo(
    () => calculators.find((item) => item.id === selectedCalculatorId) || null,
    [calculators, selectedCalculatorId],
  );
  const selectedService = useMemo(
    () => services.find((item) => item.id === selectedCalculator?.service_id) || null,
    [services, selectedCalculator],
  );
  const selectedVersions = useMemo(
    () => versions.filter((item) => item.calculator_id === selectedCalculatorId),
    [versions, selectedCalculatorId],
  );
  const selectedStarterTemplate = useMemo(
    () => getCalculatorStarterTemplate(selectedCalculator?.calculator_code),
    [selectedCalculator],
  );
  const selectedVersion = useMemo(
    () => selectedVersions.find((item) => item.id === selectedVersionId) || null,
    [selectedVersions, selectedVersionId],
  );
  const outputBindingRows = useMemo(() => {
    try {
      const parsed = JSON.parse(outputsText);
      return Array.isArray(parsed) ? parsed.filter((item) => item && typeof item === 'object' && typeof item.key === 'string') : [];
    } catch {
      return [];
    }
  }, [outputsText]);

  const setOutputCatalogBinding = (outputKey: string, catalogItemId: string) => {
    try {
      const parsed = parseJson(outputsText, 'Output definitions');
      if (!Array.isArray(parsed)) throw new Error('Output definitions must be a JSON array.');
      const selectedItem = catalogItems.find((item) => item.id === catalogItemId && item.is_active);
      const targetOutput = parsed.find((item: Row) => item?.key === outputKey);
      if (catalogItemId && (!selectedItem || selectedItem.unit_of_measure !== targetOutput?.unit || !isCatalogTypeCompatible(selectedItem.item_type, targetOutput?.output_type))) {
        throw new Error('Choose an active catalogue item with a compatible resource type and an exact unit match for this output.');
      }
      const updated = parsed.map((item: Row) => {
        if (item?.key !== outputKey) return item;
        const next = { ...item };
        if (catalogItemId) next.catalog_item_id = catalogItemId;
        else delete next.catalog_item_id;
        return next;
      });
      setOutputsText(pretty(updated));
      setError('');
    } catch (bindingError) {
      setError(bindingError && typeof bindingError === 'object' && 'message' in bindingError
        ? String((bindingError as { message: unknown }).message)
        : String(bindingError));
    }
  };

  const setCalculatorActive = async (isActive: boolean) => {
    if (!canConfigure || !companyId || !selectedCalculator) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { error: updateError } = await supabase
        .from('estimation_calculators')
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq('id', selectedCalculator.id)
        .eq('company_id', companyId);
      if (updateError) throw updateError;
      setNotice(isActive
        ? 'Calculator profile activated. It can now be selected for new measured work.'
        : 'Calculator profile archived. Its versions and historical take-off snapshots have been retained.');
      await load(false);
    } catch (updateError) {
      setError(updateError && typeof updateError === 'object' && 'message' in updateError
        ? String((updateError as { message: unknown }).message)
        : String(updateError));
    } finally {
      setSaving(false);
    }
  };

  const applyStarterTemplate = () => {
    if (!selectedStarterTemplate) return;
    setInputSchemaText(pretty(selectedStarterTemplate.inputSchema));
    setOutputsText(pretty(selectedStarterTemplate.outputs));
    setEvidenceRefsText('[]');
    setTechnicalNotes(selectedStarterTemplate.technicalNote);
    setDemoOnly(true);
    setNotice('Starter template loaded as a demonstration-only draft. Replace every illustrative value with Davejoe-approved technical data before production approval.');
    setError('');
  };

  const loadStarterSandboxFixture = () => {
    if (!selectedStarterTemplate) return;
    setTestName(selectedStarterTemplate.sampleName);
    setTestInputsText(pretty(selectedStarterTemplate.sampleInputs));
    setExpectedOutputsText(pretty(selectedStarterTemplate.sampleExpectedOutputs));
    setTestResult(null);
    setNotice('Illustrative sandbox fixture loaded. These arbitrary values verify arithmetic only and are not product coverage or installation standards.');
    setError('');
  };

  const handleNewService = (serviceId: string) => {
    setNewServiceId(serviceId);
    const service = services.find((item) => item.id === serviceId);
    if (service) {
      setNewCalculatorCode(`CALC-${service.service_code}`);
      setNewCalculatorName(`${service.name} calculator`);
      const code = String(service.service_code || '');
      setNewCalculatorType(code.includes('PAINT') ? 'painting' :
        (code.includes('CEILING') || code.includes('GYPSUM') || code.includes('POP')) ? 'ceiling_pop' :
        (code.includes('FURNITURE') || code.includes('UPHOLSTERY') || code.includes('DOOR')) ? 'furniture' : 'generic');
    }
  };

  const createCalculator = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canConfigure || !companyId || !userId || !newServiceId) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { data, error: insertError } = await supabase.from('estimation_calculators').insert({
        company_id: companyId,
        service_id: newServiceId,
        calculator_code: newCalculatorCode.trim(),
        name: newCalculatorName.trim(),
        calculator_type: newCalculatorType,
        description: newCalculatorDescription.trim() || null,
        created_by: userId,
      }).select('*').single();
      if (insertError) throw insertError;
      setSelectedCalculatorId(data.id);
      setSelectedVersionId('');
      setNewServiceId('');
      setNewCalculatorCode(''); setNewCalculatorName(''); setNewCalculatorDescription('');
      setNotice('Calculator profile created. Add its first draft definition below.');
      await load(false);
    } catch (createError) {
      setError(createError && typeof createError === 'object' && 'message' in createError
        ? String((createError as { message: unknown }).message)
        : String(createError));
    } finally {
      setSaving(false);
    }
  };

  const createVersion = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canConfigure || !companyId || !userId || !selectedCalculator) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const inputSchema = parseJson(inputSchemaText, 'Input schema');
      const outputs = parseJson(outputsText, 'Output definitions');
      const evidenceRefs = parseJson(evidenceRefsText, 'Evidence references');
      if (!Array.isArray(inputSchema) || inputSchema.length > 100) throw new Error('Input schema must be an array of no more than 100 fields.');
      if (!Array.isArray(outputs) || outputs.length < 1 || outputs.length > 100) throw new Error('Define between 1 and 100 calculator outputs.');
      if (!Array.isArray(evidenceRefs) || evidenceRefs.some((value) => typeof value !== 'string')) throw new Error('Evidence references must be an array of strings.');
      if (!demoOnly && evidenceRefs.length === 0) throw new Error('Production-ready calculator versions require source evidence.');
      const keys = new Set<string>();
      for (const output of outputs) {
        if (!output || typeof output !== 'object' || Array.isArray(output)) throw new Error('Each output must be an object.');
        if (typeof output.key !== 'string' || !output.key.trim() || typeof output.label !== 'string' || !output.label.trim()) {
          throw new Error('Every output needs a key and label.');
        }
        if (keys.has(output.key)) throw new Error(`Output key "${output.key}" is duplicated.`);
        keys.add(output.key);
        if (!['material','accessory','labour','equipment','consumable','waste'].includes(output.output_type)) throw new Error(`Output "${output.key}" has an unsupported output type.`);
        if (typeof output.unit !== 'string' || !output.unit.trim()) throw new Error(`Output "${output.key}" needs a unit.`);
        parseFormulaDefinition(pretty(output.formula));
        if (output.knowledge_version_refs !== undefined &&
          (!Array.isArray(output.knowledge_version_refs) || output.knowledge_version_refs.some((id: unknown) => typeof id !== 'string'))) {
          throw new Error(`Output "${output.key}" technical references must be an array of version IDs.`);
        }
        if (output.catalog_item_id) {
          const catalogItem = catalogItems.find((item) => item.id === output.catalog_item_id && item.is_active);
          if (!catalogItem) throw new Error(`Output "${output.key}" references an inactive or unavailable company catalogue item.`);
          if (catalogItem.unit_of_measure !== output.unit) throw new Error(`Output "${output.key}" unit must exactly match its linked catalogue item (${catalogItem.unit_of_measure}).`);
          if (!isCatalogTypeCompatible(catalogItem.item_type, output.output_type)) throw new Error(`Output "${output.key}" resource type is not compatible with catalogue item type "${catalogItem.item_type}".`);
        }
        if (!demoOnly && selectedCalculator.calculator_code === 'CALC-CAT-PAINTING' &&
          ['material','accessory','consumable'].includes(output.output_type) && !output.catalog_item_id) {
          throw new Error(`Link the ${output.label} output to a company catalogue product before making the wall-emulsion calculator production-ready.`);
        }
      }
      const versionNumber = Math.max(0, ...versions.filter((item) => item.calculator_id === selectedCalculator.id).map((item) => Number(item.version_number) || 0)) + 1;
      const { data, error: insertError } = await supabase.from('estimation_calculator_versions').insert({
        company_id: companyId,
        calculator_id: selectedCalculator.id,
        version_number: versionNumber,
        input_schema: inputSchema,
        outputs,
        evidence_refs: evidenceRefs,
        technical_notes: technicalNotes.trim() || null,
        demo_only: demoOnly,
        status: 'draft',
        created_by: userId,
      }).select('*').single();
      if (insertError) throw insertError;
      setSelectedVersionId(data.id);
      setInputSchemaText('[]'); setOutputsText('[]'); setEvidenceRefsText('[]'); setTechnicalNotes(''); setDemoOnly(true);
      setNotice(`Calculator version v${versionNumber} saved as a draft.`);
      await load(false);
    } catch (createError) {
      setError(createError && typeof createError === 'object' && 'message' in createError
        ? String((createError as { message: unknown }).message)
        : String(createError));
    } finally {
      setSaving(false);
    }
  };

  const runTest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!canTest || !selectedVersion) return;
    setSaving(true); setError(''); setNotice(''); setTestResult(null);
    try {
      const inputs = parseJson(testInputsText, 'Test inputs');
      const expected = expectedOutputsText.trim() ? parseJson(expectedOutputsText, 'Expected outputs') : null;
      if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw new Error('Test inputs must be a JSON object.');
      if (expected !== null && (!expected || typeof expected !== 'object' || Array.isArray(expected))) throw new Error('Expected outputs must be a JSON object keyed by output key.');
      const { data, error: rpcError } = await supabase.rpc('estimation_run_calculator_test', {
        p_calculator_version_id: selectedVersion.id,
        p_test_name: testName.trim(),
        p_input_values: inputs,
        p_expected_outputs: expected,
        p_tolerance: 0.0001,
      });
      if (rpcError) throw rpcError;
      const result = data as Row;
      setTestResult(result);
      setNotice(result?.error_message ? 'Sandbox run recorded with a validation error.' :
        result?.passed === true ? 'All calculator outputs passed the expected-value test.' :
        result?.passed === false ? 'Calculator output test did not pass.' : 'Sandbox calculator run recorded.');
      await load(false);
    } catch (testError) {
      setError(testError && typeof testError === 'object' && 'message' in testError
        ? String((testError as { message: unknown }).message)
        : String(testError));
    } finally {
      setSaving(false);
    }
  };

  const submitVersion = async () => {
    if (!canSubmit || !selectedVersion) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('estimation_submit_calculator_version', { p_version_id: selectedVersion.id });
      if (rpcError) throw rpcError;
      setNotice('Calculator version submitted for management approval.');
      await load(false);
    } catch (submitError) {
      setError(submitError && typeof submitError === 'object' && 'message' in submitError
        ? String((submitError as { message: unknown }).message)
        : String(submitError));
    } finally {
      setSaving(false);
    }
  };

  const approveVersion = async () => {
    if (!canApprove || !selectedVersion) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const { error: rpcError } = await supabase.rpc('estimation_approve_calculator_version', {
        p_version_id: selectedVersion.id,
        p_notes: 'Reviewed in Davejoe Estimation Calculator Studio.',
      });
      if (rpcError) throw rpcError;
      setNotice('Calculator version approved and published as the active version.');
      await load(false);
    } catch (approveError) {
      setError(approveError && typeof approveError === 'object' && 'message' in approveError
        ? String((approveError as { message: unknown }).message)
        : String(approveError));
    } finally {
      setSaving(false);
    }
  };

  const latestRuns = useMemo(
    () => testRuns.filter((item) => item.calculator_version_id === selectedVersionId),
    [testRuns, selectedVersionId],
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2 text-slate-900"><Wrench className="h-5 w-5 text-emerald-700" /><h2 className="text-sm font-bold">Service Calculator Studio</h2></div>
          <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-500">Build versioned service calculators with shared measurement inputs and multiple material, accessory, labour, equipment, consumable and waste outputs. Formula execution and saved test runs are server-authoritative.</p>
        </div>
        <button type="button" className={secondaryButtonClass} onClick={() => void load()} disabled={loading || saving}><RefreshCw className="h-3.5 w-3.5" />Refresh</button>
      </div>

      {error && <div className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />{error}</div>}
      {notice && <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800"><CheckCircle2 className="h-4 w-4" />{notice}</div>}

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading calculator profiles…</div>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Calculator profiles</p><p className="mt-1 text-2xl font-bold text-slate-900">{calculators.length}</p><p className="text-[11px] text-slate-500">V4 service/category shells</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Configured versions</p><p className="mt-1 text-2xl font-bold text-slate-900">{versions.length}</p><p className="text-[11px] text-slate-500">{versions.filter((item) => item.status === 'approved' && item.demo_only === false).length} approved operational</p></div>
            <div className="rounded-xl border border-slate-200 bg-white p-4"><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Sandbox runs</p><p className="mt-1 text-2xl font-bold text-slate-900">{testRuns.length}</p><p className="text-[11px] text-slate-500">Saved multi-output tests</p></div>
          </div>

          <div className="grid gap-4 xl:grid-cols-[minmax(270px,0.8fr)_minmax(0,1.6fr)]">
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="mb-3 flex items-center justify-between"><h3 className="text-xs font-bold text-slate-900">Calculator profiles</h3><span className="text-[10px] text-slate-400">{calculators.length} total</span></div>
                <div className="max-h-[520px] space-y-2 overflow-y-auto">
                  {calculators.map((calculator) => {
                    const service = services.find((item) => item.id === calculator.service_id);
                    const active = selectedCalculatorId === calculator.id;
                    const serviceHasVersion = versions.some((item) => item.calculator_id === calculator.id);
                    return <button type="button" key={calculator.id} onClick={() => { setSelectedCalculatorId(calculator.id); setSelectedVersionId(versions.find((item) => item.calculator_id === calculator.id)?.id || ''); setInputSchemaText('[]'); setOutputsText('[]'); setEvidenceRefsText('[]'); setTechnicalNotes(''); setDemoOnly(true); setTestInputsText('{}'); setExpectedOutputsText(''); setTestResult(null); setNotice(''); setError(''); }} className={`w-full rounded-lg border p-3 text-left transition ${active ? 'border-emerald-300 bg-emerald-50/50' : 'border-slate-100 hover:bg-slate-50'}`}>
                      <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-800">{calculator.name}</span><ChevronRight className={`h-3.5 w-3.5 ${active ? 'text-emerald-700' : 'text-slate-300'}`} /></div>
                      <p className="mt-1 text-[10px] text-slate-500">{service?.service_code || calculator.calculator_code} · {calculator.calculator_type.replaceAll('_',' ')}</p>
                      <p className="mt-1 text-[10px]">{serviceHasVersion ? <span className="text-emerald-700">Configured</span> : <span className="text-amber-700">Needs calculator definition</span>} · <span className={calculator.is_active ? 'text-emerald-700' : 'text-slate-400'}>{calculator.is_active ? 'Active' : 'Archived'}</span></p>
                    </button>;
                  })}
                  {calculators.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No calculator profiles found for this company.</p>}
                </div>
              </div>

              {canConfigure && <form onSubmit={createCalculator} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <div><h3 className="text-xs font-bold text-slate-900">Add calculator profile</h3><p className="mt-1 text-[11px] text-slate-500">Create another work-method calculator for a service or category.</p></div>
                <Field label="Service / category">
                  <select required value={newServiceId} onChange={(event) => handleNewService(event.target.value)} className={inputClass}>
                    <option value="">Choose service</option>
                    {services.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.service_code} · {item.name}</option>)}
                  </select>
                </Field>
                <Field label="Calculator code"><input required value={newCalculatorCode} onChange={(event) => setNewCalculatorCode(event.target.value)} className={inputClass} /></Field>
                <Field label="Calculator name"><input required value={newCalculatorName} onChange={(event) => setNewCalculatorName(event.target.value)} className={inputClass} /></Field>
                <Field label="Engine type"><select value={newCalculatorType} onChange={(event) => setNewCalculatorType(event.target.value)} className={inputClass}>{['generic','painting','ceiling_pop','furniture','specialist'].map((type) => <option key={type} value={type}>{type.replaceAll('_',' ')}</option>)}</select></Field>
                <Field label="Description"><textarea rows={2} value={newCalculatorDescription} onChange={(event) => setNewCalculatorDescription(event.target.value)} className={inputClass} /></Field>
                <button type="submit" className={buttonClass} disabled={saving || !newServiceId}><Plus className="h-4 w-4" />Create profile</button>
              </form>}
            </div>

            <div className="space-y-4">
              {selectedCalculator ? (
                <>
                  <div className="rounded-xl border border-slate-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div><h3 className="text-sm font-bold text-slate-900">{selectedCalculator.name}</h3><p className="mt-1 text-[11px] text-slate-500">{selectedCalculator.calculator_code} · {selectedService?.name || 'Service'} · {selectedCalculator.calculator_type}</p><p className={`mt-1 text-[10px] font-semibold ${selectedCalculator.is_active ? 'text-emerald-700' : 'text-slate-500'}`}>{selectedCalculator.is_active ? 'Active profile' : 'Archived profile · read-only for new take-offs'}</p></div>
                      <div className="flex flex-wrap items-center gap-2">
                        <Status value={selectedVersions.find((item) => item.id === selectedCalculator.active_version_id)?.status || 'draft'} />
                        {canConfigure && <button type="button" className={secondaryButtonClass} onClick={() => void setCalculatorActive(!selectedCalculator.is_active)} disabled={saving}>
                          {selectedCalculator.is_active ? 'Archive profile' : 'Activate profile'}
                        </button>}
                      </div>
                    </div>
                    <div className="mt-4 flex flex-wrap items-center gap-2">
                      <label className="text-[11px] font-semibold text-slate-600">Calculator version</label>
                      <select value={selectedVersionId} onChange={(event) => { setSelectedVersionId(event.target.value); setTestResult(null); }} className="min-w-[210px] rounded-lg border border-slate-200 bg-white px-2.5 py-2 text-xs">
                        <option value="">Choose version</option>
                        {selectedVersions.map((version) => <option key={version.id} value={version.id}>v{version.version_number} · {version.status}{version.demo_only ? ' · Demo' : ''}</option>)}
                      </select>
                    </div>
                    {selectedVersions.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{selectedVersions.map((version) => <span key={version.id} className="inline-flex items-center gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-600">v{version.version_number}<Status value={version.status} />{version.demo_only && <span className="font-semibold text-amber-700">Demo only</span>}</span>)}</div>}
                  </div>

                  {canConfigure && <form onSubmit={createVersion} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                    <div><h3 className="text-xs font-bold text-slate-900">Create draft calculator version</h3><p className="mt-1 text-[11px] leading-5 text-slate-500">All outputs use the same input schema. Each output formula returns one numeric quantity. Approved formulas and technical knowledge are referenced by UUID.</p></div>
                    {selectedStarterTemplate && <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 p-3">
                      <div className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-semibold text-slate-800">Starter template · {selectedStarterTemplate.title}</p><p className="mt-1 max-w-3xl text-[10px] leading-4 text-slate-600">{selectedStarterTemplate.technicalNote}</p></div><span className="rounded bg-amber-100 px-2 py-1 text-[9px] font-bold uppercase text-amber-800">Demo only</span></div>
                      <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={secondaryButtonClass} onClick={applyStarterTemplate} disabled={saving}>Load calculator structure</button><button type="button" className={secondaryButtonClass} onClick={loadStarterSandboxFixture} disabled={saving}>Load illustrative test values</button></div>
                      <p className="mt-2 text-[10px] leading-4 text-amber-800">The template contains no assumed material coverage, wastage, board size, fixing density or labour rate. Its sandbox fixture is arbitrary arithmetic data, not a technical standard.</p>
                    </div>}
                    <Field label="Shared input schema (JSON array)" hint='Fields use key, type, unit, required, min, max and optional default. Optional source bindings: measurement.gross_quantity, measurement.excluded_quantity, measurement.net_quantity, measurement.total_quantity, measurement.repeat_count, measurement.unit_of_measure, measurement.measurement_type, work_package.name, work_package.type, or measurement.calculation_inputs.<key>. Unbound keys are read from the measurement Calculator inputs JSON.'><textarea rows={5} value={inputSchemaText} onChange={(event) => setInputSchemaText(event.target.value)} className={inputClass + ' font-mono text-[11px]'} /></Field>
                    <Field label="Multiple output definitions (JSON array)" hint='Each row: key, label, output_type, unit, formula, optional catalog_item_id and knowledge_version_refs.'><textarea rows={10} value={outputsText} onChange={(event) => setOutputsText(event.target.value)} className={inputClass + ' font-mono text-[11px]'} placeholder='[{"key":"material_qty","label":"Material quantity","output_type":"material","unit":"L","formula":{"op":"input","key":"approved_material_quantity"}}]' /></Field>
                    {outputBindingRows.some((item) => item.output_type !== 'labour') && (
                      <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                        <div><p className="text-xs font-semibold text-slate-800">Product and material bindings</p><p className="mt-1 text-[10px] leading-4 text-slate-500">Link each physical output to a company catalogue item with the same unit. The take-off snapshot will retain the selected product identity.</p></div>
                        {catalogItems.length === 0 && <p className="rounded-md border border-amber-200 bg-amber-50 p-2 text-[10px] leading-4 text-amber-800">The company catalogue is currently empty. Add the actual paint and primer products in Brands & Products before approving this calculator.</p>}
                        {outputBindingRows.filter((item) => item.output_type !== 'labour').map((item: Row) => {
                          const eligible = catalogItems.filter((catalogItem) => catalogItem.is_active && catalogItem.unit_of_measure === item.unit && isCatalogTypeCompatible(catalogItem.item_type, item.output_type));
                          const current = catalogItems.find((catalogItem) => catalogItem.id === item.catalog_item_id);
                          return <div key={item.key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(220px,1fr)] sm:items-center">
                            <div><p className="text-xs font-semibold text-slate-700">{item.label}</p><p className="text-[10px] text-slate-500">{item.output_type} · output unit {item.unit}</p></div>
                            <select value={item.catalog_item_id || ''} onChange={(event) => setOutputCatalogBinding(item.key, event.target.value)} className={inputClass}>
                              <option value="">Unlinked quantity output</option>
                              {current && !eligible.some((catalogItem) => catalogItem.id === current.id) && <option value={current.id}>Current link: {current.name} · inactive, type or unit mismatch</option>}
                              {eligible.map((catalogItem) => <option key={catalogItem.id} value={catalogItem.id}>{catalogItem.name}{catalogItem.brand ? ` · ${catalogItem.brand}` : ''} · {catalogItem.unit_of_measure}</option>)}
                            </select>
                          </div>;
                        })}
                      </div>
                    )}
                    <Field label="Technical evidence references (JSON array)" hint="Required when a version is changed from demonstration-only to production-ready."><textarea rows={2} value={evidenceRefsText} onChange={(event) => setEvidenceRefsText(event.target.value)} className={inputClass + ' font-mono text-[11px]'} /></Field>
                    <Field label="Technical notes"><textarea rows={2} value={technicalNotes} onChange={(event) => setTechnicalNotes(event.target.value)} className={inputClass} /></Field>
                    <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={demoOnly} onChange={(event) => setDemoOnly(event.target.checked)} className="mt-0.5" />Keep as DEMONSTRATION ONLY until the service inputs, outputs and source evidence are approved.</label>
                    <button type="submit" className={buttonClass} disabled={saving}><Plus className="h-4 w-4" />Save draft version</button>
                  </form>}

                  {selectedVersion && (
                    <>
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="text-xs font-bold text-slate-900">Selected version · v{selectedVersion.version_number}</h3><p className="mt-1 text-[10px] text-slate-500">Created {dateLabel(selectedVersion.created_at)} · {selectedVersion.demo_only ? 'Demonstration only' : 'Production candidate'}</p></div><Status value={selectedVersion.status} /></div>
                        <div className="mt-3 grid gap-3 md:grid-cols-2">
                          <div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Input fields</p><pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-950 p-3 text-[10px] text-emerald-200">{pretty(selectedVersion.input_schema)}</pre></div>
                          <div><p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Output definitions</p><pre className="mt-1 max-h-40 overflow-auto rounded-lg bg-slate-950 p-3 text-[10px] text-emerald-200">{pretty(selectedVersion.outputs)}</pre></div>
                        </div>
                        <div className="mt-3 flex flex-wrap gap-2">
                          {canSubmit && ['draft','testing','rejected'].includes(selectedVersion.status) && !selectedVersion.demo_only && <button type="button" className={buttonClass} onClick={() => void submitVersion()} disabled={saving}><ShieldCheck className="h-3.5 w-3.5" />Submit for approval</button>}
                          {canApprove && selectedVersion.status === 'pending_approval' && <button type="button" className={buttonClass} onClick={() => void approveVersion()} disabled={saving}><CheckCircle2 className="h-3.5 w-3.5" />Approve & publish</button>}
                        </div>
                        {selectedVersion.demo_only && <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[10px] leading-4 text-amber-800">This version is demonstration-only. It cannot be submitted or published. Create a new version with Davejoe-approved standards and evidence when available.</p>}
                      </div>

                      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(250px,0.85fr)]">
                        <form onSubmit={runTest} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex items-center gap-2"><Beaker className="h-4 w-4 text-emerald-700" /><h3 className="text-xs font-bold text-slate-900">Sandbox test</h3></div>
                          <Field label="Test name"><input value={testName} onChange={(event) => setTestName(event.target.value)} className={inputClass} /></Field>
                          <Field label="Input values (JSON object)"><textarea rows={5} value={testInputsText} onChange={(event) => setTestInputsText(event.target.value)} className={inputClass + ' font-mono text-[11px]'} /></Field>
                          <Field label="Expected outputs (optional JSON object)" hint='When supplied, provide every output as a key:number pair; the test records pass/fail.'><textarea rows={3} value={expectedOutputsText} onChange={(event) => setExpectedOutputsText(event.target.value)} className={inputClass + ' font-mono text-[11px]'} placeholder='{"material_qty": 0}' /></Field>
                          <button type="submit" className={buttonClass} disabled={!canTest || saving}><Beaker className="h-3.5 w-3.5" />Run server-side test</button>
                          {testResult && <div className="rounded-lg border border-slate-200 bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-800">Test result</span><Status value={testResult.error_message ? 'rejected' : testResult.passed === true ? 'approved' : testResult.passed === false ? 'rejected' : 'testing'} /></div><pre className="mt-2 overflow-auto text-[10px] text-slate-700">{pretty(testResult.outputs || testResult)}</pre>{testResult.error_message && <p className="mt-2 text-[10px] text-rose-700">{testResult.error_message}</p>}</div>}
                        </form>
                        <div className="rounded-xl border border-slate-200 bg-white p-4">
                          <div className="flex items-center gap-2"><ClipboardList className="h-4 w-4 text-slate-500" /><h3 className="text-xs font-bold text-slate-900">Recent tests for this version</h3></div>
                          <div className="mt-3 space-y-2">
                            {latestRuns.map((run) => <div key={run.id} className="rounded-lg bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><span className="text-[10px] font-semibold text-slate-700">{run.test_name}</span><Status value={run.error_message ? 'rejected' : run.passed === true ? 'approved' : run.passed === false ? 'rejected' : 'testing'} /></div><p className="mt-1 text-[10px] text-slate-400">{dateLabel(run.run_at)}</p>{run.error_message && <p className="mt-1 text-[10px] text-rose-700">{run.error_message}</p>}</div>)}
                            {latestRuns.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No sandbox test runs recorded yet.</p>}
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="flex min-h-60 items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><div><Wrench className="mx-auto h-8 w-8 text-slate-300" /><p className="mt-3 text-sm font-semibold text-slate-700">Choose a calculator profile</p><p className="mt-1 text-xs text-slate-500">Select a V4 service or create another calculator profile to begin configuration.</p></div></div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

export default EstimationCalculatorStudio;
