# Davejoe Estimation — Technical Packages and Custom Calculator Architecture

## 1. Purpose and baseline

This is an additive extension to the original Version 4 Estimation Module and the merged work-package / measured take-off implementation. Version 4 remains the functional baseline for customer and project scoping, measurement, service calculation, stock optimisation, product master, labour and equipment costing, controlled quotation, operational handover, stock issue/return, site actuals, reconciliation, revision history, drawing take-off, furniture cutting and integration with CRM, procurement, workforce, QC and finance.

The new package registry is a data layer. It does not create separate estimator applications or replace the existing calculation service. Package content, service schemas and calculation definitions are stored as versioned JSON data with relational identity, evidence, role permissions and approval states.

## 2. Imported package revisions

The consolidated prototype is registered with these source revisions:

| Package | Revision | Imported scope | Current state |
|---|---|---|---|
| PAINT-01 | PAINT-01-r3-draft | Masonry painting, surface preparation, wall-defect treatment, screeding and activity-based painting labour | Draft / pending validation |
| FX-02 | FX-02-r2-draft | Limewash, stucco, Travertino, Velvet, Savanna, Royal Palace and other decorative finish families | Draft / pending validation |
| CE-03 | CE-03-r1-draft | Gypsum board ceilings, non-loadbearing drywall partitions and exposed 600 × 600 T-grid ceilings | Draft / pending validation |

The package registry retains the source document name, revision code, source summary, structured package definition and evidence references. A later package revision is a new immutable revision after approval; it never silently overwrites an approved baseline.

## 3. Technical source and validation discipline

The following source distinctions are retained in structured definitions and knowledge versions:

- CEO-provided benchmarks and work methods;
- manufacturer or supplier reference information;
- supplementary external research;
- site measurements and accepted field trials;
- modelled planning assumptions.

A benchmark being supplied by the CEO does not, by itself, make a product-specific yield or labour rate ready for commercial use. Exact manufacturer product, SKU, pack label, unit, density where relevant, substrate, thickness, coats, finish, TDS/SDS and site validation must still be checked.

Every imported calculator schema starts as draft, pending_validation, and demo_only=true. Its commercial_eligible flag is false. A numeric test is necessary but not sufficient: the Technical Officer must verify the evidence and actual applicability. Management approval is a separate step. A one-off project-held service can never become a reusable catalogue service.

## 4. Package 01 — Painting, Surface Preparation and Screeding

### 4.1 CEO source benchmarks

- Emulsion: 8 m²/L/coat.
- Satin: 10–12 m²/L/coat; 10 is the provisional planning value.
- Ready-made putty: approximately 20–25 m² from a 20 L pack; 20 m² is the conservative planning case.
- POP-based site-mix screed: approximately 60 m² from 40 L POP paint, one bag of POP plaster and 2–3 kg adhesive. The 3 kg planning value is provisional.
- Screeding productivity: normal 50–60 m² per worker-day, with 55 as planning midpoint. The favourable 80–100 m²/day range requires evidence and is not a planning guarantee.

Do not assume the net mass of a POP plaster bag. Litres and kilograms are not interchangeable without exact product density. There is no default three-coat screed yield. Sanding is a separate measured activity, not silently included in screeding productivity.

### 4.2 Calculation and work-route rules

- Topcoat litres = net area × coats ÷ verified SKU coverage.
- Allowance is an explicit input; it must not be counted twice if yield already includes normal trade loss.
- Pre-screed primer, final primer and measured spot-primer are separate stages and separate product rows.
- Screed and filler quantity must use a verified full-build yield, or measured thickness and an approved density/rate. A full-build rate already represents the build; do not multiply it by coats again.
- Activity time is summed by task: preparation, screeding, sanding, priming, each topcoat, setup and cleanup. Drying and recoat time belong in the schedule, not productive labour hours.

### 4.3 Substrate holds and method controls

Active dampness/leaks, active mould, structural movement or widening cracks, and hollow/debonded plaster or screed prevent painting release until the cause is treated and a competent technical person clears the substrate. Sound previously painted surfaces must not be blanket-rescreeded. Primer choice is substrate- and system-specific. Retain moisture readings with mode/unit/reference, pH where relevant, adhesion tests, ambient humidity/temperature, investigation and readiness evidence.

### 4.4 Field validation

Require at least three accepted comparable trials for each selected method, exact product/SKU, substrate and coat count. Record dimensions and condition, moisture, product/batch, thickness, issue/return/used/residue/waste, task hours by activity/trade and quality result.

