# Davejoe Estimation Studio V4 — Functional Reference & Parity Audit

## 1. Source authority and related attachment

The authoritative estimation reference supplied for this work is `Davejoe_Estimation_Prototype_V4.html`, titled **Davejoe Interiors | Estimation Studio V4**.

The other supplied document, `Rehab_Factory_Inventory_Customer_Service_Dashboard_Spec.docx`, is a separate specification for Rehab Global Resources Ltd's paint-factory inventory, production, sales and customer-service system. It is not an alternative estimation specification and must not be used to infer Davejoe consumption rates, installation standards, service formulas, or estimate workflows.

The Rehab specification is relevant only to future integration boundaries: it describes Davejoe internal orders into Rehab, and requires distinct legal-entity inventory, prices, transactions and documentation. Davejoe materials must not be silently merged with Rehab stock.

## 2. V4 business objective

V4 describes a connected end-to-end estimation and resource-planning system:

Customer/CRM/project → measurement and evidence → service-specific take-off → product and technical specification → consolidated material / labour / equipment demand → existing-stock allocation and cutting optimisation → costing → technical verification → management approval → customer quotation and acceptance → procurement / mobilisation → work progress and actual consumption → variance and profitability.

One project ID must support multiple buildings, floors, rooms, work sections, services and revisions. An approved estimate is a frozen baseline; later master-data changes must not alter that baseline. Customers see only released commercial information, never internal costs, purchase prices or margins.

V4 explicitly says to reproduce its workflows and calculation behaviour, not its standalone HTML architecture. Production must use authenticated, server-side services in the existing Davejoe portal.

## 3. Six engines explicitly required by V4

1. **Measurement engine** — manual dimensions, repeated rooms, gross/net quantities, unit handling, deductions, drawing calibration, geometry and traceable source/page/scale.
2. **Service calculator engine** — group → service → product/specification → work method → inputs; versioned formula/schema, validation, accessory/material rules, labour productivity and tools.
3. **Optimisation engine** — editable component schedules, mixed material cut groups, grain, kerf, trim, feasible layouts, yield, reusable offcuts, linear stock and production tickets.
4. **Product master** — unlimited brands/manufacturers, exact products/SKUs, finish, pack, coverage, coats, TDS/source, compatibility, colour/batch, supplier prices, effective dates and technical approvals.
5. **Costing and quotation engine** — consolidated BOQ, pack rounding after project-level aggregation, stock allocation, labour/equipment, logistics, supervision, overhead, contingency, gross margin, discounts/tax, revisions and variations.
6. **Consumption-control engine** — reserve → issue → install/consume → return → waste → site balance → reconcile, compared with completed work and approved estimate quantities.

## 4. V4 service calculator inventory

The V4 file contains 27 declarative service schemas in its calculator library. It also includes specialised painting, ceiling/POP and furniture-cutting engines, plus a custom-calculator builder.

The 27 service schemas are:

| Category | Service schemas |
|---|---|
| Surface preparation | Wall screeding / putty |
| Special effects | Marble effect, Travertino, Savanna, Royal Palace, Velvet / Velveto, pattern painting / murals |
| Ceilings & partitions | Drywall / gypsum partitions, suspended grid / tile ceiling |
| Wall coverings | Wallpaper / patterned rolls |
| Wall cladding | UV marble / PVC, WPC / fluted, MDF / HDF, 3D / decorative panels, stone / porcelain / marble slabs, ACP cladding |
| Flooring | Epoxy, 3D epoxy, stamped concrete, floor/wall tiling, SPC click, vinyl plank/tile, laminate, sheet vinyl |
| Furniture & upholstery | Upholstery / padded panels |
| Joinery | Door installation |
| Painting | Exterior / weather-shield painting |

The V4 service selector groups these with the specialised engines into Painting; Furniture & Woodwork; POP & Ceilings; Surface Preparation; Special Effects; Ceilings & Partitions; Wall Coverings; Wall Cladding; Flooring; Furniture & Upholstery; and Joinery.

### Specialised painting work methods

V4 exposes eight distinct painting work types:
- Regular interior painting
- Regular exterior painting
- Ceiling painting
- Door / wood painting
- Metal painting
- Pattern / geometric painting
- Hand-painted wall mural
- Stencil painting

Painting has independent exact-product and primer selectors, colour/tint identification, surface-condition handling, coats, coverage, pack sizes, waste, filler, masking, protection and substrate-specific data. Wood, metal and exterior methods add their own sealing, treatment, anticorrosion primer, thinner, crack-sealant and access requirements. Pattern/mural/stencil calculations require manually entered colour shares totalling 100%; V4 does not infer colours or coverage from an uploaded image.

### V4 generic service formula builder

The prototype's custom service builder defines:
- Service name, category, unit and quantity/area expression.
- Named staff-facing numeric inputs and defaults.
- Material output expressions, units, pack-size expressions and waste expressions.
- Artisan/trade, productivity per worker-day and daily labour rate.
- Tools/equipment, ownership/rental/consumable/safety class, per-crew quantity and rate.
- Validation conditions and technical notes.

