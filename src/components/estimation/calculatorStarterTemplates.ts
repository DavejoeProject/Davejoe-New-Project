import type { FormulaNode } from '../../services/estimationFormulaEngine';

export type CalculatorStarterOutput = {
  key: string;
  label: string;
  output_type: 'material' | 'accessory' | 'labour' | 'equipment' | 'consumable' | 'waste';
  unit: string;
  formula: FormulaNode;
};

export type CalculatorStarterTemplate = {
  calculatorCode: string;
  title: string;
  technicalNote: string;
  inputSchema: Array<Record<string, unknown>>;
  outputs: CalculatorStarterOutput[];
  sampleName: string;
  sampleInputs: Record<string, number>;
  sampleExpectedOutputs: Record<string, number>;
};

const input = (key: string, unit: string, options: {
  label: string;
  source?: string;
  required?: boolean;
  min?: number;
  max?: number;
}) => ({
  key,
  label: options.label,
  type: 'number',
  unit,
  required: options.required ?? true,
  ...(options.source ? { source: options.source } : {}),
  ...(options.min !== undefined ? { min: options.min } : {}),
  ...(options.max !== undefined ? { max: options.max } : {}),
});

const measured = (key: string, unit: 'm²' | 'm', label: string) =>
  input(key, unit, { label, source: 'measurement.total_quantity', min: 0 });

const i = (key: string): FormulaNode => ({ op: 'input', key });
const c = (value: number): FormulaNode => ({ op: 'const', value });
const mul = (...args: FormulaNode[]): FormulaNode => ({ op: 'multiply', args });
const add = (...args: FormulaNode[]): FormulaNode => ({ op: 'add', args });
const div = (...args: FormulaNode[]): FormulaNode => ({ op: 'divide', args });
const ceil = (arg: FormulaNode): FormulaNode => ({ op: 'ceil', arg });
const ceilStable = (arg: FormulaNode): FormulaNode => ceil({ op: 'round', arg, precision: 8 });
const wasteFactor = (key: string): FormulaNode => add(c(1), div(i(key), c(100)));
const withWaste = (quantity: FormulaNode, key: string): FormulaNode =>
  mul(quantity, wasteFactor(key));

const output = (
  key: string,
  label: string,
  output_type: CalculatorStarterOutput['output_type'],
  unit: string,
  formula: FormulaNode,
): CalculatorStarterOutput => ({ key, label, output_type, unit, formula });

const paintTemplate = (
  calculatorCode: string,
  title: string,
  finishLabel: string,
  finishOutputKey: string,
  finishWasteKey = 'finish_waste_pct',
): CalculatorStarterTemplate => ({
  calculatorCode,
  title,
  technicalNote:
    'Parametric painting starter. Coverage, coats, primer requirements, wastage and labour productivity are mandatory company/product inputs. No coverage rate or productivity value is assumed by this template. Keep this version demonstration-only until the technical team records its source evidence and approves it.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Measured surface area'),
    input('finish_coats', 'coat', { label: 'Finish coat count', min: 0, max: 20 }),
    input('finish_coverage_m2_per_litre', 'm²/L', { label: 'Approved finish coverage per litre per coat', min: 0.000001 }),
    input(finishWasteKey, '%', { label: 'Finish material wastage percentage', min: 0, max: 100 }),
    input('primer_coats', 'coat', { label: 'Primer coat count', min: 0, max: 20 }),
    input('primer_coverage_m2_per_litre', 'm²/L', { label: 'Approved primer coverage per litre per coat', min: 0.000001 }),
    input('primer_waste_pct', '%', { label: 'Primer material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output(
      finishOutputKey,
      finishLabel,
      'material',
      'L',
      withWaste(div(mul(i('measured_area_m2'), i('finish_coats')), i('finish_coverage_m2_per_litre')), finishWasteKey),
    ),
    output(
      'primer_l',
      'Primer requirement',
      'material',
      'L',
      withWaste(div(mul(i('measured_area_m2'), i('primer_coats')), i('primer_coverage_m2_per_litre')), 'primer_waste_pct'),
    ),
    output(
      'painting_labour_hours',
      'Painting labour allowance',
      'labour',
      'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2')),
    ),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a coating specification',
  sampleInputs: {
    measured_area_m2: 100,
    finish_coats: 2,
    finish_coverage_m2_per_litre: 10,
    [finishWasteKey]: 5,
    primer_coats: 1,
    primer_coverage_m2_per_litre: 12,
    primer_waste_pct: 8,
    labour_hours_per_m2: 0.04,
  },
  sampleExpectedOutputs: {
    [finishOutputKey]: 21,
    primer_l: 9,
    painting_labour_hours: 4,
  },
});