## 5. Package 02 — Decorative Effects and Specialist Finishes

The package uses a staged, layer-based calculator. Each layer records its name, unit (L, kg or pack), calculation basis (coverage, per, or full), rate, passes, product identity, evidence and validation status.

- Limewash: CEO report of 40 L covering 25–30 m², normally two passes; provisional planning case 25 m² per 40 L complete build.
- Stucco: CEO report of 10 kg covering 30–50 m² up to three passes; provisional planning case 30 m² per 10 kg complete three-pass build.
- Travertino: CEO report of 20 L covering 10–15 m²; provisional planning case 10 m² per 20 L two-layer build.
- Velvet: reported three-pack yield covers 12–15 m² but unit is inconsistently reported as both litres and kilograms. Store mass and volume cases independently; do not convert them. A 0.25 kg/m² case is provisional.
- Savanna: light and heavier texture layers, patterning, full drying, light abrasion and a separate Velvet or verified Chess finish. Exact Chess product and yields remain pending.
- Royal Palace: matched matt base plus selected Royal product. Exact SKU and coverage are pending. An external 0.35 kg/m² reference is not an approved default.

For decorative coatings, a full basis already includes the specified complete build and must not be multiplied by passes again. Missing rates remain null / held, never zero. A unit change clears any incompatible rate and pack size. A mass-to-volume conversion requires exact product density. The CEO's preferred approximately 10% wastage is a provisional planning allowance; above 10% requires documented technical justification and management approval. Do not double count yield loss already included in the source coverage.

At least three accepted trials are required for each exact decorative SKU and build on the same substrate. Record layers, thickness, batch, actual consumption, residue, waste, finish and labour activities. CEO-reported productivity references are 60 m²/worker-day for limewash on a prepared wall and 30 m²/worker-day for stucco; preparation, protection, base work and burnishing scope must be separately defined. The 60 m² examples in the source show the CEO pack basis (96 L limewash; 20 kg stucco), plus a separate illustrative 10% allowance and pack rounding. They do not approve a product or price.

## 6. Package 03 — Ceilings and Drywall Systems

The package preserves manufacturer-system examples as reference evidence, not as universal site rules or Davejoe-approved assemblies. In the source's Armstrong PRELUDE 24 NT+ reference, area cross-checks are 2.78 tile positions/m², 0.84 linear m/m² main runner, 1.67 linear m/m² 1,200 mm cross tee, 0.84 linear m/m² 600 mm cross tee and 0.70 hanger positions/m²; wall angle is the actual perimeter. These are not final room quantities and remain unapproved references.

Before pricing or final installation quantities, record the system ID/revision, field drawings, manufacturer TDS, ceiling void/drop, substrate/anchor assessment, loads and point loads, board/tile edge and weight, fire/acoustic/moisture requirements, services/access and responsible technical owner.

- Gypsum ceilings: gross measured ceiling and developed fascia/curved face area are measured separately and multiplied by board layers. Area alone is a lower bound; it is not a board cutting layout. Primary/secondary centres, hangers, anchors and fasteners must come from the selected system schedule.
- Drywall: board face area = length × height × (layers on side A + layers on side B). Tracks, studs, jambs, headers, backing, seals and insulation are separate components. Stud spacing comes from the approved selected assembly. Do not apply generic splices.
- Exposed T-grid: the current configurable tile-position calculator uses ceil(length/module) × ceil(width/module). The package example for a 6 m × 5 m room at a 600 mm module returns 90 tile positions, not an area-rounded 84. Runners, cross tees, hangers, wall angle, anchor and cutting plans remain on hold until an approved geometry/layout adapter and exact system are supplied; area benchmarks are only cross-checks.

The sample manufacturer spacing values in the source are reference values only. No local product, anchorage system, assembly, or labour productivity has been validated. Fire/acoustic performance belongs to the complete tested assembly, not an individual board. Work-at-height, dust, service isolation, loads, fixture support and competent engineering review are explicit holds. Traditional cast POP ceilings are inactive for new work; POP-based wall screeding remains a distinct active service under PAINT-01.

## 7. Custom Service and Calculator Builder

Two schema scopes are implemented:

