import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Beaker,
  BookOpen,
  Calculator,
  CheckCircle2,
  FileText,
  FlaskConical,
  Layers3,
  Loader2,
  Package,
  Plus,
  RefreshCw,
  Ruler,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { supabase } from '../../lib/supabase';
import { parseFormulaDefinition } from '../../services/estimationFormulaEngine';
import { EstimationCalculatorStudio } from './EstimationCalculatorStudio';

type Row = Record<string, any>;
type TabKey = 'overview' | 'services' | 'catalog' | 'knowledge' | 'formulas' | 'calculators' | 'test-bench' | 'estimates' | 'takeoff' | 'approvals';

const TABS: Array<{ key: TabKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'overview', label: 'Overview', icon: Calculator },
  { key: 'services', label: 'Services', icon: Layers3 },
  { key: 'catalog', label: 'Brands & Products', icon: Package },
  { key: 'knowledge', label: 'Technical Library', icon: BookOpen },
  { key: 'formulas', label: 'Formula Studio', icon: Wrench },
  { key: 'calculators', label: 'Calculator Studio', icon: Calculator },
  { key: 'test-bench', label: 'Test Bench', icon: FlaskConical },
  { key: 'estimates', label: 'Estimates', icon: FileText },
  { key: 'takeoff', label: 'Work Breakdown & Take-off', icon: Ruler },
  { key: 'approvals', label: 'Approval Queue', icon: ShieldCheck },
];

const DEMO_PAINT_FORMULA = JSON.stringify({
  op: 'divide',
  args: [
    { op: 'multiply', args: [{ op: 'input', key: 'area_m2' }, { op: 'input', key: 'coats' }] },
    { op: 'input', key: 'coverage_m2_per_litre' },
  ],
}, null, 2);

const DEMO_PAINT_DEFINITION = JSON.stringify({
  coverage_m2_per_litre: 10,
  coats: 2,
  wastage_rate: 0.1,
  note: 'DEMONSTRATION ONLY — replace with a product/site-specific approved Davejoe technical standard.',
}, null, 2);

const statusClass = (status?: string) => {
  switch (status) {
    case 'approved': return 'bg-emerald-50 text-emerald-700 border-emerald-200';
    case 'pending_approval': return 'bg-amber-50 text-amber-700 border-amber-200';
    case 'testing': return 'bg-sky-50 text-sky-700 border-sky-200';
    case 'rejected': return 'bg-rose-50 text-rose-700 border-rose-200';
    default: return 'bg-slate-100 text-slate-600 border-slate-200';
  }
};

const StatusPill: React.FC<{ status?: string; children?: React.ReactNode }> = ({ status, children }) => (
  <span className={`inline-flex items-center rounded-full border px-2.5 py-1 text-[11px] font-semibold ${statusClass(status)}`}>
    {children || (status || 'draft').replaceAll('_', ' ')}
  </span>
);

const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <label className="block space-y-1.5">
    <span className="block text-xs font-semibold text-slate-700">{label}</span>
    {children}
    {hint && <span className="block text-[11px] leading-4 text-slate-500">{hint}</span>}
  </label>
);

const inputClass = 'w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100';
const buttonClass = 'inline-flex items-center justify-center gap-2 rounded-lg bg-[#22372a] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-[#304936] disabled:cursor-not-allowed disabled:opacity-50';
const secondaryButtonClass = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';

function formatDate(value?: string | null) {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('en-NG', { day: '2-digit', month: 'short', year: 'numeric' });
}

function messageFor(error: unknown) {
  if (!error) return '';
  if (typeof error === 'object' && error !== null && 'message' in error) return String((error as { message: unknown }).message);
  return String(error);
}

