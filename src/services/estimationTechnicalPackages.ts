import { evaluateFormula, type FormulaInputs, type FormulaNode } from './estimationFormulaEngine';

export type TechnicalSourceClass = 'ceo' | 'manufacturer' | 'site_trial' | 'assumption' | 'prototype' | 'mixed';
export type TechnicalValidationStatus = 'pending_validation' | 'validated' | 'rejected' | 'superseded';
export type TechnicalServiceSchema = {
  id:string; name:string; category:string; base:string; fields:Array<{key:string;label:string;value:number;type:'number';required:true;min:0}>;
  rows:Array<any>; area:string; areaAst:FormulaNode; note:string; unit:string; checks:Array<{expression:string;message:string;ast:FormulaNode}>;
  version:number; packageCode:string; technicalStatus:string; commercialUseAllowed:false; sourceClass:TechnicalSourceClass;
};

const MANIFEST_GZIP_BASE64 = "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";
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
  return{...manifest,services};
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
  if(schema.technicalStatus!=='pending_validation')holds.push('The service schema is awaiting package-level or service-level technical validation.');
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