The expression language is bounded and does not use JavaScript `eval`: arithmetic, comparisons, boolean operators, `ceil`, `floor`, `round`, `min`, `max` and `ifzero` are supported. The prototype limits fields/material rows and tests a draft calculator before publishing another version. Production must move evaluation and validation to the server and enforce an approval history rather than copying the local browser mechanism.

## 5. Core V4 calculation behaviour

### Measurements

- Wall surface: `2 × (length + width) × height`.
- Floor/ceiling surface: `length × width`.
- Linear quantity: measured length.
- Volume: `length × width × height`.
- Direct quantity: entered area/count/quantity.
- Gross quantity, exclusions/deductions and repeated identical sections must remain separately traceable.
- Unit incompatibility, zero/negative net quantity, excessive deductions and missing/invalid inputs must block or flag approval.

Detailed take-offs preserve location, specification, input values, formula version, rows, waste, notes, worker-days and (when applicable) cutting layouts.

### Materials and pack rounding

V4 computes material base need from the relevant service formula, applies coat dependency where specified, condition/site factors and waste, consolidates identical compatible material identities across the project, then rounds to procurement packs.

Do not consolidate products that differ by exact SKU, finish, colour, batch/specification, base unit or pack identity. Existing stock allocation reduces new purchase quantity, but existing stock remains valued in project cost. New cash purchase spend is reported separately from consumed/allocated material value.

### Labour, crew and tools

Worker-days are based on approved productivity (quantity ÷ units per worker-day), unless a specialist take-off provides a manual worker-day figure. Minimum crew is calculated against the target working duration, but the prototype warns that sequencing, curing, access and availability need scheduling review. Labour includes trade/day rate and site allowance. Tools distinguish company-owned equipment, consumables, rentals, purchases and safety items; rentals use duration in their cost.

### Commercial cost build-up

The V4 calculation structure is:
- Direct cost = materials + labour + equipment + transport + accommodation + supervision + subcontract + overtime.
- Overhead = direct cost × overhead percentage.
- Contingency = (direct cost + overhead) × contingency percentage.
- Estimated cost = direct + overhead + contingency.
- Pre-discount selling price = cost ÷ (1 − target gross margin).
- Discount is applied to selling price; tax is calculated on the discounted sale amount.
- Discount requires management approval, and achieved gross margin must be checked.

Use decimal/money-safe arithmetic in production. Keep supplier/pack price, base-unit cost, stock valuation, new cash procurement and customer selling price distinct.

## 6. Estimate lifecycle, roles and access boundaries

### Estimate states

`Draft → Technical review → Technical verified → Quotation approved → Released to client → Client accepted → Mobilisation ready`

A technical reviewer can verify or return an estimate with a reason. Management alone approves the commercial baseline, releases the quotation, controls discount/revision and authorises mobilisation. Admin can prepare drafts but cannot approve. A customer can view only their own released quotation and accept it. Site Supervisor and Logistics/Procurement access is limited to operational scope/resources/progress and permitted stock activity. Accountant and Management see protected financial information.

V4 uses these seven roles:
- Admin Officer
- Technical Officer
- Management
- Site Supervisor
- Accountant
- Logistics / Procurement
- Customer preview

The production app should map these capabilities to the existing Davejoe roles/permissions model rather than reproduce the prototype's simulated role selector.

### Revisions and immutable baseline

Management creates a new draft revision after an approved/released/accepted/mobilisation-ready estimate. The prior version, snapshot, inputs, lines and commercial values remain archived. The exact selected calculator/formula, product specs, rates/prices, material outputs, stock allocation and approval evidence must be frozen in each approved baseline.

## 7. Measurement, optimisation and operations requirements

### Drawing take-off

The prototype manually imports an image or PDF page, calibrates a known real-world length using two clicks, and traces:
- polygon areas,
- polylines/linear lengths,
- individual counted objects.

Each page is calibrated independently. Trace geometry, calibration, page/source, unit and measured output should be retained. The prototype has no automatic object recognition; floor area must not be mistaken for wall area. Files stay in browser memory in the demo and are not securely uploaded.

### Furniture and cutting

V4 includes:
- Simple furniture carcass-to-component generation (overall width/height/depth, bays, shelves, doors, drawers, board thickness and clearances).
- Editable part schedule.
- Sheet and linear stock cutting.
- Kerf, trim, rotation and edge-length allowances.
- Feasible rectangular guillotine layout, stock utilisation/yield and offcut capture.
- Matching existing offcuts before new stock, subject to exact material/finish and thickness identity.
- Prevention of duplicate offcut allocation when estimates are approved.

The cutting algorithm is a heuristic, not a guaranteed global optimum. The furniture generator is a rectangular demo template, not complete joinery/CAD design. Production needs technical sign-off of grain, joinery, edge treatment, hardware, load, tolerances, saw sequence and manufacturability.

### Handover and actuals

The V4 handover payload includes the same project ID and approved estimate/version, work packages by building/floor/room/phase, material requirements and net purchase after stock, cutting parts/offcuts, crew, tools and (for finance) budget values.