const templates: Record<string, CalculatorStarterTemplate> = {};

templates['CALC-CAT-PAINTING'] = paintTemplate(
  'CALC-CAT-PAINTING',
  'Interior wall emulsion painting',
  'Interior emulsion paint requirement',
  'finish_paint_l',
);

templates['CALC-CAT-PAINTING-CEILING-EMULSION'] = paintTemplate(
  'CALC-CAT-PAINTING-CEILING-EMULSION',
  'Interior ceiling emulsion painting',
  'Ceiling emulsion paint requirement',
  'ceiling_paint_l',
);

templates['CALC-SVC-EXTERIOR-WEATHER-SHIELD-PAINTING'] = paintTemplate(
  'CALC-SVC-EXTERIOR-WEATHER-SHIELD-PAINTING',
  'Exterior / weather-shield painting',
  'Weather-shield coating requirement',
  'weather_shield_l',
);

templates['CALC-CAT-PAINTING-WOOD-DOORS'] = {
  calculatorCode: 'CALC-CAT-PAINTING-WOOD-DOORS',
  title: 'Wood, doors and joinery coating',
  technicalNote:
    'Wood/door coating starter. Primer and enamel coverage must be specific to the approved product and substrate. The area must represent the actual coated faces, including any agreed edge/reveal allowance. All consumption and labour inputs require technical evidence before operational approval.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Total coated wood/door surface area'),
    input('primer_coats', 'coat', { label: 'Wood primer coat count', min: 0, max: 20 }),
    input('primer_coverage_m2_per_litre', 'm²/L', { label: 'Approved wood primer coverage per litre per coat', min: 0.000001 }),
    input('enamel_coats', 'coat', { label: 'Enamel / topcoat count', min: 0, max: 20 }),
    input('enamel_coverage_m2_per_litre', 'm²/L', { label: 'Approved enamel coverage per litre per coat', min: 0.000001 }),
    input('wastage_pct', '%', { label: 'Combined coating wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved preparation and coating labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('wood_primer_l', 'Wood primer requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('primer_coats')), i('primer_coverage_m2_per_litre')), 'wastage_pct')),
    output('wood_enamel_l', 'Wood enamel / topcoat requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('enamel_coats')), i('enamel_coverage_m2_per_litre')), 'wastage_pct')),
    output('wood_coating_labour_hours', 'Wood/door coating labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a wood coating specification',
  sampleInputs: { measured_area_m2: 30, primer_coats: 1, primer_coverage_m2_per_litre: 12, enamel_coats: 2, enamel_coverage_m2_per_litre: 8, wastage_pct: 5, labour_hours_per_m2: 0.12 },
  sampleExpectedOutputs: { wood_primer_l: 2.625, wood_enamel_l: 7.875, wood_coating_labour_hours: 3.6 },
};

templates['CALC-CAT-PAINTING-METAL'] = {
  calculatorCode: 'CALC-CAT-PAINTING-METAL',
  title: 'Metal and steel protective coating',
  technicalNote:
    'Metal coating starter. Anti-corrosion primer, intermediate coats and finish enamel must be defined for the specified steel condition/exposure category. This starter models primer and finish only; add separate versions for multi-coat systems and fire/corrosion specifications.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Total coated metal surface area'),
    input('anti_corrosion_primer_coats', 'coat', { label: 'Anti-corrosion primer coat count', min: 0, max: 20 }),
    input('anti_corrosion_primer_coverage_m2_per_litre', 'm²/L', { label: 'Approved anti-corrosion primer coverage per litre per coat', min: 0.000001 }),
    input('protective_enamel_coats', 'coat', { label: 'Protective enamel coat count', min: 0, max: 20 }),
    input('protective_enamel_coverage_m2_per_litre', 'm²/L', { label: 'Approved protective enamel coverage per litre per coat', min: 0.000001 }),
    input('wastage_pct', '%', { label: 'Combined coating wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved surface preparation and coating labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('anti_corrosion_primer_l', 'Anti-corrosion primer requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('anti_corrosion_primer_coats')), i('anti_corrosion_primer_coverage_m2_per_litre')), 'wastage_pct')),
    output('protective_enamel_l', 'Protective enamel requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('protective_enamel_coats')), i('protective_enamel_coverage_m2_per_litre')), 'wastage_pct')),
    output('metal_coating_labour_hours', 'Metal coating labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not an anti-corrosion specification',
  sampleInputs: { measured_area_m2: 25, anti_corrosion_primer_coats: 1, anti_corrosion_primer_coverage_m2_per_litre: 10, protective_enamel_coats: 2, protective_enamel_coverage_m2_per_litre: 8, wastage_pct: 10, labour_hours_per_m2: 0.2 },
  sampleExpectedOutputs: { anti_corrosion_primer_l: 2.75, protective_enamel_l: 6.875, metal_coating_labour_hours: 5 },
};

templates['CALC-SVC-PATTERN-PAINTING-MURALS'] = {
  calculatorCode: 'CALC-SVC-PATTERN-PAINTING-MURALS',
  title: 'Pattern, geometric, stencil and mural finishing',
  technicalNote:
    'Decorative/pattern coating starter. Base coating coverage, decorative medium consumption, masking/tape usage and labour must be measured for the selected stencil/pattern/mural system. This is not a pattern layout or artwork-area take-off engine; use verified net feature areas and add a separate drawing/layout method where needed.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Net decorative surface area'),
    input('base_coats', 'coat', { label: 'Base paint coat count', min: 0, max: 20 }),
    input('base_coverage_m2_per_litre', 'm²/L', { label: 'Approved base paint coverage per litre per coat', min: 0.000001 }),
    input('base_wastage_pct', '%', { label: 'Base paint wastage percentage', min: 0, max: 100 }),
    input('decorative_medium_kg_per_m2', 'kg/m²', { label: 'Approved decorative medium consumption per square metre', min: 0 }),
    input('decorative_wastage_pct', '%', { label: 'Decorative medium wastage percentage', min: 0, max: 100 }),
    input('masking_tape_m_per_m2', 'm/m²', { label: 'Approved masking tape usage per square metre', min: 0 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved pattern/mural labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('pattern_base_paint_l', 'Pattern/mural base paint requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('base_coats')), i('base_coverage_m2_per_litre')), 'base_wastage_pct')),
    output('decorative_medium_kg', 'Decorative medium requirement', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('decorative_medium_kg_per_m2')), 'decorative_wastage_pct')),
    output('masking_tape_m', 'Masking tape allowance', 'consumable', 'm',
      mul(i('measured_area_m2'), i('masking_tape_m_per_m2'))),
    output('pattern_mural_labour_hours', 'Pattern/mural labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a decorative product specification',
  sampleInputs: { measured_area_m2: 20, base_coats: 2, base_coverage_m2_per_litre: 10, base_wastage_pct: 5, decorative_medium_kg_per_m2: 0.18, decorative_wastage_pct: 10, masking_tape_m_per_m2: 0.8, labour_hours_per_m2: 0.25 },
  sampleExpectedOutputs: { pattern_base_paint_l: 4.2, decorative_medium_kg: 3.96, masking_tape_m: 16, pattern_mural_labour_hours: 5 },
};

const decorativeTemplate = (calculatorCode: string, title: string): CalculatorStarterTemplate => ({
  calculatorCode,
  title,
  technicalNote:
    'Decorative finish starter for product-specific systems such as marble effect, Travertino, Savanna, Royal Palace and Velvet/Velveto. Each manufacturer system can have different primer, basecoat and texture consumption. Enter the approved system-specific consumption and source evidence; do not reuse another product system rate.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Net decorative finish area'),
    input('primer_coats', 'coat', { label: 'System primer coat count', min: 0, max: 20 }),
    input('primer_coverage_m2_per_litre', 'm²/L', { label: 'Approved system primer coverage per litre per coat', min: 0.000001 }),
    input('primer_wastage_pct', '%', { label: 'Primer wastage percentage', min: 0, max: 100 }),
    input('decorative_material_kg_per_m2', 'kg/m²', { label: 'Approved decorative material consumption per square metre', min: 0 }),
    input('decorative_wastage_pct', '%', { label: 'Decorative material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved specialist labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('system_primer_l', 'Decorative system primer requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('primer_coats')), i('primer_coverage_m2_per_litre')), 'primer_wastage_pct')),
    output('decorative_system_material_kg', 'Decorative system material requirement', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('decorative_material_kg_per_m2')), 'decorative_wastage_pct')),
    output('decorative_system_labour_hours', 'Specialist decorative finish labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a brand/product rate',
  sampleInputs: { measured_area_m2: 15, primer_coats: 1, primer_coverage_m2_per_litre: 12, primer_wastage_pct: 5, decorative_material_kg_per_m2: 1.2, decorative_wastage_pct: 10, labour_hours_per_m2: 0.3 },
  sampleExpectedOutputs: { system_primer_l: 1.3125, decorative_system_material_kg: 19.8, decorative_system_labour_hours: 4.5 },
});

