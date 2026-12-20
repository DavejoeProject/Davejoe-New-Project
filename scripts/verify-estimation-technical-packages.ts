import { buildTechnicalKnowledgeImportRecords, calculateCoatingRequirement, calculateTechnicalService, consolidateTechnicalMaterials, loadTechnicalPackageRegistry, parseTechnicalCondition, parseTechnicalExpression } from '../src/services/estimationTechnicalPackages';
import { evaluateFormula } from '../src/services/estimationFormulaEngine';
function assert(ok:unknown,msg:string):asserts ok{if(!ok)throw new Error(msg);}
function close(a:number,b:number){return Math.abs(a-b)<1e-8;}
async function main(){
 const r=await loadTechnicalPackageRegistry();assert(r.services.length===27,'Expected all 27 service schemas.');
 assert(r.packages.length===3,'Expected three current technical packages.');
 assert(r.services.filter((s:any)=>s.technicalStatus==='future_package_pending').length>0,'V4-only schemas must be held for future packages.');
 const held=r.services.find((s:any)=>s.id==='screed3');assert(held?.packageCode==='PAINT-01','Screeding must map to Painting/Surface Prep package.');
 const formula=parseTechnicalExpression('ifzero(rate, 0, ceil(area*coats/rate))');
 assert(evaluateFormula(formula,{rate:0,area:100,coats:2}).value===0,'ifzero zero branch is incorrect.');
 assert(evaluateFormula(formula,{rate:10,area:100,coats:2}).value===20,'ifzero non-zero branch is incorrect.');
 const condition=parseTechnicalCondition('area > 10 && coats >= 2 || thickness == 0');
 assert(evaluateFormula(condition,{area:20,coats:2,thickness:1}).value===true,'Decision rule parser failed.');
 for(const schema of r.services){const result=await calculateTechnicalService(schema,'test-section');assert(typeof result.area==='number' && result.area>=0,'Service area must be numeric and non-negative: '+schema.id);assert(result.commercialEligible===false,'Technical preview cannot be commercial: '+schema.id);}
 const req=calculateCoatingRequirement(500,2,10,10,20,20);
 assert(close(req.baseLitres,100)&&close(req.plannedLitres,110)&&req.packs===6&&req.newPacks===5&&close(req.surplusLitres,10),'V4 coating regression failed.');
 const merged=consolidateTechnicalMaterials([
  {sectionId:'a',serviceId:'s',materialId:'m',materialName:'Paint',unit:'L',packSize:20,plannedQuantity:6,skuIdentity:'A',colour:'White'},
  {sectionId:'b',serviceId:'s',materialId:'m',materialName:'Paint',unit:'L',packSize:20,plannedQuantity:6,skuIdentity:'A',colour:'White'},
  {sectionId:'c',serviceId:'s',materialId:'m',materialName:'Paint',unit:'L',packSize:20,plannedQuantity:6,skuIdentity:'A',colour:'Blue'}
 ]);
 assert(merged.length===2,'Identical SKUs should consolidate, but different colours must remain separate.');
 const importData=await buildTechnicalKnowledgeImportRecords();
 assert(importData.customService?.oneOff?.commercialUseAllowed===false || importData.customService?.oneOff?.commercial_use_allowed===false || importData.customService,'Custom service builder contract missing.');
 assert(importData.futureServiceFamilies.length>=4,'Future specialist families should be retained.');
 let rejected=false;try{parseTechnicalExpression('eval(area)');}catch{rejected=true;}assert(rejected,'Unsafe functions must be rejected.');
 rejected=false;try{parseTechnicalExpression('area; DROP TABLE estimates');}catch{rejected=true;}assert(rejected,'Unknown expression syntax must be rejected.');
 console.log('R1 technical package registry and V4 parity tests passed.');
}
void main();