After mobilisation the system records per-work-section progress and, per material, issued, consumed/installed, returned usable, waste and remaining-on-site quantities. Unaccounted balance is:
`issued − consumed − returned − waste − remaining`.
The prototype compares recorded consumption with quantity-weighted progress and flags a consumption deviation above 10%. Production must add server-side transactions, evidence, approvals and proper reconciliation.

## 8. Mandatory V4 acceptance tests

1. **Paint** — 500 m², 2 coats, 10 m²/L/coat, 10% waste, 20 L pack: 100 L theoretical, 110 L planned, 6 packs without stock. With 20 L compatible stock: 5 new packs and 10 L expected surplus.
2. **Brands / colours** — arbitrary brands and exact SKUs; separate independent primer; different colours/batches must not merge.
3. **Pattern / mural / stencil** — colour shares total 100%; separate coats, coverage, pack, background/protection and artist time or stencil reuse.
4. **Furniture** — component sizes beyond usable sheet rejected; no overlaps; kerf/trim respected; yield and offcuts reported.
5. **Mixed project** — multiple services across buildings/floors/rooms; only identical SKU/unit/pack is consolidated; round after aggregation; stock not double allocated.
6. **Drawing** — 6 m over 600 px calibrates to 0.01 m/px; a 300 × 200 px polygon returns 6 m²; recalibrate every PDF page.
7. **Approval** — Admin cannot approve; Technical verifies; Management approves/freezes; customer cannot see internal costs.
8. **Inventory** — two approved projects cannot reserve the same lot; stock reduces new purchase while retaining value; cancelled/revised estimates release reservations.
9. **Actuals** — 220 issued − 190 consumed − 25 returned − 5 waste − 0 remaining = 0; excess consumption relative to progress is flagged.
10. **Formula builder** — invalid division/negative rates rejected; test and publish a new version; old approved estimates unchanged.
11. **Handover** — the same IDs and baseline populate procurement, inventory, mobilisation, QC, schedules, reporting and finance.
12. **Security / data** — server RBAC, project scoping, audit, backups, offline recovery, safe uploads, tenant isolation and concurrency tests.

## 9. Prototype limitations that must not be mistaken for production features

The supplied V4 HTML is an interactive local prototype, not a live app:
- It stores demo state in browser `localStorage`; it does not use Davejoe authentication or Supabase.
- Its role switcher simulates roles and must not be used as authorisation.
- Its stock, batch, offcut reservations and approval state are simulated, not transactional inventory.
- File attachments on estimate records store metadata only. Drawing files are held in browser memory.
- PDF rendering requires an external PDF.js CDN; drawing tracing is manual and has no automatic recognition.
- Cutting layouts are rectangular heuristics, not guaranteed optimal nesting.
- The furniture generator is a simplified carcass example; full joinery needs Davejoe standards.
- Rates, prices, material recipes, product data, defaults and planning budgets are illustrative, not approved technical knowledge.
- It does not directly import CAD/SketchUp/OpenCutList/MaxCut designs, run production scheduling, or automatically create purchase orders.

These limitations are explicit in V4's own developer handover and should guide the production build gates.

## 10. Parity against the current estimation foundation PR

The current feature branch provides the necessary initial foundation: company-scoped estimation tables, versioned formula/knowledge records, a safe formula AST, test and estimate RPCs, RLS/permissions, a first UI, and immutable approved configuration/estimate records.

It is **not yet V4-functional parity**. The main follow-on modules are:

| Priority | V4 parity work still needed |
|---|---|
| P0 | Normalised project estimate/work-section and measurement records; connect existing Davejoe project/customer/inspection IDs; preserve location, measurement inputs and evidence. |
| P0 | V4 service grouping and 27 service schemas, specialised painting/ceiling/POP/wood methods, calculator-builder input schema and material formula editing. |
| P0 | Product/SKU/version catalogue, independent primer/compatibility, coverage/coats/pack, exact colour identity, source/TDS evidence and approval. |
| P0 | Server-side take-off preview and project-level material consolidation, pack rounding, unit validation, warnings and calculation trace. |
| P1 | Labour/trade/productivity, crew, tool/equipment, full commercial policy and cost build-up. |
| P1 | V4 estimate state machine, separate technical verification and commercial approval, quotation release/acceptance, quote-safe views and revision snapshots. |
| P1 | Inventory lots/stock movements/reservations and cancellation/revision release; exact matching and cost valuation. |
| P1 | Work progress, issue/consume/return/waste/remaining, variance and profitability. |
| P2 | Drawing upload/storage, calibrated per-page geometry/trace, secure private evidence and transfer to service inputs. |
| P2 | Furniture templates, cut parts/layouts, sheet/linear optimisation, offcut registry/reservation and production tickets. |
| P2 | Idempotent project handover events and integrations with procurement, workforce, QC, client portal and Finance. |

The V4 reference is now available and must be treated as the functional acceptance baseline for subsequent implementation. Davejoe's real technical standards will continue to arrive separately and must be loaded as data/configuration rather than baked into calculator code.