for (const [code, name] of [
  ['CALC-SVC-MARBLE-EFFECT', 'Marble effect'],
  ['CALC-SVC-TRAVERTINO', 'Travertino'],
  ['CALC-SVC-SAVANNA', 'Savanna'],
  ['CALC-SVC-ROYAL-PALACE', 'Royal Palace'],
  ['CALC-SVC-VELVET-VELVETO', 'Velvet / Velveto'],
]) templates[code] = decorativeTemplate(code, name);

templates['CALC-SVC-WALL-SCREEDING-PUTTY'] = {
  calculatorCode: 'CALC-SVC-WALL-SCREEDING-PUTTY',
  title: 'Wall screeding and putty preparation',
  technicalNote:
    'Surface preparation starter. Putty consumption is entered as kg per square metre per millimetre and multiplied by the specified average application thickness. Confirm substrate condition, number of applications, product coverage and sanding/curing method before operational approval.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Net wall preparation area'),
    input('average_putty_thickness_mm', 'mm', { label: 'Approved average putty application thickness', min: 0 }),
    input('putty_kg_per_m2_per_mm', 'kg/m²/mm', { label: 'Product-specific putty consumption per square metre per millimetre', min: 0 }),
    input('putty_wastage_pct', '%', { label: 'Putty wastage percentage', min: 0, max: 100 }),
    input('primer_coats', 'coat', { label: 'Primer coat count', min: 0, max: 20 }),
    input('primer_coverage_m2_per_litre', 'm²/L', { label: 'Approved primer coverage per litre per coat', min: 0.000001 }),
    input('primer_wastage_pct', '%', { label: 'Primer wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved preparation labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('wall_putty_kg', 'Wall putty requirement', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('average_putty_thickness_mm'), i('putty_kg_per_m2_per_mm')), 'putty_wastage_pct')),
    output('wall_primer_l', 'Preparation primer requirement', 'material', 'L',
      withWaste(div(mul(i('measured_area_m2'), i('primer_coats')), i('primer_coverage_m2_per_litre')), 'primer_wastage_pct')),
    output('wall_preparation_labour_hours', 'Wall preparation labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a putty product rate',
  sampleInputs: { measured_area_m2: 50, average_putty_thickness_mm: 2.5, putty_kg_per_m2_per_mm: 1.1, putty_wastage_pct: 10, primer_coats: 1, primer_coverage_m2_per_litre: 12, primer_wastage_pct: 5, labour_hours_per_m2: 0.12 },
  sampleExpectedOutputs: { wall_putty_kg: 151.25, wall_primer_l: 4.375, wall_preparation_labour_hours: 6 },
};

templates['CALC-CAT-POP-CEILINGS'] = {
  calculatorCode: 'CALC-CAT-POP-CEILINGS',
  title: 'Plain POP ceiling system',
  technicalNote:
    'Plain POP ceiling starter. Powder/plaster consumption, mesh, channel/furring layout, hanger density, screw fixing and labour productivity are inputs from the approved installation system and ceiling design. The template does not infer framing spacing or manufacturer coverage.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Ceiling plan area'),
    input('pop_powder_kg_per_m2', 'kg/m²', { label: 'Approved POP powder consumption per square metre', min: 0 }),
    input('mesh_tape_m_per_m2', 'm/m²', { label: 'Approved joint/mesh tape usage per square metre', min: 0 }),
    input('main_channel_m_per_m2', 'm/m²', { label: 'Designed main channel length per square metre', min: 0 }),
    input('furring_channel_m_per_m2', 'm/m²', { label: 'Designed furring channel length per square metre', min: 0 }),
    input('hanger_count_per_m2', 'pcs/m²', { label: 'Designed hanger quantity per square metre', min: 0 }),
    input('screw_count_per_m2', 'pcs/m²', { label: 'Approved screw/fixing quantity per square metre', min: 0 }),
    input('wastage_pct', '%', { label: 'Material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved installation labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('pop_powder_kg', 'POP powder / plaster', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('pop_powder_kg_per_m2')), 'wastage_pct')),
    output('mesh_tape_m', 'Joint / mesh tape', 'accessory', 'm',
      withWaste(mul(i('measured_area_m2'), i('mesh_tape_m_per_m2')), 'wastage_pct')),
    output('main_channel_m', 'Main ceiling channel', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('main_channel_m_per_m2')), 'wastage_pct')),
    output('furring_channel_m', 'Furring channel', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('furring_channel_m_per_m2')), 'wastage_pct')),
    output('hanger_count', 'Ceiling hanger count', 'accessory', 'pcs',
      ceilStable(withWaste(mul(i('measured_area_m2'), i('hanger_count_per_m2')), 'wastage_pct'))),
    output('screw_count', 'Ceiling screw / fixing count', 'consumable', 'pcs',
      ceilStable(withWaste(mul(i('measured_area_m2'), i('screw_count_per_m2')), 'wastage_pct'))),
    output('pop_ceiling_labour_hours', 'POP ceiling installation labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a POP specification',
  sampleInputs: { measured_area_m2: 100, pop_powder_kg_per_m2: 8, mesh_tape_m_per_m2: 0.8, main_channel_m_per_m2: 0.7, furring_channel_m_per_m2: 0.9, hanger_count_per_m2: 0.8, screw_count_per_m2: 10, wastage_pct: 10, labour_hours_per_m2: 0.18 },
  sampleExpectedOutputs: { pop_powder_kg: 880, mesh_tape_m: 88, main_channel_m: 77, furring_channel_m: 99, hanger_count: 88, screw_count: 1100, pop_ceiling_labour_hours: 18 },
};

