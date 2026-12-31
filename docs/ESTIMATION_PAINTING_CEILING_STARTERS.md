# Estimation V4 — Painting, Preparation and Ceiling Calculator Starters

## Delivery scope

These are parameterised calculator starters for Davejoe Interiors. They connect to the existing server-authoritative, declarative formula evaluator and the versioned Calculator Studio workflow.

They are **not approved technical standards** and are initially used as demonstration-only calculator versions. No product coverage, material consumption, board dimension, framing spacing, wastage allowance, fixing density, labour productivity or commercial rate is seeded as a company fact.

## Starter catalogue

| Calculator profile | Work method | Main quantity outputs |
|---|---|---|
| CALC-CAT-PAINTING | Interior wall emulsion | Finish paint, primer, painting labour |
| CALC-CAT-PAINTING-CEILING-EMULSION | Interior ceiling emulsion | Ceiling paint, primer, painting labour |
| CALC-SVC-EXTERIOR-WEATHER-SHIELD-PAINTING | Exterior/weather-shield | Weather-shield finish, primer, labour |
| CALC-CAT-PAINTING-WOOD-DOORS | Wood, doors and joinery coating | Wood primer, enamel/topcoat, labour |
| CALC-CAT-PAINTING-METAL | Metal/steel protective coating | Anti-corrosion primer, protective enamel, labour |
| CALC-SVC-PATTERN-PAINTING-MURALS | Pattern, geometric, stencil and mural | Base paint, decorative medium, masking tape, labour |
| CALC-SVC-MARBLE-EFFECT | Marble effect | System primer, decorative material, specialist labour |
| CALC-SVC-TRAVERTINO | Travertino | System primer, decorative material, specialist labour |
| CALC-SVC-SAVANNA | Savanna | System primer, decorative material, specialist labour |
| CALC-SVC-ROYAL-PALACE | Royal Palace | System primer, decorative material, specialist labour |
| CALC-SVC-VELVET-VELVETO | Velvet/Velveto | System primer, decorative material, specialist labour |
| CALC-SVC-WALL-SCREEDING-PUTTY | Wall putty/screeding | Putty, primer, preparation labour |
| CALC-CAT-POP-CEILINGS | Plain POP ceiling | POP powder, mesh, channels, hangers, screws, labour |
| CALC-CAT-POP-CEILINGS-FEATURE | Feature/stepped ceiling and bulkhead | POP powder, feature channel, board strips, compound, labour |
| CALC-CAT-POP-CEILINGS-CORNICE | Cornice/perimeter moulding | Piece count, adhesive, labour |
| CALC-CAT-POP-CEILINGS-GYPSUM-BOARD | Gypsum board ceiling | Board sheets, channels, screws, tape, compound, insulation, labour |
| CALC-SVC-DRYWALL-GYPSUM-PARTITIONS | Drywall/gypsum partition | Board sheets, studs, tracks, fixings, jointing, insulation, labour |
| CALC-SVC-SUSPENDED-GRID-TILE-CEILING | Suspended grid/tile ceiling | Tiles, runners, cross tees, hangers, perimeter angle, labour |

## Input contracts and calculation basis

Every starter requires the estimator or approved measurement binding to provide the technical inputs used by its formulas. Typical inputs include:

- Measured surface area or linear length, bound from the saved measurement total and unit.
- Coat count and product coverage per litre per coat, for liquid coating systems.
- Product-specific consumption per unit area or per millimetre thickness, for putty and decorative materials.
- Material wastage percentages, explicitly supplied for each material group.
- Board or tile face area, board-face count, stock piece length, support/channel factors, hanger/fixing density, and measured perimeter where relevant.
- Approved labour hours per square metre or linear metre.

The formula definitions are deterministic JSON ASTs. They do not execute SQL, JavaScript, dynamic code, or external expressions. The server validates inputs and executes the formulas. The browser's illustrative calculations are not used as the source of truth.

## Known scope boundaries

These starters calculate quantities from the inputs supplied. They do not currently perform:

- Drawing/PDF scale calibration, polygon or line tracing, or automatic perimeter/feature-edge extraction.
- Manufacturer-specific layout optimisation for stud/runner spacing, tile module layouts, board cutting, sheet optimisation, or offcut recovery.
- Automatic pack rounding, minimum order quantities, price lookup, margin, tax, quotation totals, stock reservation or purchase-order creation.
- Full system-specific multi-layer coating schedules such as engineered corrosion-protection classes, fire-rated assemblies, acoustic assemblies or certified ceiling systems unless those are represented in a separately reviewed calculator version.

For feature ceilings, cornices, suspended ceilings and partitions, use a measured perimeter or feature edge where the detail requires it. Do not infer a perimeter from plan area.

For drywall/partition work, the measured reference area and board face count must be agreed. The sample fixture explicitly counts both board faces for board sheets, fixings and jointing; actual system details may require a different specification.

## Sandbox and approval workflow

1. Select the matching calculator profile in Service Calculator Studio.
2. Load the starter structure. The UI sets the new version to demonstration-only and loads the technical boundary note.
3. Replace illustrative inputs with product-specific consumption, sizes, installation factors and labour data from Davejoe's actual approved sources.
4. Attach traceable evidence references (manufacturer datasheet, technical method statement, approved internal work study, drawing/detail revision, or other acceptable source).
5. Load the illustrative fixture only to check arithmetic. The fixture values are arbitrary and must never be reused as consumption rates.
6. Run a full-output server-side sandbox test with expected values.
7. Submit the non-demo draft only after data and evidence are complete. The database blocks submission without evidence and a passing sandbox run.
8. An authorised technical/management approver reviews the evidence and approves the version. Only then is it eligible to become the active production calculator used by take-off.

Approved versions are immutable. Corrections require a new version and a new approval.

## Quality and security controls

- Company-scoped calculator profiles and versions.
- Existing Calculator Studio permissions for configure, test, submit and approve.
- Server-side formula execution and validation.
- Required input schemas with explicit units, source bindings and numeric limits.
- No technical-rate defaults in starter input definitions.
- All starters stay demonstration-only when first loaded.
- A shared approval gate is appended to every starter's technical note.
- Automated tests check the AST against the declared schema, ensure outputs are unique and supported, and compare every illustrative sandbox result with its expected value.