1. custom_reusable: a versioned calculator bound to a service catalogue record. Creating the draft also creates linked technical-knowledge and Formula Studio versions. The Formula Studio version must pass its server-side tests and be separately approved; its linked technical knowledge version must also be approved. The calculator schema then goes through its own Technical Officer verification and Management approval. Only a validated, approved, non-demo reusable schema may activate a service for commercial estimation.
2. custom_project_only: a one-off calculator specification tied to one editable estimate. It is not inserted into the shared service catalogue and can never receive commercial_eligible=true.

The formula field accepts the existing bounded JSON AST only. Do not use JavaScript eval, dynamic compilation, arbitrary SQL or user-supplied executable code. The input schema, material lines, labour activities, tools, methods, decision rules, QC, safety holds and evidence are structured data. A preview is not an approval. For a one-off schema, once it is non-demo, tested, technically validated and management-approved, `estimation_add_project_custom_calculation` appends the numeric output plus exact formula/configuration/input/evidence snapshots to that estimate revision (and optionally a work package). The record is immutable and cannot become a shared catalogue service. This initial one-off bridge captures the calculated service quantity and resource/method specification; the full material cost, project-wide SKU consolidation, procurement rounding, stock allocation and labour/equipment pricing still use the original Version 4 resource engines and require the next integration pass for one-off resource-line execution.

## 8. Database and workflow controls

The additive migration creates:

- estimation_technical_packages — stable package identity;
- estimation_technical_package_versions — revisioned package definition and evidence;
- estimation_service_calculator_schemas — package templates, reusable custom schemas and project-held one-off schemas;
- estimation_calculator_schema_test_runs — append-only server-side test results.

The migration seeds Package 01–03 and calculator templates. For numeric templates it also creates inactive service identities plus linked draft Formula Studio and Technical Library versions. Missing-yield services (Savanna and Royal Palace) deliberately have no executable formula. T-grid has a limited tile-position count calculator only; full grid components and the final layout remain held. No new service is commercially active from this seed. Manufacturer coverage references for Plascon, Shield/Finecoat, Dulux, Zinsser, Bauwerk, Stucco Italiano, San Deco, Colorificio Veneto, Silkcoat, Tikkurila and Knauf are retained with source links but clearly marked reference-only / unapproved; they do not become Davejoe product master prices or approved yields.

All new tables are company-scoped and RLS-protected. Client roles cannot write test results directly. Test results are created only by a SECURITY DEFINER RPC that validates the input schema and evaluates the safe formula AST on the server. Approved package and calculator versions are immutable; create a new version for any change.

The intended calculator approval path is:

1. Configure a draft with source references and complete input/resource/method/QC/safety configuration.
2. Run the server-side test case(s) and resolve failures.
3. Technical Officer validates evidence, units, application and site applicability.
4. Submit the version for approval.
5. Management approves the exact version.
6. For reusable calculators, linked Knowledge and Formula Studio versions must also be approved and non-demo before the service becomes commercially eligible.

This does not replace Version 4's separate estimate workflow: Draft → Technical Review → Technical Verified → Quotation Approved → Released to Client → Client Accepted → Mobilisation Ready. Estimates retain immutable input, technical, formula, price and cost snapshots; changes require a new estimate revision or a controlled variation. Commercial approval and cost visibility remain role-restricted.

## 9. Migrations and deployment dependency

The new migration is 20261220160000_estimation_technical_packages_custom_builder.sql. It is intentionally ordered after 20261220150000_estimation_work_packages_measurements.sql, because its tenant-safe foreign keys use the company-scoped uniqueness created by that work-package migration and its estimate workflow stage.

At the latest database check, the Davejoe Supabase project had the first four estimation foundation migrations applied, but the work-package/measurement migration (20150000) was not yet present in the applied migration list. Apply and verify 20150000 before 20160000. Do not deploy this UI against a database missing those migrations.

No migration in this feature branch has been applied to production. Review and CI must pass before a rollout.

## 10. Future extensions

New packages (furniture, upholstery, flooring, wall cladding, doors/joinery, exterior systems and other specialist services) should be introduced by adding a new package revision, calculator schemas, inputs, methods, formulas, resource lines, evidence and tests. A core software change is needed only if the service requires genuinely new geometry or a new calculation adapter, for example nesting/optimisation or balanced panel/grid layout. The existing safe arithmetic engine remains the default for normal consumption, labour, waste and quantity rules.

Do not import Rehab Global Resources Ltd factory recipes, batches, factory stock or production costs into Davejoe site estimation. Any intercompany supply remains a separate legal-entity transaction with its own documentation and price.