templates['CALC-CAT-POP-CEILINGS-FEATURE'] = {
  calculatorCode: 'CALC-CAT-POP-CEILINGS-FEATURE',
  title: 'POP feature, stepped ceiling and bulkhead',
  technicalNote:
    'Feature ceiling starter. Enter the measured feature-edge length separately from the plan area. Edge framing, board strips and finishing consumption must come from the approved detail/design. This starter supports quantity factors; it does not replace drawing geometry, corner/junction detailing or a cutting schedule.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Ceiling plan area'),
    input('feature_edge_length_m', 'm', { label: 'Measured feature/bulkhead edge length', min: 0 }),
    input('pop_powder_kg_per_m2', 'kg/m²', { label: 'Approved POP powder consumption per square metre', min: 0 }),
    input('extra_channel_m_per_edge_m', 'm/m', { label: 'Designed additional channel length per feature-edge metre', min: 0 }),
    input('feature_board_m2_per_edge_m', 'm²/m', { label: 'Designed board/strip area per feature-edge metre', min: 0 }),
    input('joint_compound_kg_per_edge_m', 'kg/m', { label: 'Approved joint compound consumption per feature-edge metre', min: 0 }),
    input('wastage_pct', '%', { label: 'Material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Base ceiling labour hours per square metre', min: 0 }),
    input('feature_labour_hours_per_m', 'h/m', { label: 'Additional feature-detail labour hours per edge metre', min: 0 }),
  ],
  outputs: [
    output('feature_ceiling_pop_powder_kg', 'POP powder / plaster', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('pop_powder_kg_per_m2')), 'wastage_pct')),
    output('feature_extra_channel_m', 'Additional feature channel', 'material', 'm',
      withWaste(mul(i('feature_edge_length_m'), i('extra_channel_m_per_edge_m')), 'wastage_pct')),
    output('feature_board_area_m2', 'Feature board / strip area', 'material', 'm²',
      withWaste(mul(i('feature_edge_length_m'), i('feature_board_m2_per_edge_m')), 'wastage_pct')),
    output('feature_joint_compound_kg', 'Feature joint compound', 'material', 'kg',
      withWaste(mul(i('feature_edge_length_m'), i('joint_compound_kg_per_edge_m')), 'wastage_pct')),
    output('feature_ceiling_labour_hours', 'Feature ceiling installation labour', 'labour', 'h',
      add(mul(i('measured_area_m2'), i('labour_hours_per_m2')), mul(i('feature_edge_length_m'), i('feature_labour_hours_per_m')))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a ceiling detail standard',
  sampleInputs: { measured_area_m2: 60, feature_edge_length_m: 12, pop_powder_kg_per_m2: 8, extra_channel_m_per_edge_m: 0.5, feature_board_m2_per_edge_m: 0.25, joint_compound_kg_per_edge_m: 0.4, wastage_pct: 10, labour_hours_per_m2: 0.2, feature_labour_hours_per_m: 0.3 },
  sampleExpectedOutputs: { feature_ceiling_pop_powder_kg: 528, feature_extra_channel_m: 6.6, feature_board_area_m2: 3.3, feature_joint_compound_kg: 5.28, feature_ceiling_labour_hours: 15.6 },
};

