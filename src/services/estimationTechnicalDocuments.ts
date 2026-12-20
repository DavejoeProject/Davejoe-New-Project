export const TECHNICAL_PACKAGE_SOURCE_DOCUMENTS = {
  "PAINT-01": {
    documentName: "PAINT-01 R3 — Painting, Surface Preparation & Screeding Technical Knowledge",
    sourceSection: "CEO operational knowledge, methods and supplementary reference research",
    operatingPrinciple: "Choose the correct substrate-preparation route before calculating topcoat quantities. Full-build screeding yield already represents the selected two-coat baseline and must not be multiplied by the coat count again.",
    routes: [
      {id:"new_plaster_direct",label:"New plaster — direct paint",checks:["Confirm plaster is dry, sound and suitable for direct coating","Check suction/porosity and apply the specified primer system","Set topcoat coats and exact product coverage from the approved product specification"]},
      {id:"new_plaster_screed_paint",label:"New plaster — screed then paint",checks:["Check substrate integrity and moisture","Select approved site-mix or ready-made putty system","Record thickness, coats/passes, sanding and primer only where separately specified"]},
      {id:"previously_screeded",label:"Previously screeded, unpainted",checks:["Inspect for powdering, hollow/debonded areas, unevenness and residual dust","Repair or hold for investigation before applying coating system"]},
      {id:"previously_painted_sound",label:"Previously painted — sound finish",checks:["Check adhesion, contamination, sheen and compatibility","Specify cleaning/keying and primer only when system requires it"]},
      {id:"previously_painted_poor",label:"Previously painted — poor/uneven",checks:["Identify peeling, chalking, cracks and failed repairs","Quantify removal/repair/screeding as distinct work lines"]},
      {id:"damp_or_damaged",label:"Damp or damaged substrate",checks:["Stop decorative coating estimate pending leak/moisture/biological and structural investigation","Record inspection evidence and remedial scope separately"]}
    ],
    hardHolds:["Active moisture or leaks","Mould or biological growth","Moving cracks","Unsafe or debonded plaster/screed","Unknown substrate or product compatibility"],
    ceoStatedStandards:{
      emulsionCoverage:{value:8,unit:"m²/L/coat",status:"provisional; validate exact SKU and substrate"},
      satinCoverage:{range:[10,12],unit:"m²/L/coat",planningDefault:10,status:"provisional; validate exact SKU and finish"},
      primerCoats:{normal:1,stainBlockOrUndercoatMayBe:2,status:"system-dependent"},
      topcoatCoats:{range:[2,3],status:"scope decision"},
      screedingProductivity:{normal:[50,60],favourable:[80,100],unit:"m²/worker/8h day",status:"CEO-stated benchmark; confirm by comparable site trials"}
    },
    screedingSystems:{
      siteMix:{paintPerBatch:40,paintUnit:"L",plasterPerBatch:1,plasterUnit:"bag",adhesivePerBatch:[2,3],adhesiveUnit:"kg",reportedYield:60,yieldUnit:"m²/full-build two-coat baseline",status:"provisional CEO practice; plaster net bag mass, exact SKUs, mix, thickness and field yield pending validation"},
      readyMadePutty:{reportedYield:20,pack:20,unit:"L pack",yieldUnit:"m²/full-build two-coat baseline",status:"provisional CEO practice; exact product, pack and thickness pending validation"}
    },
    coatAndAncillaryRules:[
      "Do not multiply full-build screeding yield by two or three coats again.",
      "Three-coat screeding yield remains unverified; do not extrapolate automatically.",
      "Do not presume cement or bonding agent; add only when specified for the selected system.",
      "Sanding is a separately measurable activity. Standalone screeding excludes primer unless explicitly scoped.",
      "Filler, sandpaper, masking tape, preparation consumables, waste and prices are not fixed standards; make them configurable and evidence-backed."
    ],
    siteTrialProtocol:{
      requiredFields:["Estimate/project and trial reference","Application method (site-mix or ready-made putty)","Coats/passes","Accepted area","Substrate and condition","Thickness/build-up","Exact product SKU, batch/lot, pack size and net mass/volume","Net paint used excluding waste","Plaster bags and adhesive kg or putty litres","Direct application hours","Separate mixing/helper hours","Sanding area, passes, hours and sheets","Losses/waste notes","QC status and inspector","Date and photo/evidence references"],
      calculatedMeasures:["Batch equivalent (paint litres ÷ 40 or putty litres ÷ 20)","Yield (accepted area ÷ batch equivalent)","Application productivity (area × 8 ÷ direct application hours)","Plaster yield (area ÷ plaster bags)","Adhesive kg per batch","Sanding productivity (sand area × passes × 8 ÷ sanding hours)","Sanding coverage per sheet"],
      poolingRule:"Pool only comparable accepted trials with the same SKU/system, coats, substrate and thickness. Require at least three comparable accepted trials before proposing a new planning standard. A trial must never automatically change the approved master."
    }
  },
  "FX-02": {
    documentName: "FX-02 R2 — Decorative Effects Technical Knowledge",
    sourceSection: "Decorative finish operating methods, product-system decisions, validation and candidate research",
    operatingMethods:{
      travertino:"20L is reported to cover 10–15m². The planning default is the conservative 10m²/20L until exact SKU, substrate, coats and application trials are approved.",
      savanna:"Apply the light coat, then the heavier coat; create the pattern while the product remains workable; allow dry/cure time; sanding is optional only where the exact product TDS permits. An additional Velvet/Chess finish is a separate scope line, not automatically included.",
      royalPalace:"Use a matching matt base with the decorative pass as a distinct layer. Confirm the correct coordinated product system and its manufacturer instructions.",
      velvet:"Three-pack system is reported at 12–15m², two passes provisional. The pack unit is unresolved (litres versus kilograms); do not combine or convert these scenarios until exact pack identity and density are verified."
    },
    decisionRules:[
      "Keep product base coat and decorative finish as separately identifiable materials and passes.",
      "Do not merge litre-based and kilogram-based Velvet consumption scenarios.",
      "Waste above 10% needs a documented reason and Management approval.",
      "Manufacturer/supplier research links are candidate evidence only, not approved Davejoe product specifications.",
      "Confirm exact local SKU, availability, product data sheet, density/unit, coat basis, productivity and compatibility before Technical validation.",
      "Require at least three comparable accepted trials per exact product/SKU/build before pooling a proposed planning rate."
    ],
    candidateResearchReferences:[
      {name:"Silkcoat Travertino",qualification:"candidate reference; verify exact locally supplied SKU and TDS"},
      {name:"San Deco Travertino",qualification:"candidate reference; verify exact locally supplied SKU and TDS"},
      {name:"Silkcoat Velvetto",qualification:"candidate reference; pack unit/density must be resolved"},
      {name:"Dr Smart Luster / Royal",qualification:"candidate reference; verify coordinated base/decorative system"},
      {name:"Silkcoat Palace",qualification:"candidate reference; verify exact local product"},
      {name:"Ignite Savannah",qualification:"candidate reference; verify method and application data"},
      {name:"Double Design Paints",qualification:"candidate supplier/reference only"},
      {name:"San Marco",qualification:"candidate reference only"},
      {name:"Stucco Italiano West Africa",qualification:"candidate supplier/reference only"}
    ]
  },
  "CE-03": {
    documentName: "CE-03 R1 — Gypsum Ceilings, Drywall Partitions & Exposed T-Grid Ceiling Systems",
    sourceSection: "Ceiling/partition system methods, manufacturer/system spacing examples and acceptance checks",
    scope:["Gypsum ceiling systems","Non-load-bearing drywall partitions","Exposed 600×600 T-grid ceiling systems"],
    legacyRule:"Traditional cast POP ceiling is inactive for new estimates; retain historical records. POP-based wall screeding remains active under PAINT-01.",
    systemReferences:{
      examples:["MF 1200/450; hanger 1200/600","Drywall framing 230mm maximum with 150mm end/perimeter example","Partition spacing 600/300 example","T-grid main members at 1200 example"],
      qualification:"These are system/manufacturer reference examples only. They are not universal spacing defaults. Verify selected manufacturer's system, board layers/thickness, substrate, anchors, loads, perimeter details, fire/acoustic/moisture requirements and local site validation."
    },
    acceptanceExamples:[
      {case:"Flat ceiling 6m×5m with 14m fascia at 0.3m",expected:"34.2m²"},
      {case:"Partition 10m×3m",expected:"30m² gross"},
      {case:"One board layer each side of 10m×3m partition",expected:"60m² board area"},
      {case:"Balanced 6m×5m exposed grid",expected:"90 cells"}
    ],
    hardHold:"Unknown selected system, substrate, anchor method, loading, fire/acoustic/moisture performance or unverified perimeter details must place the design on technical hold."
  },
  "Custom Service & Calculator Builder": {
    sourceSection:"Custom Service Calculator Builder demonstration and operating requirements",
    oneOffProjectService:{
      purpose:"Capture a one-project, project-scoped service without creating a reusable master.",
      required:["Project/work location and work scope","Measurements and input assumptions","Material rows, units, quantity expressions, pack size and waste","Labour trade, productivity and rate","Tools/equipment, ownership/rental/purchase/safety class, quantities and rates","Method, sequence, technical checks, exclusions and evidence"],
      release:"Keep as held draft pending Technical review and Management approval. It must not become a reusable service automatically."
    },
    reusableCalculator:{
      required:["Service name/category and output unit","Safe area/quantity calculation expression","Typed unique input IDs, labels, units, required flags and defaults","One or more material rows with unique IDs, names, units, consumption expressions, pack expressions and waste expressions","Trade, productivity units per worker-day and labour rate","Tools/equipment class, quantity per crew and rate","Safety, compatibility and QC decision rules","Source/evidence, version, test cases and approval state"],
      limits:{inputRows:[1,60],materialRows:[1,100],inputIdPattern:"^[A-Za-z][A-Za-z0-9_]*$"},
      expressionLanguage:["numeric constants and input identifiers","+ - * / and parentheses","ceil(), floor(), min(), max(), round(), ifzero()","No JavaScript eval, arbitrary source execution or SQL execution"],
      release:"Run tests with the defined inputs, record results, obtain Technical Officer validation, then separate Management approval/publication. A changed calculator creates a new version; earlier versions/estimates remain immutable."
    },
    configurableNotHardcoded:"Service definitions, inputs, formulas, units, materials, pack rules, waste, productivity, tools, safety checks, evidence and test cases are versioned data consumed by the stable calculation engine."
  }
} as const;

export async function loadTechnicalPackageDocuments() {
  return TECHNICAL_PACKAGE_SOURCE_DOCUMENTS;
}
