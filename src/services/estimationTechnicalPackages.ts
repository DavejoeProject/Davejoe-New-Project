import { evaluateFormula, type FormulaInputs, type FormulaNode } from './estimationFormulaEngine';

export type TechnicalSourceClass = 'ceo' | 'manufacturer' | 'site_trial' | 'assumption' | 'prototype' | 'mixed';
export type TechnicalValidationStatus = 'pending_validation' | 'validated' | 'rejected' | 'superseded';
export type TechnicalServiceSchema = {
  id:string; name:string; category:string; base:string; fields:Array<{key:string;label:string;value:number;type:'number';required:true;min:0}>;
  rows:Array<any>; area:string; areaAst:FormulaNode; note:string; unit:string; checks:Array<{expression:string;message:string;ast:FormulaNode}>;
  version:number; packageCode:string; technicalStatus:string; commercialUseAllowed:false; sourceClass:TechnicalSourceClass;
};

const MANIFEST_GZIP_BASE64 = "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";
const PACKAGE_METADATA = [
 {code:"PAINT-01",revision:"R3",displayVersion:"PAINT-01-r3-draft",issuedOn:"2026-12-13",status:"pending_validation",sourceClass:"mixed",summary:"Regular masonry painting, surface preparation, wall defects, screeding and actual site-trial procedure.",serviceIds:["screed3","pattern"],technicalRules:{ceoStated:{emulsionCoverageM2PerLitrePerCoat:8,satinCoverageM2PerLitrePerCoatRange:[10,12],satinPlanningDefault:10,primerCoatsNormally:1,primerCoatsStainBlockOrUndercoatMayBe:2,topcoatCoatsRange:[2,3],screedingProductivityM2PerWorkerDayNormal:[50,60],screedingProductivityM2PerWorkerDayFavourable:[80,100]},notFixedStandards:["Filler consumption","Sandpaper coverage","Masking tape","Other preparation consumables","Waste allowances","Prices","Painting productivity outside the stated screeding benchmark"],screedMethods:{siteMix:{paintLitresPerBatch:40,plasterBagsPerBatch:1,adhesiveKgPerBatchRange:[2,3],reportedYieldM2ForFullBuildTwoCoatBaseline:60,status:"CEO-stated practice; exact product SKUs, plaster bag net mass, batch yield and compatibility require field validation"},readyMadePutty:{reportedYieldM2Per20LPackForFullBuildTwoCoatBaseline:20,status:"CEO-stated practice; exact product identity, pack, thickness and field yield require validation"},coatRule:"Full-build yield already represents selected 2- or 3-coat system; do not multiply by coats again. Three-coat yield pending measurement.",ancillaries:"No presumed cement or bonding agent; add only when specified. Sanding is separate measured activity. Standalone screeding excludes primer unless explicitly scoped."},decisionRoutes:["New plaster direct paint","New plaster + screed then paint","Previously screeded unpainted","Previously painted sound","Previously painted poor or uneven","Damp or damaged specialist investigation"],hardHolds:["Active moisture or leaks","Mould/biological growth","Moving cracks","Unsafe or debonded plaster/screed","Unknown substrate compatibility"],siteTrialRule:"Record exact SKU/lot, mix, pack, accepted area, thickness, net used, waste, returns, application/helper/sanding hours and QC. Require at least three comparable accepted trials before pooling. Never auto-change standards."}},
 {code:"FX-02",revision:"R2",displayVersion:"FX-02-R2",issuedOn:"2026-12-14",status:"pending_validation",sourceClass:"mixed",summary:"Decorative finishes, specialist effect methods, product systems and validation notes.",serviceIds:["marblefx","travertino","savanna","royal","velvet","pattern"],technicalRules:{ceoStated:{travertinoCoverageM2Per20LRange:[10,15],travertinoPlanningDefaultM2Per20L:10,velvetThreePackCoverageM2Range:[12,15],velvetPackUnitUnresolved:true,referencePasses:2,preferredWastePercent:10},rules:["Do not merge litre and kilogram velvet scenarios until the exact pack identity/density is resolved.","Savannah has a light coat, heavy coat and patterning while workable; dry/cure; optional sanding only if product TDS allows; optional separate Velvet/Chess finish.","Royal Palace uses matching matt base and a separate decorative pass.","Waste above 10% requires documented reason and Management approval."],researchRule:"Manufacturer references are candidates only. Confirm exact local SKU, availability, density/unit, coat basis, productivity and product data sheet before validation.",trialRule:"At least three comparable accepted trials per exact product/SKU/build before pooling."}},
 {code:"CE-03",revision:"R1",displayVersion:"CE-03-R1",issuedOn:"2026-12-16",status:"pending_validation",sourceClass:"mixed",summary:"Gypsum ceilings, non-load-bearing drywall partitions and exposed 600x600 T-grid ceilings.",serviceIds:["drywall3","suspended3"],technicalRules:{ceoStated:{traditionalCastPop:"inactive; retain historical records",popWallScreeding:"remains active under PAINT-01"},referenceSpacing:{status:"manufacturer/system reference only; confirm selected product system, substrate, loads, anchors, fire/acoustic/moisture requirements and local installation validation",examples:["MF 1200/450; hanger 1200/600","Drywall framing 230mm max with 150mm end/perimeter example","Partition 600/300 example","T-grid main members 1200 example"]},acceptanceExamples:{flatCeiling6x5With14mFasciaAt0_3:34.2,partition10x3GrossAreaM2:30,boardAreaOneLayerEachSideM2:60,balanced6x5GridCells:90},hardHold:"If system, substrate, anchor, loading, fire, acoustic or moisture performance is unknown, technical hold is mandatory."}}
];
const CUSTOM_SERVICE = {code:"CUSTOM-SERVICE-R1",status:"configuration_contract_pending_productisation",oneOffPath:"Create a project-specific held draft estimate line with scope, inputs, material rows/formulas, labour, equipment, method, QC, evidence and location. Must not create or publish a reusable service automatically.",reusablePath:"Clone or create a reusable versioned service schema; define input schema, area formula, material rows, units, pack sizes, wastage, productivity, trade, rates, tools/equipment, safety/QC checks and evidence; run tests; require Technical validation then separate Management approval/publication.",expressionPolicy:"Bounded arithmetic/decision expression language parsed to a safe AST. Never eval JavaScript or execute user-supplied source."};
const FUTURE_SERVICE_FAMILIES = [
 {family:"Furniture, workshop and woodwork",status:"technical_package_pending",scope:"Furniture carcass/component schedules, hardware, grain/edge direction, sheet/linear stock, kerf, trim, nesting, offcut reuse, workshop labour and installation."},
 {family:"Upholstery",status:"technical_package_pending",scope:"Fabric direction/pattern, seams, foam density/thickness, wrapping, webbing, staples, frame/backing and assembly productivity."},
 {family:"Flooring",status:"technical_package_pending",scope:"Epoxy/3D epoxy, stamped concrete, tiling, SPC, vinyl plank/tile, sheet vinyl and laminate; substrate/build-up, manufacturer systems and site trials."},
 {family:"Wall coverings and cladding",status:"technical_package_pending",scope:"Wallpaper drops/pattern repeat, UV/PVC marble, WPC, MDF/HDF, 3D panels, stone/porcelain/marble slab and ACP."},
 {family:"Doors, joinery and specialist services",status:"technical_package_pending",scope:"Doors, joinery and further site-specific services."},
 {family:"Remaining painting subservices",status:"technical_package_pending",scope:"Wood, metal, pattern/geometric, mural, stencil and substrate-specific exterior requirements."}
];
const GLOBAL_RELEASE_RULES = [
 "Every imported schema is a draft pending validation; default values are prototype inputs, not approved technical standards.",
 "Source classes distinguish CEO input, manufacturer documentation, site trial, assumption, prototype and mixed-source packages.",
 "Separate technical validation by an authorised Technical Officer from Management commercial approval and publication.",
 "No use in a commercial quotation until the applicable service, material/product, method, formula, evidence and version are approved.",
 "Do not infer zero from missing or unverified quantities; missing requirements create a hold.",
 "Approved versions and historical estimate snapshots are immutable. Changes create new versions.",
 "Material consolidation is project-wide only for exact same SKU, unit, pack size, brand/colour/batch identity. Pack rounding happens after consolidation and verified stock allocation.",
 "Davejoe Interiors and Rehab Global Resources Ltd are separate legal entities; factory production costs/stock are not site estimate inventory."
];
let cachedRegistry: Promise<any> | undefined;