templates['CALC-CAT-POP-CEILINGS-CORNICE'] = {
  calculatorCode: 'CALC-CAT-POP-CEILINGS-CORNICE',
  title: 'POP cornice and perimeter moulding',
  technicalNote:
    'Linear cornice starter. Use a linear-metre measurement. Piece length, adhesive consumption, cutting/waste allowance and installation productivity must be taken from the selected cornice/product and installation method.',
  inputSchema: [
    measured('measured_length_m', 'm', 'Measured cornice / moulding length'),
    input('cornice_piece_length_m', 'm/piece', { label: 'Actual stock piece length', min: 0.000001 }),
    input('adhesive_kg_per_m', 'kg/m', { label: 'Approved adhesive consumption per linear metre', min: 0 }),
    input('wastage_pct', '%', { label: 'Cutting and material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m', 'h/m', { label: 'Approved installation labour hours per linear metre', min: 0 }),
  ],
  outputs: [
    output('cornice_piece_count', 'POP cornice / moulding pieces', 'material', 'pcs',
      ceilStable(withWaste(div(i('measured_length_m'), i('cornice_piece_length_m')), 'wastage_pct'))),
    output('cornice_adhesive_kg', 'Cornice adhesive', 'consumable', 'kg',
      withWaste(mul(i('measured_length_m'), i('adhesive_kg_per_m')), 'wastage_pct')),
    output('cornice_installation_labour_hours', 'Cornice installation labour', 'labour', 'h',
      mul(i('measured_length_m'), i('labour_hours_per_m'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a stock-piece specification',
  sampleInputs: { measured_length_m: 50, cornice_piece_length_m: 2.5, adhesive_kg_per_m: 0.08, wastage_pct: 8, labour_hours_per_m: 0.05 },
  sampleExpectedOutputs: { cornice_piece_count: 22, cornice_adhesive_kg: 4.32, cornice_installation_labour_hours: 2.5 },
};

templates['CALC-CAT-POP-CEILINGS-GYPSUM-BOARD'] = {
  calculatorCode: 'CALC-CAT-POP-CEILINGS-GYPSUM-BOARD',
  title: 'Gypsum board ceiling system',
  technicalNote:
    'Gypsum board ceiling starter. Board format, support/channel layout, furring spacing, screw pattern, joint treatment, insulation and labour are controlled by the approved board system and ceiling detail. No sheet dimensions or framing spacings are assumed.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Ceiling plan area'),
    input('board_area_m2_per_sheet', 'm²/sheet', { label: 'Actual board face area per sheet', min: 0.000001 }),
    input('board_side_count', 'side', { label: 'Number of board faces represented by the measured area', min: 1, max: 1 }),
    input('main_channel_m_per_m2', 'm/m²', { label: 'Designed main channel length per square metre', min: 0 }),
    input('furring_channel_m_per_m2', 'm/m²', { label: 'Designed furring channel length per square metre', min: 0 }),
    input('screw_count_per_m2', 'pcs/m²', { label: 'Approved screw quantity per square metre', min: 0 }),
    input('joint_tape_m_per_m2', 'm/m²', { label: 'Approved joint tape usage per square metre', min: 0 }),
    input('joint_compound_kg_per_m2', 'kg/m²', { label: 'Approved joint compound usage per square metre', min: 0 }),
    input('insulation_m2_per_m2', 'm²/m²', { label: 'Insulation coverage per square metre; use zero when not specified', min: 0 }),
    input('wastage_pct', '%', { label: 'Material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved board ceiling labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('gypsum_board_sheets', 'Gypsum board sheets', 'material', 'sheets',
      ceilStable(withWaste(div(mul(i('measured_area_m2'), i('board_side_count')), i('board_area_m2_per_sheet')), 'wastage_pct'))),
    output('gypsum_main_channel_m', 'Main ceiling channel', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('main_channel_m_per_m2')), 'wastage_pct')),
    output('gypsum_furring_channel_m', 'Furring channel', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('furring_channel_m_per_m2')), 'wastage_pct')),
    output('gypsum_screw_count', 'Gypsum board screws', 'consumable', 'pcs',
      ceilStable(withWaste(mul(i('measured_area_m2'), i('screw_count_per_m2')), 'wastage_pct'))),
    output('gypsum_joint_tape_m', 'Joint tape', 'accessory', 'm',
      withWaste(mul(i('measured_area_m2'), i('joint_tape_m_per_m2')), 'wastage_pct')),
    output('gypsum_joint_compound_kg', 'Joint compound', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('joint_compound_kg_per_m2')), 'wastage_pct')),
    output('gypsum_insulation_m2', 'Ceiling insulation area', 'material', 'm²',
      withWaste(mul(i('measured_area_m2'), i('insulation_m2_per_m2')), 'wastage_pct')),
    output('gypsum_ceiling_labour_hours', 'Gypsum ceiling installation labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a board system specification',
  sampleInputs: { measured_area_m2: 80, board_area_m2_per_sheet: 2.88, board_side_count: 1, main_channel_m_per_m2: 0.85, furring_channel_m_per_m2: 0.95, screw_count_per_m2: 20, joint_tape_m_per_m2: 1.2, joint_compound_kg_per_m2: 0.3, insulation_m2_per_m2: 0.8, wastage_pct: 10, labour_hours_per_m2: 0.3 },
  sampleExpectedOutputs: { gypsum_board_sheets: 31, gypsum_main_channel_m: 74.8, gypsum_furring_channel_m: 83.6, gypsum_screw_count: 1760, gypsum_joint_tape_m: 105.6, gypsum_joint_compound_kg: 26.4, gypsum_insulation_m2: 70.4, gypsum_ceiling_labour_hours: 24 },
};