export const EstimationModule: React.FC<{ onBackToDashboard?: () => void }> = ({ onBackToDashboard }) => {
  const { user, hasPermission, hasCompanyAccess } = useAuth();
  const hasDavejoeAccess = hasCompanyAccess('davejoe_interiors');
  const canView = hasDavejoeAccess && hasPermission('estimation.view');
  const canCreate = hasPermission('estimation.create');
  const canConfigure = hasPermission('estimation.configure');
  const canTest = hasPermission('estimation.test');
  const canSubmit = hasPermission('estimation.submit');
  const canApprove = hasPermission('estimation.approve');
  const canVerify = hasPermission('estimation.verify');
  const canPublish = hasPermission('estimation.publish');
  const canEditScope = canCreate || canConfigure;
  const canPricing = hasPermission('estimation.pricing.view');

  const [tab, setTab] = useState<TabKey>('overview');
  const [company, setCompany] = useState<Row | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [services, setServices] = useState<Row[]>([]);
  const [calculatorProfiles, setCalculatorProfiles] = useState<Row[]>([]);
  const [calculatorVersions, setCalculatorVersions] = useState<Row[]>([]);
  const [catalog, setCatalog] = useState<Row[]>([]);
  const [prices, setPrices] = useState<Row[]>([]);
  const [knowledge, setKnowledge] = useState<Row[]>([]);
  const [knowledgeVersions, setKnowledgeVersions] = useState<Row[]>([]);
  const [formulas, setFormulas] = useState<Row[]>([]);
  const [formulaVersions, setFormulaVersions] = useState<Row[]>([]);
  const [testRuns, setTestRuns] = useState<Row[]>([]);
  const [estimates, setEstimates] = useState<Row[]>([]);
  const [workPackages, setWorkPackages] = useState<Row[]>([]);
  const [measurements, setMeasurements] = useState<Row[]>([]);
  const [takeoffRuns, setTakeoffRuns] = useState<Row[]>([]);
  const [boqLines, setBoqLines] = useState<Row[]>([]);
  const [takeoffEstimateId, setTakeoffEstimateId] = useState('');
  const [takeoffRequestKey, setTakeoffRequestKey] = useState('');
  const [packageType, setPackageType] = useState('building');
  const [packageName, setPackageName] = useState('');
  const [packageCode, setPackageCode] = useState('');
  const [packageParentId, setPackageParentId] = useState('');
  const [measurementPackageId, setMeasurementPackageId] = useState('');
  const [measurementServiceId, setMeasurementServiceId] = useState('');
  const [measurementCalculatorId, setMeasurementCalculatorId] = useState('');
  const [measurementCode, setMeasurementCode] = useState('');
  const [measurementName, setMeasurementName] = useState('');
  const [measurementType, setMeasurementType] = useState('wall_area');
  const [measurementUnit, setMeasurementUnit] = useState('m²');
  const [measurementGross, setMeasurementGross] = useState('0');
  const [measurementExcluded, setMeasurementExcluded] = useState('0');
  const [measurementRepeats, setMeasurementRepeats] = useState('1');
  const [measurementNotes, setMeasurementNotes] = useState('');
  const [measurementCalculationInputs, setMeasurementCalculationInputs] = useState<Row>({});
  const [selectedFormulaId, setSelectedFormulaId] = useState('');
  const [selectedFormulaVersionId, setSelectedFormulaVersionId] = useState('');
  const [testInputs, setTestInputs] = useState('{"area_m2":120,"coats":2,"coverage_m2_per_litre":10}');
  const [testCaseName, setTestCaseName] = useState('Painting quantity demonstration case');
  const [testExpected, setTestExpected] = useState('24');
  const [testOutput, setTestOutput] = useState('');
  const [estimateFormulaVersionId, setEstimateFormulaVersionId] = useState('');
  const [estimateInputs, setEstimateInputs] = useState('{"area_m2":120,"coats":2,"coverage_m2_per_litre":10}');
  const [estimateClient, setEstimateClient] = useState('');
  const [estimateProject, setEstimateProject] = useState('');

  const [serviceCode, setServiceCode] = useState('');
  const [serviceName, setServiceName] = useState('');
  const [serviceParent, setServiceParent] = useState('');
  const [serviceUnit, setServiceUnit] = useState('m²');

  const [catalogCode, setCatalogCode] = useState('');
  const [catalogName, setCatalogName] = useState('');
  const [catalogType, setCatalogType] = useState('material');
  const [catalogUnit, setCatalogUnit] = useState('L');
  const [catalogBrand, setCatalogBrand] = useState('');
  const [catalogSpec, setCatalogSpec] = useState('{}');
  const [catalogPrice, setCatalogPrice] = useState('');

  const [knowledgeCode, setKnowledgeCode] = useState('');
  const [knowledgeName, setKnowledgeName] = useState('');
  const [knowledgeType, setKnowledgeType] = useState('material_consumption');
  const [knowledgeServiceId, setKnowledgeServiceId] = useState('');
  const [knowledgeDefinition, setKnowledgeDefinition] = useState(DEMO_PAINT_DEFINITION);
  const [knowledgeEvidenceRefs, setKnowledgeEvidenceRefs] = useState('[]');
  const [knowledgeDemoOnly, setKnowledgeDemoOnly] = useState(true);
  const [versioningKnowledge, setVersioningKnowledge] = useState<Row | null>(null);
  const [newKnowledgeDefinition, setNewKnowledgeDefinition] = useState('{}');
  const [newKnowledgeEvidenceRefs, setNewKnowledgeEvidenceRefs] = useState('[]');
  const [newKnowledgeDemoOnly, setNewKnowledgeDemoOnly] = useState(true);

  const [formulaCode, setFormulaCode] = useState('');
  const [formulaName, setFormulaName] = useState('');
  const [formulaServiceId, setFormulaServiceId] = useState('');
  const [formulaDefinition, setFormulaDefinition] = useState(DEMO_PAINT_FORMULA);
  const [formulaInputSchema, setFormulaInputSchema] = useState('[{"key":"area_m2","type":"number","unit":"m²","required":true},{"key":"coats","type":"number","required":true},{"key":"coverage_m2_per_litre","type":"number","unit":"m²/L","required":true}]');
  const [formulaKnowledgeRefs, setFormulaKnowledgeRefs] = useState('[]');
  const [formulaDemoOnly, setFormulaDemoOnly] = useState(true);
  const [versioningFormula, setVersioningFormula] = useState<Row | null>(null);
  const [newFormulaDefinition, setNewFormulaDefinition] = useState(DEMO_PAINT_FORMULA);
  const [newFormulaInputSchema, setNewFormulaInputSchema] = useState('[]');
  const [newFormulaKnowledgeRefs, setNewFormulaKnowledgeRefs] = useState('[]');
  const [newFormulaDemoOnly, setNewFormulaDemoOnly] = useState(true);

  const loadData = useCallback(async (showRefresh = false) => {
    if (!canView) {
      setLoading(false);
      return;
    }
    if (showRefresh) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      // Use the canonical Davejoe slug already used by the platform's company access model.
      const { data: companyRow, error: companyError } = await supabase
        .from('companies')
        .select('id,name,slug')
        .eq('slug', 'davejoe-interiors')
        .maybeSingle();
      if (companyError) throw companyError;
      if (!companyRow?.id) throw new Error('Davejoe company record is not visible to this account.');
      setCompany(companyRow);

      const [
        serviceRes, calculatorProfileRes, calculatorVersionRes, catalogRes, knowledgeRes, knowledgeVersionRes,
        formulaRes, formulaVersionRes, testRunRes, estimateRes, workPackageRes, measurementRes,
        takeoffRunRes, takeoffBoqRes, priceRes,
      ] = await Promise.all([
        supabase.from('estimation_services').select('*').eq('company_id', companyRow.id).order('sort_order').order('name'),
        supabase.from('estimation_calculators').select('id,company_id,service_id,calculator_code,name,calculator_type,is_active,active_version_id').eq('company_id', companyRow.id).order('calculator_code'),
        supabase.from('estimation_calculator_versions').select('id,calculator_id,version_number,input_schema,status,demo_only').eq('company_id', companyRow.id).order('created_at', { ascending: false }),
        supabase.from('estimation_catalog_items').select('*').eq('company_id', companyRow.id).order('name'),
        supabase.from('estimation_knowledge_items').select('*').eq('company_id', companyRow.id).order('name'),
        supabase.from('estimation_knowledge_versions').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }),
        supabase.from('estimation_formulas').select('*').eq('company_id', companyRow.id).order('name'),
        supabase.from('estimation_formula_versions').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }),
        supabase.from('estimation_formula_test_runs').select('*').eq('company_id', companyRow.id).order('run_at', { ascending: false }).limit(12),
        supabase.from('estimation_estimates').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }).limit(30),
        supabase.from('estimation_work_packages').select('*').eq('company_id', companyRow.id).order('sort_order').order('name'),
        supabase.from('estimation_measurements').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }),
        supabase.from('estimation_takeoff_runs').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }).limit(30),
        supabase.from('estimation_takeoff_boq_lines').select('*').eq('company_id', companyRow.id).order('created_at', { ascending: false }).limit(500),
        canPricing
          ? supabase.from('estimation_catalog_prices').select('*').eq('company_id', companyRow.id)
          : Promise.resolve({ data: [], error: null }),
      ]);
      const failures = [serviceRes, calculatorProfileRes, calculatorVersionRes, catalogRes, knowledgeRes, knowledgeVersionRes, formulaRes, formulaVersionRes, testRunRes, estimateRes, workPackageRes, measurementRes, takeoffRunRes, takeoffBoqRes, priceRes]
        .filter((result: any) => result.error);
      if (failures.length) throw failures[0].error;
      setServices(serviceRes.data || []);
      setCalculatorProfiles(calculatorProfileRes.data || []);
      setCalculatorVersions(calculatorVersionRes.data || []);
      setCatalog(catalogRes.data || []);
      setKnowledge(knowledgeRes.data || []);
      setKnowledgeVersions(knowledgeVersionRes.data || []);
      setFormulas(formulaRes.data || []);
      setFormulaVersions(formulaVersionRes.data || []);
      setTestRuns(testRunRes.data || []);
      setEstimates(estimateRes.data || []);
      setWorkPackages(workPackageRes.data || []);
      setMeasurements(measurementRes.data || []);
      setTakeoffRuns(takeoffRunRes.data || []);
      setBoqLines(takeoffBoqRes.data || []);
      setPrices(priceRes.data || []);
      if (!takeoffEstimateId && estimateRes.data?.[0]) setTakeoffEstimateId(estimateRes.data[0].id);
      if (!selectedFormulaId && formulaRes.data?.[0]) setSelectedFormulaId(formulaRes.data[0].id);
      if (!selectedFormulaVersionId && formulaVersionRes.data?.[0]) setSelectedFormulaVersionId(formulaVersionRes.data[0].id);
      if (!estimateFormulaVersionId && formulaVersionRes.data?.[0]) setEstimateFormulaVersionId(formulaVersionRes.data[0].id);
    } catch (err) {
      setError(messageFor(err) || 'Unable to load estimation workspace.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canView, canPricing, selectedFormulaId, selectedFormulaVersionId, estimateFormulaVersionId, takeoffEstimateId]);

  useEffect(() => { void loadData(); }, [loadData]);

  const selectedTestVersion = formulaVersions.find((item) => item.id === selectedFormulaVersionId);
  const estimateVersion = formulaVersions.find((item) => item.id === estimateFormulaVersionId);
  const selectedFormulaVersions = useMemo(
    () => formulaVersions.filter((version) => version.formula_id === selectedFormulaId),
    [formulaVersions, selectedFormulaId],
  );
  const pendingFormulas = formulaVersions.filter((item) => item.status === 'pending_approval');
  const pendingKnowledge = knowledgeVersions.filter((item) => item.status === 'pending_approval');
  const pendingEstimates = estimates.filter((item) => item.status === 'pending_approval');
  const selectedWorkPackages = workPackages.filter((item) => item.estimate_id === takeoffEstimateId);
  const selectedMeasurements = measurements.filter((item) => item.estimate_id === takeoffEstimateId);
  const measurementCalculatorProfiles = calculatorProfiles.filter((item) => item.service_id === measurementServiceId && item.is_active);
  const selectedMeasurementCalculator = calculatorProfiles.find((item) => item.id === measurementCalculatorId) || null;
  const measurementCalculatorVersion = calculatorVersions.find((item) =>
    item.id === selectedMeasurementCalculator?.active_version_id && item.status === 'approved' && item.demo_only === false
  ) || null;
  const measurementInputSchema: Row[] = Array.isArray(measurementCalculatorVersion?.input_schema)
    ? measurementCalculatorVersion.input_schema.filter((item: unknown) => !!item && typeof item === 'object' && !Array.isArray(item))
    : [];
  const selectedTakeoffEstimate = estimates.find((item) => item.id === takeoffEstimateId);
  const canEditSelectedTakeoffScope = !!selectedTakeoffEstimate
    && ['draft','pending_approval'].includes(selectedTakeoffEstimate.status)
    && ['draft','technical_review'].includes(selectedTakeoffEstimate.workflow_stage || selectedTakeoffEstimate.status);
  const selectedTakeoffRun = takeoffRuns.find((item) => item.estimate_id === takeoffEstimateId && item.status === 'completed');
  const selectedBoqLines = boqLines.filter((item) => item.run_id === selectedTakeoffRun?.id);
  const canGenerateTakeoff = canCreate && !!selectedTakeoffEstimate && !selectedTakeoffEstimate.demo_only
    && ['draft','rejected'].includes(selectedTakeoffEstimate.status) && selectedMeasurements.length > 0;

  const runMutation = async (action: () => Promise<void>, success: string) => {
    setSaving(true);
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(success);
      await loadData(true);
    } catch (err) {
      setError(messageFor(err) || 'The operation could not be completed.');
    } finally {
      setSaving(false);
    }
  };

  const createService = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id) return;
    void runMutation(async () => {
      const { error: insertError } = await supabase.from('estimation_services').insert({
        company_id: company.id,
        service_code: serviceCode.trim(),
        name: serviceName.trim(),
        parent_service_id: serviceParent || null,
        unit_of_measure: serviceUnit.trim() || null,
        created_by: user.id,
      });
      if (insertError) throw insertError;
      setServiceCode(''); setServiceName('');
    }, 'Service saved.');
  };

  const archiveService = (item: Row) => {
    if (!company?.id) return;
    void runMutation(async () => {
      const { error: updateError } = await supabase.from('estimation_services')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', item.id).eq('company_id', company.id);
      if (updateError) throw updateError;
    }, 'Service archived.');
  };

  const createCatalogItem = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id) return;
    void runMutation(async () => {
      let specification: Row;
      try { specification = JSON.parse(catalogSpec || '{}'); } catch { throw new Error('Technical specification must be valid JSON.'); }
      const { data, error: insertError } = await supabase.from('estimation_catalog_items').insert({
        company_id: company.id,
        item_code: catalogCode.trim(),
        item_type: catalogType,
        unit_of_measure: catalogUnit.trim(),
        name: catalogName.trim(),
        brand: catalogBrand.trim() || null,
        specification,
        created_by: user.id,
      }).select('id').single();
      if (insertError) throw insertError;
      if (catalogPrice.trim() && canPricing && data?.id) {
        const parsedPrice = Number(catalogPrice);
        if (!Number.isFinite(parsedPrice) || parsedPrice < 0) throw new Error('Enter a valid non-negative unit price.');
        const { error: priceError } = await supabase.from('estimation_catalog_prices').insert({
          company_id: company.id, catalog_item_id: data.id, unit_cost: parsedPrice, currency: 'NGN', created_by: user.id,
        });
        if (priceError) throw priceError;
      }
      setCatalogCode(''); setCatalogName(''); setCatalogBrand(''); setCatalogPrice(''); setCatalogUnit('L');
    }, 'Brand/product catalogue item saved.');
  };

  const createKnowledge = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id) return;
    void runMutation(async () => {
      let definition: Row;
      let evidenceRefs: unknown;
      try { definition = JSON.parse(knowledgeDefinition || '{}'); } catch { throw new Error('Technical definition must be valid JSON.'); }
      try { evidenceRefs = JSON.parse(knowledgeEvidenceRefs || '[]'); } catch { throw new Error('Evidence references must be valid JSON.'); }
      if (!Array.isArray(evidenceRefs)) throw new Error('Evidence references must be a JSON array.');
      if (!knowledgeDemoOnly && evidenceRefs.length === 0) throw new Error('A production technical standard requires at least one evidence reference.');
      const { data, error: itemError } = await supabase.from('estimation_knowledge_items').insert({
        company_id: company.id,
        service_id: knowledgeServiceId || null,
        knowledge_code: knowledgeCode.trim(),
        knowledge_type: knowledgeType,
        name: knowledgeName.trim(),
        created_by: user.id,
      }).select('id').single();
      if (itemError) throw itemError;
      const { error: versionError } = await supabase.from('estimation_knowledge_versions').insert({
        company_id: company.id, knowledge_item_id: data.id, version_number: 1,
        definition, evidence_refs: evidenceRefs, demo_only: knowledgeDemoOnly, status: 'draft', created_by: user.id,
        technical_notes: 'Initial draft. Confirm and attach Davejoe technical evidence before approval.',
      });
      if (versionError) throw versionError;
      setKnowledgeCode(''); setKnowledgeName('');
    }, 'Technical knowledge draft saved. It remains demonstration-only until reviewed and approved.');
  };

  const addKnowledgeVersion = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !versioningKnowledge) return;
    void runMutation(async () => {
      let definition: Row;
      let evidenceRefs: unknown;
      try { definition = JSON.parse(newKnowledgeDefinition || '{}'); } catch { throw new Error('Technical definition must be valid JSON.'); }
      try { evidenceRefs = JSON.parse(newKnowledgeEvidenceRefs || '[]'); } catch { throw new Error('Evidence references must be valid JSON.'); }
      if (!Array.isArray(evidenceRefs)) throw new Error('Evidence references must be a JSON array.');
      if (!newKnowledgeDemoOnly && evidenceRefs.length === 0) throw new Error('A production technical standard requires at least one evidence reference.');
      const currentMax = Math.max(0, ...knowledgeVersions.filter((item) => item.knowledge_item_id === versioningKnowledge.id).map((item) => Number(item.version_number) || 0));
      const { error: versionError } = await supabase.from('estimation_knowledge_versions').insert({
        company_id: company.id, knowledge_item_id: versioningKnowledge.id, version_number: currentMax + 1,
        definition, evidence_refs: evidenceRefs, demo_only: newKnowledgeDemoOnly, status: 'draft', created_by: user.id,
      });
      if (versionError) throw versionError;
      setVersioningKnowledge(null);
    }, 'New technical knowledge version created as a draft.');
  };

  const createFormula = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id) return;
    void runMutation(async () => {
      const definition = parseFormulaDefinition(formulaDefinition);
      const service = services.find((item) => item.id === formulaServiceId);
      let inputSchema: unknown;
      let knowledgeRefs: unknown;
      try { inputSchema = JSON.parse(formulaInputSchema || '[]'); } catch { throw new Error('Formula input schema must be valid JSON.'); }
      try { knowledgeRefs = JSON.parse(formulaKnowledgeRefs || '[]'); } catch { throw new Error('Technical knowledge references must be valid JSON.'); }
      if (!Array.isArray(inputSchema)) throw new Error('Formula input schema must be a JSON array.');
      if (!Array.isArray(knowledgeRefs) || knowledgeRefs.some((id) => typeof id !== 'string')) throw new Error('Technical knowledge references must be an array of version IDs.');
      if (knowledgeRefs.some((id) => !knowledgeVersions.some((version) => version.id === id))) throw new Error('One or more linked technical knowledge versions are not available in this company.');
      const { data, error: formulaError } = await supabase.from('estimation_formulas').insert({
        company_id: company.id,
        service_id: formulaServiceId,
        formula_code: formulaCode.trim(),
        name: formulaName.trim(),
        created_by: user.id,
      }).select('id').single();
      if (formulaError) throw formulaError;
      const { error: versionError } = await supabase.from('estimation_formula_versions').insert({
        company_id: company.id, formula_id: data.id, version_number: 1,
        formula_definition: definition, input_schema: inputSchema, knowledge_version_refs: knowledgeRefs,
        output_unit: service?.unit_of_measure || 'calculated_quantity',
        demo_only: formulaDemoOnly, status: 'draft', created_by: user.id,
        formula_notes: 'Initial demonstration formula. Confirm technical assumptions and validate test cases before approval.',
      });
      if (versionError) throw versionError;
      setFormulaCode(''); setFormulaName('');
    }, 'Formula and first draft version saved.');
  };

  const addFormulaVersion = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !versioningFormula) return;
    void runMutation(async () => {
      const definition = parseFormulaDefinition(newFormulaDefinition);
      const formulaService = services.find((item) => item.id === versioningFormula.service_id);
      let inputSchema: unknown;
      let knowledgeRefs: unknown;
      try { inputSchema = JSON.parse(newFormulaInputSchema || '[]'); } catch { throw new Error('Formula input schema must be valid JSON.'); }
      try { knowledgeRefs = JSON.parse(newFormulaKnowledgeRefs || '[]'); } catch { throw new Error('Technical knowledge references must be valid JSON.'); }
      if (!Array.isArray(inputSchema)) throw new Error('Formula input schema must be a JSON array.');
      if (!Array.isArray(knowledgeRefs) || knowledgeRefs.some((id) => typeof id !== 'string')) throw new Error('Technical knowledge references must be an array of version IDs.');
      if (knowledgeRefs.some((id) => !knowledgeVersions.some((version) => version.id === id))) throw new Error('One or more linked technical knowledge versions are not available in this company.');
      const currentMax = Math.max(0, ...formulaVersions.filter((item) => item.formula_id === versioningFormula.id).map((item) => Number(item.version_number) || 0));
      const { error: versionError } = await supabase.from('estimation_formula_versions').insert({
        company_id: company.id, formula_id: versioningFormula.id, version_number: currentMax + 1,
        formula_definition: definition, input_schema: inputSchema, knowledge_version_refs: knowledgeRefs,
        output_unit: formulaService?.unit_of_measure || 'calculated_quantity',
        demo_only: newFormulaDemoOnly, status: 'draft', created_by: user.id,
        formula_notes: 'New draft version. It does not replace the active version until separately approved.',
      });
      if (versionError) throw versionError;
      setVersioningFormula(null);
    }, 'New formula version created. The currently approved version is unchanged.');
  };

  const submitVersion = (kind: 'formula' | 'knowledge', id: string) => {
    const functionName = kind === 'formula' ? 'estimation_submit_formula_version' : 'estimation_submit_knowledge_version';
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc(functionName, { p_version_id: id });
      if (rpcError) throw rpcError;
    }, 'Version submitted for approval.');
  };

  const approveVersion = (kind: 'formula' | 'knowledge', id: string) => {
    const functionName = kind === 'formula' ? 'estimation_approve_formula_version' : 'estimation_approve_knowledge_version';
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc(functionName, { p_version_id: id, p_notes: 'Reviewed in Estimation & Technical Standards workspace.' });
      if (rpcError) throw rpcError;
    }, 'Configuration version approved and published.');
  };

  const runFormulaTest = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !selectedTestVersion) return;
    void runMutation(async () => {
      let inputs: Record<string, unknown>;
      try { inputs = JSON.parse(testInputs); } catch { throw new Error('Test inputs must be valid JSON.'); }
      if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw new Error('Test inputs must be a JSON object.');
      const expected = testExpected.trim() === '' ? null : Number(testExpected);
      if (expected !== null && !Number.isFinite(expected)) throw new Error('Expected result must be a number.');
      const { data, error: rpcError } = await supabase.rpc('estimation_run_formula_test', {
        p_formula_version_id: selectedTestVersion.id,
        p_test_name: testCaseName.trim() || 'Sandbox formula test',
        p_input_values: inputs,
        p_expected_result: expected,
        p_tolerance: 0.0001,
      });
      if (rpcError) throw rpcError;
      const result = data as Row;
      setTestOutput(
        result.error_message
          ? `ERROR: ${result.error_message}`
          : `Result: ${result.actual_result} · ${expected === null ? 'TRIAL — no expected value supplied' : result.passed ? 'PASS' : 'FAIL'}`,
      );
    }, 'Server-side sandbox test recorded.');
  };

  const createEstimate = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !estimateVersion) return;
    void runMutation(async () => {
      let inputs: Record<string, unknown>;
      try { inputs = JSON.parse(estimateInputs); } catch { throw new Error('Estimate inputs must be valid JSON.'); }
      if (!inputs || typeof inputs !== 'object' || Array.isArray(inputs)) throw new Error('Estimate inputs must be a JSON object.');
      const { data, error: rpcError } = await supabase.rpc('estimation_create_estimate', {
        p_formula_version_id: estimateVersion.id,
        p_input_values: inputs,
        p_client_name: estimateClient.trim() || null,
        p_project_name: estimateProject.trim() || null,
      });
      if (rpcError) throw rpcError;
      if (!data || !(data as Row).id) throw new Error('The server did not return a saved estimate reference.');
      const created = data as Row;
      setNotice(
        created.demo_only
          ? `Estimate ${created.estimate_ref} saved as DEMO ONLY. It cannot be submitted for operational approval.`
          : `Estimate ${created.estimate_ref} calculated and saved from approved formula and technical versions.`,
      );
      setEstimateClient('');
      setEstimateProject('');
    }, 'Estimate draft created using the server-side calculation engine.');
  };

  const submitEstimate = (estimateId: string) => {
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc('estimation_submit_estimate', { p_estimate_id: estimateId });
      if (rpcError) throw rpcError;
    }, 'Estimate submitted for approval.');
  };

  const verifyEstimate = (estimateId: string) => {
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc('estimation_mark_technical_verified', {
        p_estimate_id: estimateId,
        p_notes: 'Technical scope, work locations and measurements reviewed in the Estimation workspace.',
      });
      if (rpcError) throw rpcError;
    }, 'Technical scope verified. The measured take-off is now locked.');
  };

  const releaseQuotation = (estimateId: string) => {
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc('estimation_release_quotation', { p_estimate_id: estimateId });
      if (rpcError) throw rpcError;
    }, 'Approved quotation released to the customer workflow.');
  };

  const createWorkPackage = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !takeoffEstimateId) return;
    void runMutation(async () => {
      const { error: insertError } = await supabase.from('estimation_work_packages').insert({
        company_id: company.id,
        estimate_id: takeoffEstimateId,
        parent_work_package_id: packageParentId || null,
        package_type: packageType,
        package_code: packageCode.trim() || null,
        name: packageName.trim(),
        created_by: user.id,
      });
      if (insertError) throw insertError;
      setPackageName('');
      setPackageCode('');
      setPackageParentId('');
    }, 'Work location added to the estimate.');
  };

  const createMeasurement = (event: React.FormEvent) => {
    event.preventDefault();
    if (!company?.id || !user?.id || !takeoffEstimateId || !measurementPackageId || !measurementServiceId || !measurementCalculatorId) return;
    void runMutation(async () => {
      const gross = Number(measurementGross);
      const excluded = Number(measurementExcluded);
      const repeats = Number(measurementRepeats);
      const selectedCalculator = calculatorProfiles.find((item) => item.id === measurementCalculatorId && item.service_id === measurementServiceId && item.is_active);
      if (!selectedCalculator) throw new Error('Choose an active calculator/work method for the selected service.');
      if (!measurementCalculatorVersion) throw new Error('This work method has no approved, non-demonstration calculator version. Approve and publish its technical standard before recording it for production take-off.');
      const calculationInputs: Row = Object.fromEntries(
        Object.entries(measurementCalculationInputs).filter(([, value]) => value !== '' && value !== null && value !== undefined),
      );
      for (const field of measurementInputSchema) {
        if (typeof field.key !== 'string' || field.source) continue;
        const value = calculationInputs[field.key];
        if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) {
          if (field.required !== false) throw new Error(`Enter ${field.label || field.key}.`);
          continue;
        }
        if ((field.type || 'number') === 'number') {
          const numericValue = Number(value);
          if (!Number.isFinite(numericValue)) throw new Error(`${field.label || field.key} must be a valid number.`);
          if (field.min !== undefined && numericValue < Number(field.min)) throw new Error(`${field.label || field.key} must be at least ${field.min}.`);
          if (field.max !== undefined && numericValue > Number(field.max)) throw new Error(`${field.label || field.key} must not exceed ${field.max}.`);
          calculationInputs[field.key] = numericValue;
        } else if ((field.type || 'number') === 'boolean' && typeof value !== 'boolean') {
          throw new Error(`${field.label || field.key} must be true or false.`);
        } else if (field.type === 'string' && typeof value !== 'string') {
          throw new Error(`${field.label || field.key} must be text.`);
        }
      }
      const measuredQuantityField = measurementInputSchema.find((field) => field.source === 'measurement.total_quantity');
      if (measuredQuantityField?.unit && measurementUnit !== measuredQuantityField.unit) {
        throw new Error(`This calculator expects measured quantity in ${measuredQuantityField.unit}.`);
      }
      if (new TextEncoder().encode(JSON.stringify(calculationInputs)).byteLength > 65536) throw new Error('Calculator inputs must not exceed 64 KB.');
      if (!Number.isFinite(gross) || gross < 0) throw new Error('Gross quantity must be a non-negative number.');
      if (!Number.isFinite(excluded) || excluded < 0 || excluded > gross) throw new Error('Excluded quantity must be between zero and the gross quantity.');
      if (!Number.isInteger(repeats) || repeats < 1 || repeats > 10000) throw new Error('Repeat count must be a whole number between 1 and 10,000.');
      const { error: insertError } = await supabase.from('estimation_measurements').insert({
        company_id: company.id,
        estimate_id: takeoffEstimateId,
        work_package_id: measurementPackageId,
        service_id: measurementServiceId,
        calculator_id: measurementCalculatorId,
        measurement_code: measurementCode.trim() || null,
        name: measurementName.trim(),
        measurement_type: measurementType,
        unit_of_measure: measurementUnit.trim(),
        gross_quantity: gross,
        excluded_quantity: excluded,
        repeat_count: repeats,
        calculation_inputs: calculationInputs,
        source_kind: 'manual',
        notes: measurementNotes.trim() || null,
        created_by: user.id,
      });
      if (insertError) throw insertError;
      setMeasurementCode('');
      setMeasurementCalculatorId('');
      setMeasurementName('');
      setMeasurementGross('0');
      setMeasurementExcluded('0');
      setMeasurementRepeats('1');
      setMeasurementNotes('');
      setMeasurementCalculationInputs({});
    }, 'Manual measurement saved with gross, exclusions and repeat count.');
  };

  const assignMeasurementCalculator = (measurementId: string, serviceId: string, calculatorId: string) => {
    if (!company?.id || !canEditScope || !calculatorId) return;
    if (!canEditSelectedTakeoffScope) {
      setError('Work methods can only be changed while an estimate revision is editable.');
      return;
    }
    const profile = calculatorProfiles.find((item) => item.id === calculatorId && item.service_id === serviceId && item.is_active);
    if (!profile) {
      setError('Choose an active calculator that belongs to this service.');
      return;
    }
    void runMutation(async () => {
      const { error: updateError } = await supabase.from('estimation_measurements')
        .update({ calculator_id: calculatorId })
        .eq('id', measurementId)
        .eq('company_id', company.id);
      if (updateError) throw updateError;
    }, 'Measurement work method assigned. A new BOQ run will use this selection.');
  };

  const generateProjectTakeoff = () => {
    if (!takeoffEstimateId || !canGenerateTakeoff) return;
    void (async () => {
      setSaving(true);
      setError('');
      setNotice('');
      try {
        const requestKey = takeoffRequestKey || crypto.randomUUID();
        if (!takeoffRequestKey) setTakeoffRequestKey(requestKey);
        const { data, error: rpcError } = await supabase.rpc('estimation_generate_project_takeoff', {
          p_estimate_id: takeoffEstimateId,
          p_request_key: requestKey,
        });
        if (rpcError) throw rpcError;
        const result = data as Row;
        if (!result?.run_id || result.status !== 'completed') throw new Error('The server did not return a completed take-off run.');
        setNotice(`Project take-off run #${result.run_number} completed: ${result.measurement_count} measurements, ${result.output_count} calculated outputs and ${result.boq_line_count} consolidated BOQ lines.`);
        setTakeoffRequestKey('');
        await loadData(true);
      } catch (err) {
        setError(messageFor(err) || 'The project take-off could not be generated.');
      } finally {
        setSaving(false);
      }
    })();
  };

  const approveEstimate = (estimateId: string) => {
    void runMutation(async () => {
      const { error: rpcError } = await supabase.rpc('estimation_approve_estimate', {
        p_estimate_id: estimateId, p_notes: 'Reviewed in Estimation & Technical Standards workspace.',
      });
      if (rpcError) throw rpcError;
    }, 'Estimate approved. This revision is now immutable.');
  };

  if (!hasDavejoeAccess || !canView) {
    return (
      <div className="mx-auto max-w-3xl rounded-2xl border border-amber-200 bg-white p-8 text-center shadow-sm">
        <ShieldCheck className="mx-auto mb-3 h-9 w-9 text-amber-600" />
        <h2 className="text-lg font-bold text-slate-900">Estimation access restricted</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">This workspace requires active Davejoe company access and the estimation.view permission. Ask an administrator to grant the appropriate role permission.</p>
        {onBackToDashboard && <button className={`${secondaryButtonClass} mt-5`} onClick={onBackToDashboard}>Back to dashboard</button>}
      </div>
    );
  }

  const countCard = (label: string, value: number, note: string, icon: React.ReactNode) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between"><span className="text-xs font-semibold text-slate-500">{label}</span><span className="text-emerald-700">{icon}</span></div>
      <div className="mt-3 text-2xl font-bold tracking-tight text-slate-900">{value}</div>
      <div className="mt-1 text-[11px] text-slate-500">{note}</div>
    </div>
  );

  return (
    <div className="space-y-5 pb-12">
      <section className="overflow-hidden rounded-2xl bg-[#22372a] p-5 text-white shadow-sm sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-3xl">
            <div className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.18em] text-emerald-200">
              <Calculator className="h-4 w-4" /> Davejoe Interiors · Technical & Commercial Control
            </div>
            <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Estimation & Technical Standards</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-emerald-50/80">Configure services, technical knowledge and formulas independently. Test proposed standards before approval, then use approved versions in estimates.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-[11px] font-semibold">Configuration-driven</span>
            <span className="rounded-full border border-amber-200/40 bg-amber-100/10 px-3 py-1.5 text-[11px] font-semibold text-amber-100">Demo standards clearly marked</span>
            <button className="inline-flex items-center gap-2 rounded-lg bg-white px-3 py-2.5 text-xs font-bold text-[#22372a] hover:bg-emerald-50 disabled:opacity-50" onClick={() => void loadData(true)} disabled={refreshing}>
              {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />} Refresh
            </button>
          </div>
        </div>
      </section>

      {error && <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 p-3.5 text-sm text-rose-800"><AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}
      {notice && <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{notice}</div>}

      <nav className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1.5 shadow-sm">
        {TABS.map((item) => {
          const Icon = item.icon;
          const active = tab === item.key;
          return <button key={item.key} onClick={() => setTab(item.key)} className={`flex shrink-0 items-center gap-2 rounded-lg px-3 py-2.5 text-xs font-semibold transition ${active ? 'bg-[#22372a] text-white shadow-sm' : 'text-slate-600 hover:bg-slate-100'}`}>
            <Icon className="h-4 w-4" />{item.label}
          </button>;
        })}
      </nav>

      {loading ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-20 text-sm text-slate-500"><Loader2 className="mr-2 h-5 w-5 animate-spin" />Loading estimation workspace…</div>
      ) : (
        <>
          {tab === 'overview' && (
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                {countCard('Service & sub-service records', services.length, 'Configuration catalogue', <Layers3 className="h-5 w-5" />)}
                {countCard('Technical standards', knowledge.length, `${knowledgeVersions.length} saved versions`, <BookOpen className="h-5 w-5" />)}
                {countCard('Formula configurations', formulas.length, `${formulaVersions.length} formula versions`, <Calculator className="h-5 w-5" />)}
                {countCard('Pending approvals', pendingFormulas.length + pendingKnowledge.length + pendingEstimates.length, 'Formula, technical and estimate queue', <ShieldCheck className="h-5 w-5" />)}
              </div>
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="rounded-xl border border-slate-200 bg-white p-5">
                  <h2 className="text-sm font-bold text-slate-900">How the estimator is governed</h2>
                  <div className="mt-4 space-y-3">
                    {[
                      ['01', 'Configure', 'Create service structures, products, technical standards and formula drafts.'],
                      ['02', 'Test', 'Run repeatable sandbox tests with explicit inputs and expected results.'],
                      ['03', 'Approve', 'Technical and management authorities review and approve the submitted version.'],
                      ['04', 'Use', 'Operational estimates capture exact formula and technical version snapshots.'],
                    ].map(([number, title, description]) => <div key={number} className="flex gap-3"><span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-xs font-bold text-emerald-800">{number}</span><div><div className="text-xs font-bold text-slate-800">{title}</div><p className="mt-0.5 text-xs leading-5 text-slate-500">{description}</p></div></div>)}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-5">
                  <div className="flex items-center gap-2 text-amber-900"><AlertTriangle className="h-4 w-4" /><h2 className="text-sm font-bold">Technical knowledge status</h2></div>
                  <p className="mt-2 text-xs leading-5 text-amber-900/80">Sample values are demonstration-only. The system must not present them as Davejoe-approved coverage rates, installation methods, wastage allowances, labour productivity or commercial prices.</p>
                  <p className="mt-3 text-xs leading-5 text-amber-900/80">A new configuration remains a draft until it is tested, submitted and approved. Publishing a new version does not update earlier estimate snapshots.</p>
                </div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold text-slate-900">Recent estimates</h2><button className="text-xs font-semibold text-emerald-800 hover:underline" onClick={() => setTab('estimates')}>View estimates</button></div>
                {estimates.length === 0 ? <p className="text-xs text-slate-500">No estimate records yet.</p> : <div className="divide-y divide-slate-100">{estimates.slice(0,5).map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-3"><div><p className="text-xs font-bold text-slate-800">{item.estimate_ref}</p><p className="mt-0.5 text-[11px] text-slate-500">{item.client_name || item.project_name || 'Draft estimate'} · {formatDate(item.created_at)}</p></div><div className="flex items-center gap-2">{item.demo_only && <StatusPill status="testing">Demo</StatusPill>}<StatusPill status={item.status} /></div></div>)}</div>}
              </div>
            </div>
          )}

          {tab === 'services' && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.3fr)_minmax(300px,0.7fr)]">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-slate-900">Service catalogue</h2><p className="mt-1 text-xs text-slate-500">Use parent services and sub-services to model each work package.</p>
                <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[560px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400"><th className="pb-2">Code / service</th><th className="pb-2">Parent</th><th className="pb-2">Unit</th><th className="pb-2">Status</th><th className="pb-2"></th></tr></thead><tbody>{services.map((item) => <tr key={item.id} className="border-b border-slate-50"><td className="py-3"><div className="font-bold text-slate-800">{item.name}</div><div className="mt-0.5 font-mono text-[10px] text-slate-400">{item.service_code}</div></td><td className="py-3 text-slate-500">{services.find((p) => p.id === item.parent_service_id)?.name || 'Top level'}</td><td className="py-3 text-slate-500">{item.unit_of_measure || '—'}</td><td className="py-3"><StatusPill status={item.is_active ? 'approved' : 'archived'}>{item.is_active ? 'Active' : 'Archived'}</StatusPill></td><td className="py-3 text-right">{canConfigure && item.is_active && <button onClick={() => archiveService(item)} className="text-[11px] font-semibold text-rose-600 hover:underline">Archive</button>}</td></tr>)}</tbody></table>{services.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No services configured yet.</p>}</div>
              </div>
              {canConfigure && <form onSubmit={createService} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <div><h2 className="text-sm font-bold text-slate-900">Add service / sub-service</h2><p className="mt-1 text-xs text-slate-500">A service can be linked to an existing parent service.</p></div>
                <Field label="Service code"><input required value={serviceCode} onChange={(e) => setServiceCode(e.target.value)} className={inputClass} placeholder="e.g. PAINT-INT" /></Field>
                <Field label="Service name"><input required value={serviceName} onChange={(e) => setServiceName(e.target.value)} className={inputClass} placeholder="Interior painting" /></Field>
                <Field label="Parent service"><select value={serviceParent} onChange={(e) => setServiceParent(e.target.value)} className={inputClass}><option value="">Top-level service</option>{services.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                <Field label="Default measurement unit"><input value={serviceUnit} onChange={(e) => setServiceUnit(e.target.value)} className={inputClass} placeholder="m², m, item, set…" /></Field>
                <button type="submit" className={buttonClass} disabled={saving}><Plus className="h-4 w-4" />Add service</button>
              </form>}
            </div>
          )}

          {tab === 'catalog' && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1.25fr)_minmax(300px,0.75fr)]">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-slate-900">Brands, products, materials & equipment</h2><p className="mt-1 text-xs text-slate-500">Technical specifications are separate from commercially restricted prices.</p>
                <div className="mt-4 divide-y divide-slate-100">{catalog.map((item) => {
                  const itemPrice = prices.find((price) => price.catalog_item_id === item.id);
                  return <div key={item.id} className="flex flex-wrap items-start justify-between gap-3 py-3"><div><div className="text-xs font-bold text-slate-800">{item.name}</div><p className="mt-1 text-[11px] text-slate-500">{item.brand || 'Unbranded'} · {item.item_type} · {item.unit_of_measure || 'Unit not set'}</p><p className="mt-1 font-mono text-[10px] text-slate-400">{item.item_code}</p></div><div className="text-right">{canPricing && <div className="text-xs font-bold text-slate-800">{itemPrice ? `₦${Number(itemPrice.unit_cost).toLocaleString('en-NG')}` : 'Price not set'}</div>}<StatusPill status={item.is_active ? 'approved' : 'archived'}>{item.is_active ? 'Active' : 'Archived'}</StatusPill></div></div>;
                })}{catalog.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No catalogue items configured yet.</p>}</div>
              </div>
              {canConfigure && <form onSubmit={createCatalogItem} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <div><h2 className="text-sm font-bold text-slate-900">Add product / resource</h2></div>
                <Field label="Item code"><input required value={catalogCode} onChange={(e) => setCatalogCode(e.target.value)} className={inputClass} placeholder="e.g. MAT-PAINT-001" /></Field>
                <Field label="Name"><input required value={catalogName} onChange={(e) => setCatalogName(e.target.value)} className={inputClass} placeholder="Product or equipment name" /></Field>
                <Field label="Item type"><select value={catalogType} onChange={(e) => setCatalogType(e.target.value)} className={inputClass}>{['material','product','accessory','tool','equipment','consumable'].map((v) => <option key={v} value={v}>{v}</option>)}</select></Field>
                <Field label="Unit of measure" hint="Use the same unit as the calculator output, e.g. L, kg, m, m², pcs or sheets."><input required maxLength={24} value={catalogUnit} onChange={(e) => setCatalogUnit(e.target.value)} className={inputClass} placeholder="L, kg, m, m², pcs" /></Field>
                <Field label="Brand / manufacturer"><input value={catalogBrand} onChange={(e) => setCatalogBrand(e.target.value)} className={inputClass} placeholder="Brand or manufacturer" /></Field>
                <Field label="Technical specification (JSON)"><textarea rows={4} value={catalogSpec} onChange={(e) => setCatalogSpec(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                {canPricing && <Field label="Current unit cost (NGN)" hint="Stored separately from the technical product record."><input type="number" min="0" step="0.01" value={catalogPrice} onChange={(e) => setCatalogPrice(e.target.value)} className={inputClass} /></Field>}
                <button type="submit" className={buttonClass} disabled={saving}><Plus className="h-4 w-4" />Save catalogue item</button>
              </form>}
            </div>
          )}

          {tab === 'knowledge' && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-slate-900">Technical knowledge register</h2><p className="mt-1 text-xs text-slate-500">Each change is a new immutable-after-approval version.</p>
                <div className="mt-4 space-y-3">{knowledge.map((item) => {
                  const versions = knowledgeVersions.filter((v) => v.knowledge_item_id === item.id);
                  return <div key={item.id} className="rounded-lg border border-slate-100 p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2"><div><div className="text-xs font-bold text-slate-800">{item.name}</div><p className="mt-1 text-[11px] text-slate-500">{item.knowledge_type.replaceAll('_',' ')} · {item.knowledge_code}</p></div>{canConfigure && <button className={secondaryButtonClass} onClick={() => { setVersioningKnowledge(item); setNewKnowledgeDefinition('{}'); }}>New version</button>}</div>
                    <div className="mt-3 space-y-2">{versions.map((version) => <div key={version.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2"><div className="flex items-center gap-2"><span className="font-mono text-[10px] text-slate-500">v{version.version_number}</span><StatusPill status={version.status} />{version.demo_only && <span className="text-[10px] font-semibold text-amber-700">Demo only</span>}</div><div className="flex items-center gap-2">{canSubmit && ['draft','testing'].includes(version.status) && <button onClick={() => submitVersion('knowledge',version.id)} className="text-[10px] font-semibold text-emerald-800 hover:underline">Submit</button>}{canApprove && version.status === 'pending_approval' && <button onClick={() => approveVersion('knowledge',version.id)} className="text-[10px] font-semibold text-emerald-800 hover:underline">Approve & publish</button>}</div></div>)}</div>
                  </div>;
                })}{knowledge.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No technical standards yet.</p>}</div>
              </div>
              {canConfigure && <form onSubmit={createKnowledge} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <div><h2 className="text-sm font-bold text-slate-900">Add technical standard</h2><p className="mt-1 text-xs text-slate-500">All first entries are saved as demonstration-only drafts.</p></div>
                <Field label="Knowledge code"><input required value={knowledgeCode} onChange={(e) => setKnowledgeCode(e.target.value)} className={inputClass} placeholder="PAINT-COVERAGE-STD" /></Field>
                <Field label="Standard name"><input required value={knowledgeName} onChange={(e) => setKnowledgeName(e.target.value)} className={inputClass} placeholder="Paint consumption and coverage" /></Field>
                <Field label="Knowledge type"><select value={knowledgeType} onChange={(e) => setKnowledgeType(e.target.value)} className={inputClass}>{['material_consumption','labour_productivity','labour_rate','wastage_allowance','installation_method','furniture_template','cutting_parameter','tool_requirement','site_decision_rule','technical_specification','quality_control_rule'].map((v) => <option key={v} value={v}>{v.replaceAll('_',' ')}</option>)}</select></Field>
                <Field label="Related service"><select value={knowledgeServiceId} onChange={(e) => setKnowledgeServiceId(e.target.value)} className={inputClass}><option value="">Not linked yet</option>{services.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                <Field label="Definition / technical data (JSON)" hint="Use explicit units, conditions, source evidence and a note where assumptions are provisional."><textarea rows={9} value={knowledgeDefinition} onChange={(e) => setKnowledgeDefinition(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <Field label="Evidence references (JSON array)" hint="Required when the standard is marked as production-ready."><textarea rows={2} value={knowledgeEvidenceRefs} onChange={(e) => setKnowledgeEvidenceRefs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={knowledgeDemoOnly} onChange={(e) => setKnowledgeDemoOnly(e.target.checked)} className="mt-0.5" /> Keep this standard marked DEMONSTRATION ONLY until validated.</label>
                <button className={buttonClass} type="submit" disabled={saving}><Plus className="h-4 w-4" />Save draft standard</button>
              </form>}
              {versioningKnowledge && canConfigure && <div className="xl:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4"><form onSubmit={addKnowledgeVersion} className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-xs font-bold text-slate-900">New version · {versioningKnowledge.name}</h3><button type="button" onClick={() => setVersioningKnowledge(null)} className="text-xs text-slate-500">Cancel</button></div><textarea rows={4} value={newKnowledgeDefinition} onChange={(e) => setNewKnowledgeDefinition(e.target.value)} className={inputClass + ' font-mono text-xs'} /><Field label="Evidence references (JSON array)"><textarea rows={2} value={newKnowledgeEvidenceRefs} onChange={(e) => setNewKnowledgeEvidenceRefs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={newKnowledgeDemoOnly} onChange={(e) => setNewKnowledgeDemoOnly(e.target.checked)} /> Demonstration only</label><button type="submit" className={buttonClass} disabled={saving}>Create draft version</button></form></div>}
            </div>
          )}

          {tab === 'formulas' && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(320px,0.85fr)]">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-slate-900">Formula library</h2><p className="mt-1 text-xs text-slate-500">Formula revisions never overwrite an approved version.</p>
                <div className="mt-4 space-y-3">{formulas.map((formula) => {
                  const versions = formulaVersions.filter((v) => v.formula_id === formula.id);
                  return <div key={formula.id} className={`rounded-lg border p-4 ${selectedFormulaId === formula.id ? 'border-emerald-300 bg-emerald-50/30' : 'border-slate-100'}`}>
                    <div className="flex flex-wrap items-start justify-between gap-2"><button onClick={() => setSelectedFormulaId(formula.id)} className="text-left"><div className="text-xs font-bold text-slate-800">{formula.name}</div><p className="mt-1 text-[11px] text-slate-500">{formula.formula_code} · {services.find((s) => s.id === formula.service_id)?.name || 'Service not found'}</p></button>{canConfigure && <button onClick={() => { setVersioningFormula(formula); setNewFormulaDefinition(DEMO_PAINT_FORMULA); }} className={secondaryButtonClass}>New version</button>}</div>
                    <div className="mt-3 flex flex-wrap gap-2">{versions.map((version) => <button key={version.id} onClick={() => { setSelectedFormulaId(formula.id); setSelectedFormulaVersionId(version.id); }} className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1.5"><span className="font-mono text-[10px]">v{version.version_number}</span><StatusPill status={version.status} />{version.demo_only && <span className="text-[10px] text-amber-700">Demo</span>}</button>)}</div>
                    <div className="mt-3 flex flex-wrap gap-3">{versions.map((version) => <div key={version.id} className="flex items-center gap-2">{canSubmit && ['draft','testing'].includes(version.status) && <button onClick={() => submitVersion('formula',version.id)} className="text-[10px] font-semibold text-emerald-800 hover:underline">Submit v{version.version_number}</button>}{canApprove && version.status === 'pending_approval' && <button onClick={() => approveVersion('formula',version.id)} className="text-[10px] font-semibold text-emerald-800 hover:underline">Approve v{version.version_number}</button>}</div>)}</div>
                  </div>;
                })}{formulas.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No formulas configured yet.</p>}</div>
              </div>
              {canConfigure && <form onSubmit={createFormula} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                <div><h2 className="text-sm font-bold text-slate-900">Create formula</h2><p className="mt-1 text-xs text-slate-500">Use the declarative JSON formula language. No executable code.</p></div>
                <Field label="Formula code"><input required value={formulaCode} onChange={(e) => setFormulaCode(e.target.value)} className={inputClass} placeholder="PAINT-VOLUME-V1" /></Field>
                <Field label="Formula name"><input required value={formulaName} onChange={(e) => setFormulaName(e.target.value)} className={inputClass} placeholder="Paint volume calculator" /></Field>
                <Field label="Service"><select required value={formulaServiceId} onChange={(e) => setFormulaServiceId(e.target.value)} className={inputClass}><option value="">Choose a service</option>{services.filter((s) => s.is_active).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
                <Field label="Formula JSON"><textarea rows={12} required value={formulaDefinition} onChange={(e) => setFormulaDefinition(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <Field label="Input schema (JSON array)" hint="Define input keys, data types, units and required fields."><textarea rows={4} value={formulaInputSchema} onChange={(e) => setFormulaInputSchema(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <Field label="Linked technical version IDs (JSON array)" hint="Use the exact version IDs from the Technical Library. These definitions are snapshotted into estimates."><textarea rows={3} value={formulaKnowledgeRefs} onChange={(e) => setFormulaKnowledgeRefs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={formulaDemoOnly} onChange={(e) => setFormulaDemoOnly(e.target.checked)} className="mt-0.5" /> Keep this formula DEMONSTRATION ONLY until Davejoe standards are validated.</label>
                <button className={buttonClass} type="submit" disabled={saving || !services.length}><Plus className="h-4 w-4" />Save formula draft</button>
              </form>}
              {versioningFormula && canConfigure && <div className="xl:col-span-2 rounded-xl border border-emerald-200 bg-emerald-50/50 p-4"><form onSubmit={addFormulaVersion} className="space-y-3"><div className="flex items-center justify-between"><h3 className="text-xs font-bold text-slate-900">New formula version · {versioningFormula.name}</h3><button type="button" onClick={() => setVersioningFormula(null)} className="text-xs text-slate-500">Cancel</button></div><textarea rows={8} value={newFormulaDefinition} onChange={(e) => setNewFormulaDefinition(e.target.value)} className={inputClass + ' font-mono text-xs'} /><Field label="Input schema (JSON array)"><textarea rows={3} value={newFormulaInputSchema} onChange={(e) => setNewFormulaInputSchema(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field><Field label="Linked technical version IDs (JSON array)"><textarea rows={2} value={newFormulaKnowledgeRefs} onChange={(e) => setNewFormulaKnowledgeRefs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field><label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={newFormulaDemoOnly} onChange={(e) => setNewFormulaDemoOnly(e.target.checked)} /> Demonstration only</label><button type="submit" className={buttonClass} disabled={saving}>Create draft version</button></form></div>}
            </div>
          )}

          {tab === 'calculators' && company?.id && (
            <EstimationCalculatorStudio
              companyId={company.id}
              userId={user?.id}
              services={services}
              canConfigure={canConfigure}
              canTest={canTest}
              canSubmit={canSubmit}
              canApprove={canApprove}
            />
          )}

          {tab === 'test-bench' && (
            <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)]">
              <form onSubmit={runFormulaTest} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
                <div><div className="flex items-center gap-2 text-slate-900"><Beaker className="h-5 w-5 text-emerald-700" /><h2 className="text-sm font-bold">Sandbox formula test</h2></div><p className="mt-1 text-xs text-slate-500">Test a draft or approved version without changing the published configuration.</p></div>
                <Field label="Formula"><select value={selectedFormulaId} onChange={(e) => { setSelectedFormulaId(e.target.value); const first = formulaVersions.find((v) => v.formula_id === e.target.value); if (first) setSelectedFormulaVersionId(first.id); }} className={inputClass}><option value="">Choose formula</option>{formulas.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></Field>
                <Field label="Formula version"><select value={selectedFormulaVersionId} onChange={(e) => setSelectedFormulaVersionId(e.target.value)} className={inputClass}><option value="">Choose version</option>{selectedFormulaVersions.map((v) => <option key={v.id} value={v.id}>v{v.version_number} · {v.status}{v.demo_only ? ' · Demo' : ''}</option>)}</select></Field>
                <Field label="Test case name"><input value={testCaseName} onChange={(e) => setTestCaseName(e.target.value)} className={inputClass} placeholder="e.g. Standard room calculation" /></Field>
                <Field label="Test input JSON"><textarea rows={7} value={testInputs} onChange={(e) => setTestInputs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <Field label="Expected numeric result" hint="Leave blank to record a trial run without pass/fail comparison."><input type="number" step="any" value={testExpected} onChange={(e) => setTestExpected(e.target.value)} className={inputClass} /></Field>
                <button type="submit" disabled={saving || !canTest || !selectedTestVersion} className={buttonClass}><FlaskConical className="h-4 w-4" />Run sandbox test</button>
                {testOutput && <pre className="whitespace-pre-wrap rounded-lg bg-slate-900 p-3 text-xs text-emerald-200">{testOutput}</pre>}
              </form>
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="text-sm font-bold text-slate-900">Recent test runs</h2><div className="mt-3 space-y-2">{testRuns.map((run) => {
                  const formulaVersion = formulaVersions.find((version) => version.id === run.formula_version_id);
                  return <div key={run.id} className="rounded-lg bg-slate-50 p-3"><div className="flex items-center justify-between gap-2"><span className="text-[11px] font-semibold text-slate-700">{formulaVersion?.version_number ? `Formula v${formulaVersion.version_number}` : 'Version'}</span><StatusPill status={run.passed === true ? 'approved' : run.passed === false ? 'rejected' : 'testing'}>{run.error_message ? 'Error' : run.passed === true ? 'Passed' : run.passed === false ? 'Failed' : 'Trial'}</StatusPill></div><p className="mt-1 text-[11px] text-slate-500">Actual: {run.actual_result ?? '—'} · Expected: {run.expected_result ?? '—'}</p><p className="mt-1 text-[10px] text-slate-400">{formatDate(run.run_at)}</p>{run.error_message && <p className="mt-1 text-[11px] text-rose-700">{run.error_message}</p>}</div>;
                })}{testRuns.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No tests recorded yet.</p>}</div>
              </div>
            </div>
          )}

          {tab === 'estimates' && (
            <div className="space-y-4">
              {canCreate && <form onSubmit={createEstimate} className="grid gap-3 rounded-xl border border-slate-200 bg-white p-5 lg:grid-cols-2">
                <div className="lg:col-span-2"><h2 className="text-sm font-bold text-slate-900">Create quantity estimate draft</h2><p className="mt-1 text-xs text-slate-500">The selected formula and inputs are frozen into this revision. A non-approved or demo formula creates a DEMO ONLY estimate.</p></div>
                <Field label="Client name"><input value={estimateClient} onChange={(e) => setEstimateClient(e.target.value)} className={inputClass} placeholder="Client or organisation" /></Field>
                <Field label="Project name"><input value={estimateProject} onChange={(e) => setEstimateProject(e.target.value)} className={inputClass} placeholder="Project / site name" /></Field>
                <Field label="Formula version"><select required value={estimateFormulaVersionId} onChange={(e) => setEstimateFormulaVersionId(e.target.value)} className={inputClass}><option value="">Choose formula version</option>{formulaVersions.map((v) => <option key={v.id} value={v.id}>{formulas.find((f) => f.id === v.formula_id)?.name || 'Formula'} · v{v.version_number} · {v.status}{v.demo_only ? ' · Demo' : ''}</option>)}</select></Field>
                <Field label="Calculation inputs (JSON)"><textarea rows={3} value={estimateInputs} onChange={(e) => setEstimateInputs(e.target.value)} className={inputClass + ' font-mono text-xs'} /></Field>
                <div className="lg:col-span-2"><button className={buttonClass} type="submit" disabled={saving || !estimateVersion}><Plus className="h-4 w-4" />Calculate & save estimate draft</button></div>
              </form>}
              <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5">
                <h2 className="mb-3 text-sm font-bold text-slate-900">Estimates & revisions</h2>
                <table className="w-full min-w-[720px] text-left text-xs"><thead><tr className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400"><th className="pb-2">Reference</th><th className="pb-2">Client / project</th><th className="pb-2">Revision</th><th className="pb-2">Created</th><th className="pb-2">Status</th><th className="pb-2">Type</th><th className="pb-2">Action</th></tr></thead><tbody>{estimates.map((item) => <tr key={item.id} className="border-b border-slate-50"><td className="py-3 font-mono font-semibold text-slate-800">{item.estimate_ref}</td><td className="py-3 text-slate-600">{item.client_name || '—'}<div className="text-[10px] text-slate-400">{item.project_name || ''}</div></td><td className="py-3">R{item.revision_number}</td><td className="py-3 text-slate-500">{formatDate(item.created_at)}</td><td className="py-3"><StatusPill status={item.status}>{(item.workflow_stage || item.status || 'draft').replaceAll('_', ' ')}</StatusPill></td><td className="py-3">{item.demo_only ? <span className="font-semibold text-amber-700">Demo only</span> : <span className="text-emerald-700">Technical version approved</span>}</td><td className="py-3">{canSubmit && item.status === 'draft' && <button onClick={() => submitEstimate(item.id)} className="font-semibold text-emerald-800 hover:underline">Submit</button>}{canVerify && item.workflow_stage === 'technical_review' && <button onClick={() => verifyEstimate(item.id)} className="ml-2 font-semibold text-sky-800 hover:underline">Verify scope</button>}{canApprove && item.workflow_stage === 'technical_verified' && <button onClick={() => approveEstimate(item.id)} className="ml-2 font-semibold text-emerald-800 hover:underline">Approve quote</button>}{canPublish && item.workflow_stage === 'quotation_approved' && <button onClick={() => releaseQuotation(item.id)} className="ml-2 font-semibold text-indigo-800 hover:underline">Release</button>}</td></tr>)}</tbody></table>
                {estimates.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No estimates created yet.</p>}
              </div>
            </div>
          )}


          {tab === 'takeoff' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                  <div>
                    <h2 className="text-sm font-bold text-slate-900">Project work breakdown & measured take-off</h2>
                    <p className="mt-1 max-w-2xl text-xs leading-5 text-slate-500">Break an estimate into buildings, floors, rooms, phases and sections. Each measurement preserves gross quantity, exclusions, repeats and its source.</p>
                    <p className="mt-1 text-[11px] text-slate-500">Generate BOQ uses only approved, non-demo service calculators and saves an immutable calculation snapshot.</p>
                  </div>
                  <div className="flex min-w-[240px] flex-col gap-2">
                    <Field label="Estimate revision">
                      <select value={takeoffEstimateId} onChange={(e) => { setTakeoffEstimateId(e.target.value); setTakeoffRequestKey(''); setPackageParentId(''); setMeasurementPackageId(''); }} className={inputClass}>
                        <option value="">Choose estimate</option>
                        {estimates.map((item) => <option key={item.id} value={item.id}>{item.estimate_ref} · {item.project_name || item.client_name || 'Project'} · {item.workflow_stage || item.status}</option>)}
                      </select>
                    </Field>
                    <button type="button" onClick={generateProjectTakeoff} disabled={saving || !canGenerateTakeoff} className={buttonClass}>
                      <Calculator className="h-4 w-4" />Generate project BOQ
                    </button>
                    {!canCreate && <p className="text-[10px] text-slate-500">The estimation.create permission is required to generate a take-off.</p>}
                    {selectedTakeoffEstimate?.demo_only && <p className="text-[10px] text-amber-700">This estimate is demonstration-only and cannot generate an operational BOQ.</p>}
                    {selectedTakeoffEstimate && !['draft','rejected'].includes(selectedTakeoffEstimate.status) && <p className="text-[10px] text-amber-700">Only draft or returned estimate revisions can be recalculated.</p>}
                  </div>
                </div>
                {!takeoffEstimateId && <p className="mt-4 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">Create an estimate draft first, then return here to add locations and measurements.</p>}
                {takeoffEstimateId && !canEditSelectedTakeoffScope && selectedTakeoffEstimate && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">This estimate scope is locked at its current workflow stage. Work locations, measurements and calculator assignments can only be changed during draft or technical review.</p>}
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                {canEditSelectedTakeoffScope && <form onSubmit={createWorkPackage} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                  <div><h3 className="text-sm font-bold text-slate-900">Add work location</h3><p className="mt-1 text-xs text-slate-500">Locations are specific to this estimate revision and cannot be moved to another estimate.</p></div>
                  <Field label="Location level">
                    <select value={packageType} onChange={(e) => setPackageType(e.target.value)} className={inputClass}>
                      <option value="building">Building</option><option value="floor">Floor</option><option value="room">Room</option><option value="phase">Phase</option><option value="section">Section</option><option value="zone">Zone</option><option value="other">Other</option>
                    </select>
                  </Field>
                  <Field label="Parent location" hint="Optional. Choose a parent to build the hierarchy.">
                    <select value={packageParentId} onChange={(e) => setPackageParentId(e.target.value)} className={inputClass}>
                      <option value="">No parent / top level</option>
                      {selectedWorkPackages.map((item) => <option key={item.id} value={item.id}>{item.package_type} · {item.name}</option>)}
                    </select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Location name"><input required maxLength={160} value={packageName} onChange={(e) => setPackageName(e.target.value)} className={inputClass} placeholder="e.g. Main Building" /></Field>
                    <Field label="Location code"><input maxLength={80} value={packageCode} onChange={(e) => setPackageCode(e.target.value)} className={inputClass} placeholder="e.g. BLD-A" /></Field>
                  </div>
                  <button type="submit" className={buttonClass} disabled={saving || !takeoffEstimateId}><Plus className="h-4 w-4" />Add location</button>
                </form>}

                {canEditSelectedTakeoffScope && <form onSubmit={createMeasurement} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
                  <div><h3 className="text-sm font-bold text-slate-900">Record a measurement</h3><p className="mt-1 text-xs text-slate-500">Net quantity is calculated by the database. Repeat count multiplies the net quantity to produce the total.</p></div>
                  <Field label="Work location">
                    <select required value={measurementPackageId} onChange={(e) => setMeasurementPackageId(e.target.value)} className={inputClass}>
                      <option value="">Choose building / floor / room / phase</option>
                      {selectedWorkPackages.map((item) => <option key={item.id} value={item.id}>{item.package_type} · {item.name}</option>)}
                    </select>
                  </Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Service / sub-service">
                      <select required value={measurementServiceId} onChange={(e) => { setMeasurementServiceId(e.target.value); setMeasurementCalculatorId(''); setMeasurementCalculationInputs({}); }} className={inputClass}>
                        <option value="">Choose service</option>
                        {services.filter((item) => item.is_active).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                      </select>
                    </Field>
                    <Field label="Calculator / work method" hint="Select the exact active calculator for this measured work item. A service may have multiple work methods.">
                      <select required value={measurementCalculatorId} onChange={(e) => {
                        const calculatorId = e.target.value;
                        const profile = calculatorProfiles.find((item) => item.id === calculatorId);
                        const activeVersion = calculatorVersions.find((item) => item.id === profile?.active_version_id && item.status === 'approved' && item.demo_only === false);
                        const schema = Array.isArray(activeVersion?.input_schema) ? activeVersion.input_schema as Row[] : [];
                        const defaults: Row = {};
                        schema.forEach((field) => {
                          if (!field || typeof field.key !== 'string' || field.source) return;
                          if (field.default !== undefined) defaults[field.key] = field.default;
                          else if (field.type === 'boolean') defaults[field.key] = false;
                        });
                        const measuredField = schema.find((field) => field?.source === 'measurement.total_quantity');
                        if (measuredField?.unit) setMeasurementUnit(String(measuredField.unit));
                        setMeasurementCalculationInputs(defaults);
                        setMeasurementCalculatorId(calculatorId);
                      }} className={inputClass} disabled={!measurementServiceId || measurementCalculatorProfiles.length === 0}>
                        <option value="">{measurementServiceId ? 'Choose calculator / work method' : 'Choose a service first'}</option>
                        {measurementCalculatorProfiles.map((item) => <option key={item.id} value={item.id}>{item.name} · {item.calculator_type.replaceAll('_',' ')}</option>)}
                      </select>
                      {measurementServiceId && measurementCalculatorProfiles.length === 0 && <span className="block text-[11px] text-amber-700">No active calculator profile exists for this service. Configure one in Calculator Studio first.</span>}
                    </Field>
                    <Field label="Measurement method">
                      <select value={measurementType} onChange={(e) => setMeasurementType(e.target.value)} className={inputClass}>
                        <option value="wall_area">Wall area</option><option value="floor_area">Floor area</option><option value="ceiling_area">Ceiling area</option><option value="length">Length</option><option value="volume">Volume</option><option value="count">Count</option><option value="direct_quantity">Direct quantity</option><option value="custom">Custom</option>
                      </select>
                    </Field>
                  </div>
                  <Field label="Measurement name"><input required maxLength={180} value={measurementName} onChange={(e) => setMeasurementName(e.target.value)} className={inputClass} placeholder="e.g. Living room wall finish" /></Field>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label="Measurement code"><input value={measurementCode} onChange={(e) => setMeasurementCode(e.target.value)} className={inputClass} placeholder="e.g. LR-WALL-01" /></Field>
                    <Field label="Unit"><input required maxLength={24} value={measurementUnit} onChange={(e) => setMeasurementUnit(e.target.value)} className={inputClass} placeholder="m², m, m³, pcs" /></Field>
                    <Field label="Gross quantity"><input required type="number" min="0" step="0.0001" value={measurementGross} onChange={(e) => setMeasurementGross(e.target.value)} className={inputClass} /></Field>
                    <Field label="Excluded quantity"><input required type="number" min="0" step="0.0001" value={measurementExcluded} onChange={(e) => setMeasurementExcluded(e.target.value)} className={inputClass} /></Field>
                    <Field label="Repeat count"><input required type="number" min="1" max="10000" step="1" value={measurementRepeats} onChange={(e) => setMeasurementRepeats(e.target.value)} className={inputClass} /></Field>
                  </div>
                  {measurementCalculatorVersion ? (
                    <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div><p className="text-xs font-semibold text-slate-800">Calculator inputs · approved v{measurementCalculatorVersion.version_number}</p><p className="text-[10px] text-slate-500">Fields are generated from the published calculator schema.</p></div>
                        <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700">Approved method</span>
                      </div>
                      {measurementInputSchema.length === 0 ? <p className="text-xs text-slate-500">This approved method does not require additional inputs.</p> : (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {measurementInputSchema.map((field: Row) => {
                            const label = String(field.label || field.key);
                            const unit = field.unit ? ` (${field.unit})` : '';
                            if (field.source) {
                              const isTotal = field.source === 'measurement.total_quantity';
                              const total = (Number(measurementGross) - Number(measurementExcluded)) * Number(measurementRepeats);
                              return <div key={field.key} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5">
                                <p className="text-xs font-semibold text-slate-700">{label}{unit}</p>
                                <p className="mt-1 text-xs font-medium text-slate-800">{isTotal ? `${Number.isFinite(total) ? total.toLocaleString('en-NG', { maximumFractionDigits: 4 }) : '—'} ${field.unit || measurementUnit} · auto from measurement` : `Auto-filled · ${String(field.source).replaceAll('.', ' ')}`}</p>
                              </div>;
                            }
                            const fieldType = String(field.type || 'number');
                            const value = measurementCalculationInputs[field.key] ?? '';
                            const updateValue = (nextValue: unknown) => setMeasurementCalculationInputs((current) => ({ ...current, [field.key]: nextValue }));
                            const hint = field.help_text || field.description || (field.required === false ? 'Optional input.' : 'Required for this work method.');
                            return <Field key={field.key} label={`${label}${unit}`} hint={String(hint)}>
                              {fieldType === 'boolean' ? (
                                <input type="checkbox" checked={value === true} onChange={(event) => updateValue(event.target.checked)} className="h-4 w-4 rounded border-slate-300 text-emerald-700" />
                              ) : Array.isArray(field.options) ? (
                                <select value={String(value)} onChange={(event) => updateValue(event.target.value)} className={inputClass}>
                                  <option value="">Choose {label.toLowerCase()}</option>
                                  {field.options.map((option: any, index: number) => {
                                    const optionValue = option && typeof option === 'object' ? option.value : option;
                                    const optionLabel = option && typeof option === 'object' ? (option.label ?? option.value) : option;
                                    return <option key={`${field.key}-${index}`} value={String(optionValue)}>{String(optionLabel)}</option>;
                                  })}
                                </select>
                              ) : (
                                <input
                                  type={fieldType === 'number' ? 'number' : 'text'}
                                  step={fieldType === 'number' ? 'any' : undefined}
                                  min={fieldType === 'number' && field.min !== undefined ? field.min : undefined}
                                  max={fieldType === 'number' && field.max !== undefined ? field.max : undefined}
                                  required={field.required !== false}
                                  value={String(value)}
                                  onChange={(event) => updateValue(fieldType === 'number' ? (event.target.value === '' ? '' : Number(event.target.value)) : event.target.value)}
                                  className={inputClass}
                                  placeholder={field.placeholder || ''}
                                />
                              )}
                            </Field>;
                          })}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs leading-5 text-amber-800">
                      This calculator profile does not yet have an approved, non-demonstration version. Measurement entry is locked until its technical inputs, product evidence and test results have been approved and published.
                    </div>
                  )}
                  <Field label="Measurement notes"><textarea rows={2} value={measurementNotes} onChange={(e) => setMeasurementNotes(e.target.value)} className={inputClass} placeholder="Include measurement source, inclusions or site notes." /></Field>
                  <button type="submit" className={buttonClass} disabled={saving || !takeoffEstimateId || !measurementPackageId || !measurementServiceId || !measurementCalculatorId || !measurementCalculatorVersion}><Plus className="h-4 w-4" />Save measured quantity</button>
                </form>}
              </div>

              <div className="grid gap-4 xl:grid-cols-2">
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-bold text-slate-900">Work locations <span className="font-normal text-slate-400">({selectedWorkPackages.length})</span></h3>
                  <div className="mt-3 space-y-2">
                    {selectedWorkPackages.map((item) => {
                      const parent = selectedWorkPackages.find((candidate) => candidate.id === item.parent_work_package_id);
                      return <div key={item.id} className="rounded-lg border border-slate-100 p-3">
                        <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold text-slate-800">{item.name}</span><span className="rounded bg-slate-100 px-2 py-1 text-[10px] font-semibold uppercase text-slate-500">{item.package_type}</span></div>
                        <p className="mt-1 text-[10px] text-slate-500">{parent ? 'Under ' + parent.name : 'Top-level location'}{item.package_code ? ' · ' + item.package_code : ''}</p>
                      </div>;
                    })}
                    {selectedWorkPackages.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No work locations have been added to this estimate.</p>}
                  </div>
                </section>
                <section className="rounded-xl border border-slate-200 bg-white p-5">
                  <h3 className="text-sm font-bold text-slate-900">Measured quantities <span className="font-normal text-slate-400">({selectedMeasurements.length})</span></h3>
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[760px] text-left text-xs">
                      <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="py-2">Measurement</th><th className="py-2">Calculator / work method</th><th className="py-2">Gross</th><th className="py-2">Excluded</th><th className="py-2">Net</th><th className="py-2">Repeats</th><th className="py-2">Total</th></tr></thead>
                      <tbody>{selectedMeasurements.map((item) => <tr key={item.id} className="border-b border-slate-50">
                        <td className="py-3"><span className="font-semibold text-slate-800">{item.name}</span><p className="mt-1 text-[10px] text-slate-400">{selectedWorkPackages.find((pkg) => pkg.id === item.work_package_id)?.name || 'Location'} · {item.measurement_type}</p></td>
                        <td className="py-3">
                          {canEditSelectedTakeoffScope ? (
                            <select value={item.calculator_id || ''} onChange={(e) => assignMeasurementCalculator(item.id, item.service_id, e.target.value)} className="min-w-[190px] rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[11px]">
                              {!item.calculator_id && <option value="">Assign calculator / method</option>}
                              {calculatorProfiles.filter((profile) => profile.service_id === item.service_id && (profile.is_active || profile.id === item.calculator_id)).map((profile) => <option key={profile.id} value={profile.id} disabled={!profile.is_active}>{profile.name} · {String(profile.calculator_type).replaceAll('_',' ')}{profile.is_active ? '' : ' · Archived'}</option>)}
                            </select>
                          ) : <span className={item.calculator_id ? 'text-slate-700' : 'font-semibold text-amber-700'}>{calculatorProfiles.find((profile) => profile.id === item.calculator_id)?.name || 'Unassigned'}</span>}
                        </td>
                        <td className="py-3 tabular-nums">{item.gross_quantity} {item.unit_of_measure}</td><td className="py-3 tabular-nums">{item.excluded_quantity}</td><td className="py-3 tabular-nums">{item.net_quantity}</td><td className="py-3 tabular-nums">{item.repeat_count}</td><td className="py-3 font-semibold tabular-nums">{item.total_quantity} {item.unit_of_measure}</td>
                      </tr>)}</tbody>
                    </table>
                    {selectedMeasurements.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No measurements recorded for this estimate.</p>}
                  </div>
                </section>
              </div>
              <section className="rounded-xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-slate-900">Generated project BOQ</h3>
                    <p className="mt-1 text-[11px] text-slate-500">{selectedTakeoffRun ? `Run #${selectedTakeoffRun.run_number} · ${formatDate(selectedTakeoffRun.completed_at)} · ${selectedTakeoffRun.measurement_count} measurements · ${selectedTakeoffRun.output_count} outputs` : 'No production take-off has been generated for this estimate yet.'}</p>
                  </div>
                  {selectedTakeoffRun && <span className="rounded-md bg-emerald-50 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-800">Completed snapshot</span>}
                </div>
                {selectedTakeoffRun && selectedBoqLines.length > 0 ? (
                  <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-[680px] text-left text-xs">
                      <thead><tr className="border-b border-slate-100 text-[10px] uppercase text-slate-400"><th className="py-2">BOQ item</th><th className="py-2">Resource type</th><th className="py-2">Total quantity</th><th className="py-2">Measurements</th></tr></thead>
                      <tbody>{selectedBoqLines.map((item) => <tr key={item.id} className="border-b border-slate-50">
                        <td className="py-3"><span className="font-semibold text-slate-800">{item.description}</span>{item.catalog_item_snapshot?.brand && <p className="mt-1 text-[10px] text-slate-400">{item.catalog_item_snapshot.brand} · {item.catalog_item_snapshot.item_code || ''}</p>}</td>
                        <td className="py-3 capitalize text-slate-500">{String(item.output_type).replaceAll('_',' ')}</td>
                        <td className="py-3 font-semibold tabular-nums">{Number(item.total_quantity).toLocaleString('en-NG',{maximumFractionDigits:4})} {item.unit}</td>
                        <td className="py-3 tabular-nums text-slate-500">{item.contributing_measurements}</td>
                      </tr>)}</tbody>
                    </table>
                  </div>
                ) : selectedTakeoffRun ? <p className="mt-4 py-5 text-center text-xs text-slate-500">The completed run contains no output lines. Review the approved calculator output definitions.</p> : <p className="mt-4 rounded-lg bg-slate-50 p-4 text-xs text-slate-500">Add measurements, configure and approve a non-demonstration calculator for every selected service, then generate the project BOQ.</p>}
                <p className="mt-3 text-[10px] leading-5 text-slate-400">Each run is immutable. Generating again creates a new versioned snapshot. This stage calculates quantities only; it does not apply prices, reserve stock or create purchase orders.</p>
              </section>
              <p className="rounded-lg border border-sky-100 bg-sky-50 p-3 text-[11px] leading-5 text-sky-800">Drawing-page upload, PDF rendering, calibration controls and polygon / line tracing remain the next drawing take-off layer. The database already keeps private page references, per-page scale calibration and geometry snapshots; this screen currently records manual measurements only.</p>
            </div>
          )}

          {tab === 'approvals' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-700" /><h2 className="text-sm font-bold text-slate-900">Technical configuration approvals</h2></div>
                <div className="mt-4 space-y-3">{pendingKnowledge.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3"><div><p className="text-xs font-bold text-slate-800">Technical standard · {knowledge.find((k) => k.id === item.knowledge_item_id)?.name || 'Knowledge version'} · v{item.version_number}</p><p className="mt-1 text-[11px] text-slate-500">Submitted {formatDate(item.submitted_at)}{item.demo_only ? ' · Demo-only draft' : ''}</p></div><div className="flex items-center gap-2"><StatusPill status={item.status} />{canApprove && <button className={buttonClass} onClick={() => approveVersion('knowledge',item.id)} disabled={saving}>Approve</button>}</div></div>)}
                {pendingFormulas.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-100 p-3"><div><p className="text-xs font-bold text-slate-800">Formula · {formulas.find((f) => f.id === item.formula_id)?.name || 'Formula'} · v{item.version_number}</p><p className="mt-1 text-[11px] text-slate-500">Submitted {formatDate(item.submitted_at)}{item.demo_only ? ' · Demo-only draft' : ''}</p></div><div className="flex items-center gap-2"><StatusPill status={item.status} />{canApprove && <button className={buttonClass} onClick={() => approveVersion('formula',item.id)} disabled={saving}>Approve</button>}</div></div>)}
                {pendingKnowledge.length + pendingFormulas.length === 0 && <p className="py-8 text-center text-xs text-slate-400">No configuration versions awaiting approval.</p>}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="text-sm font-bold text-slate-900">Estimate approvals</h2><div className="mt-3 space-y-2">{pendingEstimates.map((item) => <div key={item.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3"><div><p className="text-xs font-bold text-slate-800">{item.estimate_ref}</p><p className="mt-1 text-[11px] text-slate-500">{item.client_name || item.project_name || 'Estimate'} · Revision {item.revision_number}{item.demo_only ? ' · DEMO ONLY' : ''}</p></div>{canVerify && item.workflow_stage === 'technical_review' && <button className={secondaryButtonClass} onClick={() => verifyEstimate(item.id)} disabled={saving}>Verify scope</button>}{canApprove && item.workflow_stage === 'technical_verified' && <button className={buttonClass} onClick={() => approveEstimate(item.id)} disabled={saving}>Approve quotation</button>}{canPublish && item.workflow_stage === 'quotation_approved' && <button className={buttonClass} onClick={() => releaseQuotation(item.id)} disabled={saving}>Release to client</button>}</div>)}{pendingEstimates.length === 0 && <p className="py-6 text-center text-xs text-slate-400">No estimates awaiting approval.</p>}</div></div>
            </div>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-4 text-[10px] text-slate-400">
        <span>{company?.name || 'Davejoe Interiors'} · Estimation workspace</span>
        <span>Configuration-first · Versioned · RLS protected</span>
      </div>
    </div>
  );
};

export default EstimationModule;