async function readManifest(): Promise<any> {
  if (!cachedRegistry) cachedRegistry = (async () => {
    if (typeof DecompressionStream === 'undefined') throw new Error('This browser does not support secure gzip decompression for the embedded technical package.');
    const bytes = Uint8Array.from(atob(MANIFEST_GZIP_BASE64), (char) => char.charCodeAt(0));
    const blob = new Blob([bytes.buffer as ArrayBuffer]);
    const stream = blob.stream().pipeThrough(new DecompressionStream('gzip'));
    const json = await new Response(stream).text();
    return JSON.parse(json);
  })();
  return cachedRegistry;
}

type Token={type:'number'|'identifier'|'operator'|'leftParen'|'rightParen'|'comma';value:string};
function tokenise(source:string):Token[]{
  const tokens:Token[]=[]; let i=0;
  while(i<source.length){
    const rest=source.slice(i); const ws=rest.match(/^\s+/);
    if(ws){i+=ws[0].length;continue;}
    const n=rest.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/);
    if(n){tokens.push({type:'number',value:n[0]});i+=n[0].length;continue;}
    const id=rest.match(/^[A-Za-z_][A-Za-z0-9_]*/);
    if(id){tokens.push({type:'identifier',value:id[0]});i+=id[0].length;continue;}
    const ch=source[i];
    if('+-*/'.includes(ch))tokens.push({type:'operator',value:ch});
    else if(ch==='(')tokens.push({type:'leftParen',value:ch});
    else if(ch===')')tokens.push({type:'rightParen',value:ch});
    else if(ch===',')tokens.push({type:'comma',value:ch});
    else throw new Error(`Unsupported character "${ch}" in technical expression.`);
    i++;
  }
  return tokens;
}
class Parser{
  private i=0; constructor(private tokens:Token[]){}
  private peek(){return this.tokens[this.i];}
  private take(){const t=this.peek();if(!t)throw new Error('Unexpected end of technical expression.');this.i++;return t;}
  private expect(type:Token['type']){const t=this.take();if(t.type!==type)throw new Error('Malformed technical expression.');}
  parse():FormulaNode{if(!this.tokens.length)throw new Error('Technical expression cannot be empty.');const n=this.add();if(this.peek())throw new Error('Unexpected trailing token in technical expression.');return n;}
  private add():FormulaNode{let n=this.mul();while(this.peek()?.type==='operator'&&['+','-'].includes(this.peek()!.value)){const op=this.take().value;n={op:op==='+'?'add':'subtract',args:[n,this.mul()]};}return n;}
  private mul():FormulaNode{let n=this.unary();while(this.peek()?.type==='operator'&&['*','/'].includes(this.peek()!.value)){const op=this.take().value;n={op:op==='*'?'multiply':'divide',args:[n,this.unary()]};}return n;}
  private unary():FormulaNode{if(this.peek()?.type==='operator'&&this.peek()?.value==='+'){this.take();return this.unary();}if(this.peek()?.type==='operator'&&this.peek()?.value==='-'){this.take();return{op:'subtract',args:[{op:'const',value:0},this.unary()]};}return this.primary();}
  private primary():FormulaNode{
    const t=this.take();
    if(t.type==='number'){const v=Number(t.value);if(!Number.isFinite(v))throw new Error('Non-finite technical constant.');return{op:'const',value:v};}
    if(t.type==='leftParen'){const n=this.add();this.expect('rightParen');return n;}
    if(t.type==='identifier'){
      if(this.peek()?.type!=='leftParen')return{op:'input',key:t.value};
      this.take();const args:FormulaNode[]=[];
      if(this.peek()?.type!=='rightParen'){while(true){args.push(this.add());if(this.peek()?.type!=='comma')break;this.take();}}
      this.expect('rightParen');
      if(['ceil','floor','abs'].includes(t.value)){if(args.length!==1)throw new Error(t.value+'() requires one argument.');return{op:t.value as 'ceil'|'floor'|'abs',arg:args[0]};}
      if(t.value==='min'||t.value==='max'){if(!args.length)throw new Error(t.value+'() requires arguments.');return{op:t.value,args};}
      if(t.value==='round'){if(args.length<1||args.length>2)throw new Error('round() takes one or two arguments.');if(args[1]){if(args[1].op!=='const'||typeof args[1].value!=='number'||!Number.isInteger(args[1].value))throw new Error('round() precision must be a literal integer.');return{op:'round',arg:args[0],precision:args[1].value};}return{op:'round',arg:args[0]};}
      if(t.value==='ifzero'){if(args.length!==3)throw new Error('ifzero() takes value, when-zero and when-nonzero.');return{op:'if',condition:{op:'eq',left:args[0],right:{op:'const',value:0}},then:args[1],else:args[2]};}
      throw new Error('Unsupported technical function: '+t.value);
    }
    throw new Error('Malformed technical expression.');
  }
}
export function parseTechnicalExpression(source:string):FormulaNode{return new Parser(tokenise(source)).parse();}
function splitBoolean(source:string,op:'||'|'&&'){
  const out:string[]=[];let depth=0,start=0;
  for(let i=0;i<source.length;i++){if(source[i]==='(')depth++;if(source[i]===')')depth--;if(depth===0&&source.slice(i,i+op.length)===op){out.push(source.slice(start,i).trim());start=i+op.length;i+=op.length-1;}}
  if(!out.length)return[source.trim()];out.push(source.slice(start).trim());return out;
}
export function parseTechnicalCondition(source:string):FormulaNode{
  const or=splitBoolean(source,'||');if(or.length>1)return or.reduce((left,part,index)=>index===0?parseTechnicalCondition(part):({op:'if',condition:left,then:{op:'const',value:true},else:parseTechnicalCondition(part)}),{op:'const',value:false} as FormulaNode);
  const and=splitBoolean(source,'&&');if(and.length>1)return and.reduce((left,part,index)=>index===0?parseTechnicalCondition(part):({op:'if',condition:left,then:parseTechnicalCondition(part),else:{op:'const',value:false}}),{op:'const',value:true} as FormulaNode);
  const cmp=source.match(/^(.+?)(<=|>=|==|!=|<|>)(.+)$/);if(!cmp)throw new Error('Unsupported technical condition: '+source);
  const l=parseTechnicalExpression(cmp[1].trim()),r=parseTechnicalExpression(cmp[3].trim());
  const ops:Record<string,'lte'|'gte'|'eq'|'neq'|'lt'|'gt'>={'<=':'lte','>=':'gte','==':'eq','!=':'neq','<':'lt','>':'gt'};
  return{op:ops[cmp[2]],left:l,right:r};
}
function numberValue(v:unknown,label:string):number{if(typeof v!=='number'||!Number.isFinite(v))throw new Error(label+' must be a finite number.');return v;}
function evalNum(ast:FormulaNode,inputs:FormulaInputs,label:string){const result=evaluateFormula(ast,inputs);if(typeof result.value!=='number'||!Number.isFinite(result.value))throw new Error(label+' did not return a finite number.');return result;}
export async function loadTechnicalPackageRegistry(){
  const manifest=await readManifest();
  const services:TechnicalServiceSchema[]=Object.values(manifest.schemas).map((raw:any)=>({
    ...raw,
    fields:(raw.fields||[]).map((f:any)=>({...f,type:'number',required:true,min:0})),
    areaAst:parseTechnicalExpression(raw.area),
    rows:(raw.rows||[]).map((r:any)=>({...r,expressionAst:parseTechnicalExpression(r.expr),packAst:parseTechnicalExpression(String(r.pack)),wasteAst:parseTechnicalExpression(String(r.waste))})),
    checks:(raw.checks||[]).map((c:any)=>({expression:c[0],message:c[1],ast:parseTechnicalCondition(c[0])})),
  }));
  return{...manifest,packages:PACKAGE_METADATA,customService:CUSTOM_SERVICE,futureServiceFamilies:FUTURE_SERVICE_FAMILIES,globalReleaseRules:GLOBAL_RELEASE_RULES,services};
}
export async function calculateTechnicalService(schema:TechnicalServiceSchema,sectionId:string,overrides:Record<string,number>={}){
  const inputs:Record<string,number>={};
  for(const f of schema.fields){const v=overrides[f.key]??f.value;inputs[f.key]=numberValue(v,f.label);if(v<0)throw new Error(f.label+' cannot be negative.');}
  for(const [k,v] of Object.entries(overrides)){if(!schema.fields.some(f=>f.key===k))throw new Error('Unknown technical input: '+k);numberValue(v,k);}
  const holds:string[]=[];
  for(const c of schema.checks)if(evaluateFormula(c.ast,inputs).value!==true)holds.push(c.message);
  const area=evalNum(schema.areaAst,inputs,'Area').value;if(area<0)throw new Error('Calculated area cannot be negative.');
  const rows=schema.rows.map((r:any)=>{
    const base=evalNum(r.expressionAst,inputs,r.name+' quantity').value;
    const pack=evalNum(r.packAst,inputs,r.name+' pack').value;
    const waste=evalNum(r.wasteAst,inputs,r.name+' waste').value;
    if(base<0||pack<=0||waste<0||waste>100)throw new Error(r.name+' has invalid quantity, pack or waste.');
    return{serviceId:schema.id,serviceName:schema.name,sectionId,materialId:r.id,materialName:r.name,unit:r.unit,baseQuantity:base,wastePercent:waste,plannedQuantity:base*(1+waste/100),packSize:pack,sourceExpression:r.expr,formulaTrace:evalNum(r.expressionAst,inputs,r.name).trace};
  });
  if(schema.technicalStatus!=='validated')holds.push('The service schema is awaiting package-level or service-level technical validation.');
  if(schema.technicalStatus==='future_package_pending')holds.push('The future service technical package has not yet been supplied.');
  return{area,inputs,rows,holds,commercialEligible:false as const};
}
export function consolidateTechnicalMaterials(rows:any[],stockByIdentity:Record<string,number>={}){
  const groups=new Map<string,any[]>();
  for(const row of rows){const identified=Boolean(row.skuIdentity);const key=identified?[row.skuIdentity,row.unit,row.packSize,row.brand||'',row.colour||'',row.batch||''].join('|'):`unidentified:${row.sectionId}:${row.serviceId}:${row.materialId}`;groups.set(key,[...(groups.get(key)||[]),row]);}
  return[...groups.entries()].map(([identity,group])=>{
    const first=group[0];const planned=group.reduce((s,r)=>s+r.plannedQuantity,0);
    const packs=Math.ceil(planned/first.packSize-1e-10);const purchase=packs*first.packSize;
    const stock=Math.min(planned,Math.max(0,stockByIdentity[identity]||0));const newPacks=Math.ceil(Math.max(0,planned-stock)/first.packSize-1e-10);const newPurchase=newPacks*first.packSize;
    return{identity,materialName:first.materialName,unit:first.unit,packSize:first.packSize,plannedQuantity:planned,packs,purchaseQuantity:purchase,allocatedStock:stock,newPacks,newPurchaseQuantity:newPurchase,surplusAfterPurchase:stock+newPurchase-planned};
  });
}
export function calculateCoatingRequirement(area:number,coats:number,coverage:number,waste:number,pack:number,stock=0){
  for(const [k,v] of Object.entries({area,coats,coverage,waste,pack,stock}))numberValue(v,k);
  if(area<0||!Number.isInteger(coats)||coats<1||coverage<=0||waste<0||waste>100||pack<=0||stock<0)throw new Error('Invalid coating quantity inputs.');
  const base=area*coats/coverage,planned=base*(1+waste/100),packs=Math.ceil(planned/pack-1e-10),allocated=Math.min(planned,stock),newPacks=Math.ceil(Math.max(0,planned-allocated)/pack-1e-10),newPurchase=newPacks*pack;
  return{baseLitres:base,plannedLitres:planned,packs,purchaseLitres:packs*pack,allocatedStock:allocated,newPacks,newPurchaseLitres:newPurchase,surplusLitres:allocated+newPurchase-planned};
}
export async function buildTechnicalKnowledgeImportRecords(){
  const r=await loadTechnicalPackageRegistry();
  return{packages:r.packages,services:r.services,customService:r.customService,futureServiceFamilies:r.futureServiceFamilies,globalReleaseRules:r.globalReleaseRules};
}