templates['CALC-SVC-DRYWALL-GYPSUM-PARTITIONS'] = {
  calculatorCode: 'CALC-SVC-DRYWALL-GYPSUM-PARTITIONS',
  title: 'Drywall / gypsum partition system',
  technicalNote:
    'Drywall partition starter. Confirm whether the measured area is one partition face or total board face area; set board_side_count accordingly. Board size, stud/track layout, fixing pattern, insulation, jointing and labour must match the approved wall detail/system.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Partition area measured on one reference face'),
    input('board_area_m2_per_sheet', 'm²/sheet', { label: 'Actual board face area per sheet', min: 0.000001 }),
    input('board_side_count', 'side', { label: 'Board faces per measured reference area', min: 1, max: 2 }),
    input('stud_channel_m_per_m2', 'm/m²', { label: 'Designed stud/channel length per square metre', min: 0 }),
    input('track_channel_m_per_m2', 'm/m²', { label: 'Designed head/base track length per square metre', min: 0 }),
    input('screw_count_per_m2', 'pcs/m²', { label: 'Approved fixing quantity per square metre of reference area', min: 0 }),
    input('joint_tape_m_per_m2', 'm/m²', { label: 'Approved joint tape usage per square metre', min: 0 }),
    input('joint_compound_kg_per_m2', 'kg/m²', { label: 'Approved joint compound usage per square metre', min: 0 }),
    input('insulation_m2_per_m2', 'm²/m²', { label: 'Insulation coverage per square metre; use zero when not specified', min: 0 }),
    input('wastage_pct', '%', { label: 'Material wastage percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved partition installation labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('partition_board_sheets', 'Gypsum board sheets', 'material', 'sheets',
      ceilStable(withWaste(div(mul(i('measured_area_m2'), i('board_side_count')), i('board_area_m2_per_sheet')), 'wastage_pct'))),
    output('partition_stud_channel_m', 'Partition stud/channel', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('stud_channel_m_per_m2')), 'wastage_pct')),
    output('partition_track_channel_m', 'Head/base track', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('track_channel_m_per_m2')), 'wastage_pct')),
    output('partition_screw_count', 'Partition fixings', 'consumable', 'pcs',
      ceilStable(withWaste(mul(i('measured_area_m2'), i('board_side_count'), i('screw_count_per_m2')), 'wastage_pct'))),
    output('partition_joint_tape_m', 'Joint tape', 'accessory', 'm',
      withWaste(mul(i('measured_area_m2'), i('board_side_count'), i('joint_tape_m_per_m2')), 'wastage_pct')),
    output('partition_joint_compound_kg', 'Joint compound', 'material', 'kg',
      withWaste(mul(i('measured_area_m2'), i('board_side_count'), i('joint_compound_kg_per_m2')), 'wastage_pct')),
    output('partition_insulation_m2', 'Partition insulation area', 'material', 'm²',
      withWaste(mul(i('measured_area_m2'), i('insulation_m2_per_m2')), 'wastage_pct')),
    output('partition_installation_labour_hours', 'Partition installation labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a partition system specification',
  sampleInputs: { measured_area_m2: 80, board_area_m2_per_sheet: 2.88, board_side_count: 2, stud_channel_m_per_m2: 1.6, track_channel_m_per_m2: 0.7, screw_count_per_m2: 25, joint_tape_m_per_m2: 1.2, joint_compound_kg_per_m2: 0.35, insulation_m2_per_m2: 0.5, wastage_pct: 10, labour_hours_per_m2: 0.35 },
  sampleExpectedOutputs: { partition_board_sheets: 62, partition_stud_channel_m: 140.8, partition_track_channel_m: 61.6, partition_screw_count: 4400, partition_joint_tape_m: 211.2, partition_joint_compound_kg: 61.6, partition_insulation_m2: 44, partition_installation_labour_hours: 28 },
};

templates['CALC-SVC-SUSPENDED-GRID-TILE-CEILING'] = {
  calculatorCode: 'CALC-SVC-SUSPENDED-GRID-TILE-CEILING',
  title: 'Suspended grid and tile ceiling system',
  technicalNote:
    'Suspended-grid ceiling starter. Tile dimensions, runner/tee layout, perimeter angle, hanger spacing, waste and labour must be entered from the selected manufacturer system and reflected ceiling plan. Perimeter length is an explicit site/drawing input and is not inferred from area.',
  inputSchema: [
    measured('measured_area_m2', 'm²', 'Ceiling plan area'),
    input('tile_face_area_m2_per_piece', 'm²/piece', { label: 'Actual ceiling tile face area per piece', min: 0.000001 }),
    input('tile_wastage_pct', '%', { label: 'Tile cutting/breakage wastage percentage', min: 0, max: 100 }),
    input('main_runner_m_per_m2', 'm/m²', { label: 'Designed main runner length per square metre', min: 0 }),
    input('cross_tee_m_per_m2', 'm/m²', { label: 'Designed cross tee length per square metre', min: 0 }),
    input('grid_component_wastage_pct', '%', { label: 'Runner, tee and hanger wastage percentage', min: 0, max: 100 }),
    input('hanger_count_per_m2', 'pcs/m²', { label: 'Designed hanger quantity per square metre', min: 0 }),
    input('perimeter_length_m', 'm', { label: 'Measured ceiling perimeter length' , min: 0 }),
    input('perimeter_wastage_pct', '%', { label: 'Perimeter angle cutting/waste percentage', min: 0, max: 100 }),
    input('labour_hours_per_m2', 'h/m²', { label: 'Approved grid/tile installation labour hours per square metre', min: 0 }),
  ],
  outputs: [
    output('suspended_ceiling_tile_count', 'Ceiling tiles', 'material', 'pcs',
      ceilStable(withWaste(div(i('measured_area_m2'), i('tile_face_area_m2_per_piece')), 'tile_wastage_pct')),
    ),
    output('suspended_main_runner_m', 'Main runner', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('main_runner_m_per_m2')), 'grid_component_wastage_pct')),
    output('suspended_cross_tee_m', 'Cross tee', 'material', 'm',
      withWaste(mul(i('measured_area_m2'), i('cross_tee_m_per_m2')), 'grid_component_wastage_pct')),
    output('suspended_hanger_count', 'Suspended ceiling hangers', 'accessory', 'pcs',
      ceilStable(withWaste(mul(i('measured_area_m2'), i('hanger_count_per_m2')), 'grid_component_wastage_pct'))),
    output('suspended_wall_angle_m', 'Perimeter wall angle', 'material', 'm',
      withWaste(i('perimeter_length_m'), 'perimeter_wastage_pct')),
    output('suspended_grid_labour_hours', 'Grid/tile ceiling installation labour', 'labour', 'h',
      mul(i('measured_area_m2'), i('labour_hours_per_m2'))),
  ],
  sampleName: 'Illustrative arithmetic fixture — not a manufacturer ceiling layout',
  sampleInputs: { measured_area_m2: 120, tile_face_area_m2_per_piece: 0.36, tile_wastage_pct: 5, main_runner_m_per_m2: 0.84, cross_tee_m_per_m2: 2.4, grid_component_wastage_pct: 5, hanger_count_per_m2: 0.7, perimeter_length_m: 44, perimeter_wastage_pct: 5, labour_hours_per_m2: 0.22 },
  sampleExpectedOutputs: { suspended_ceiling_tile_count: 350, suspended_main_runner_m: 105.84, suspended_cross_tee_m: 302.4, suspended_hanger_count: 89, suspended_wall_angle_m: 46.2, suspended_grid_labour_hours: 26.4 },
};

// A consistent production gate is attached to every starter regardless of its service-specific note.
// Starter values are not company standards; publication always requires verified evidence and approval.
for (const template of Object.values(templates)) {
  template.technicalNote += ' Production use remains blocked until product/system source evidence is recorded, full-output sandbox tests pass, and an authorised Davejoe technical approver has approved the version.';
}

export function getCalculatorStarterTemplate(calculatorCode?: string | null): CalculatorStarterTemplate | null {
  if (!calculatorCode) return null;
  return templates[calculatorCode] || null;
}

export function listCalculatorStarterTemplates() {
  return Object.values(templates).map(({ calculatorCode, title, technicalNote }) => ({
    calculatorCode,
    title,
    technicalNote,
  }));
}
