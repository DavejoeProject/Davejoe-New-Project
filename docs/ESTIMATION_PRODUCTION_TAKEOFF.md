# Production project take-off engine

## Scope of this delivery

This is the first production vertical slice for Estimation V4. It connects an estimate's saved work measurements to the explicitly selected calculator/work method for each measured item, runs those approved calculators on the database, preserves the calculation trace, and creates a consolidated quantity-only BOQ.

It extends the existing Estimation module. It does not replace the module, the calculator engine, or the existing approval workflow.

## Preconditions

A run is permitted only when all of the following are true:

- The caller is authenticated, has the \`estimation.create\` permission, and has access to the estimate's company.
- The estimate is a non-demonstration draft or returned revision.
- At least one measurement exists for the estimate.
- Every measurement has an active service, an explicitly selected calculator profile belonging to that same company and service, and a positive total quantity.
- A service may have multiple active calculator profiles to represent distinct work methods. The measurement records which profile it uses; archived profiles cannot be selected for new take-offs.
- The selected profile points to an approved, non-demonstration calculator version with technical evidence.
- The migration backfills only scope-editable legacy estimates (statuses `draft`, `pending_approval` or `rejected`, with workflow stages `draft` or `technical_review`), and only when exactly one active calculator profile exists for that service. Ambiguous legacy measurements remain unassigned and can be assigned a work method while the estimate is editable. Approved/released historical estimates are not rewritten.
- The calculator's required inputs validate and each output formula returns a finite, non-negative quantity.
- Any referenced catalogue item is active, belongs to the same company, and has a matching unit.
- Any linked technical-knowledge version is approved, non-demonstration, and in the same company/service scope.

The full run executes in one database transaction. Any invalid measurement or calculator aborts the whole run; the system does not save a partial BOQ.

## Measurement input bindings

A calculator version's \`input_schema\` may declare a \`source\` for fields derived directly from the saved measurement:

| Source | Type | Meaning |
|---|---|---|
| \`measurement.gross_quantity\` | number | Gross measured quantity |
| \`measurement.excluded_quantity\` | number | Excluded quantity |
| \`measurement.net_quantity\` | number | Gross less exclusions |
| \`measurement.total_quantity\` | number | Net quantity multiplied by repeat count |
| \`measurement.repeat_count\` | number | Number of repeated identical locations |
| \`measurement.unit_of_measure\` | string | Measurement unit |
| \`measurement.measurement_type\` | string | Wall area, floor area, length, count, etc. |
| \`work_package.name\` | string | Linked work-location name |
| \`work_package.type\` | string | Building, floor, room, phase, section, zone or other |
| \`measurement.calculation_inputs.<key>\` | declared type | A named value captured in the measurement's Calculator inputs JSON |

A field without \`source\` is populated from \`measurement.calculation_inputs\` using its schema key. An optional \`default\` is applied when the value is absent. Required fields, types, numeric bounds and source compatibility are validated before calculator execution.

When a numeric source is a measured quantity and the schema declares a \`unit\`, that unit must exactly match the saved measurement unit. No implicit unit conversion is performed.

Example input schema:

\`\`\`json
[
  {
    "key": "area_m2",
    "type": "number",
    "unit": "m²",
    "required": true,
    "source": "measurement.total_quantity"
  },
  {
    "key": "coats",
    "type": "number",
    "required": true,
    "min": 1
  },
  {
    "key": "coverage_m2_per_litre",
    "type": "number",
    "unit": "m²/L",
    "required": true,
    "min": 0.0001
  }
]
\`\`\`

The measurement form stores \`coats\` and \`coverage_m2_per_litre\` in its Calculator inputs JSON. The saved area and unit remain the source of truth for \`area_m2\`.

## Calculator output contract

Every output definition needs a unique \`key\`, a \`label\`, an \`output_type\`, a \`unit\`, and a safe formula tree. Supported resource types are \`material\`, \`accessory\`, \`labour\`, \`equipment\`, \`consumable\`, and \`waste\`.

A catalogue-backed output must reference an active catalogue item in the same company. If that catalogue item declares a unit, it must match the output unit. Outputs may link approved technical-knowledge versions through \`knowledge_version_refs\`.

## Snapshots and consolidation

The RPC creates:

- An immutable take-off run with an incrementing run number and idempotency key.
- A per-measurement output record containing the calculator/version, input snapshot, output formula definition, evidence references, catalogue identity/specification snapshot and calculated quantity.
- A consolidated BOQ for that run.

Catalogue-backed outputs consolidate only when catalogue item ID, resource type and unit match exactly. Outputs without a catalogue identity remain separate by service, output key, resource type and unit. No automatic unit conversion or substitution occurs.

The same request key returns the same completed run rather than creating a duplicate. A new request key creates a new immutable run. Approved estimate revisions cannot be recalculated; start a new estimate revision for a changed scope.

## Security controls

- All three snapshot tables have RLS enabled and company-scoped SELECT policies requiring \`estimation.view\`.
- Authenticated clients have SELECT only; direct INSERT, UPDATE and DELETE privileges are revoked.
- The write RPC is \`SECURITY DEFINER\`, fixes \`search_path\`, checks \`auth.uid()\`, \`estimation.create\`, and company access, and locks the estimate row before allocating a run number.
- The RPC rechecks that the selected calculator belongs to the measurement's company/service and is active, then validates calculator status, demonstration flags, technical evidence, catalogue ownership/unit, active knowledge-version approval and formula output validity on the server.
- Take-off records are append-only. A run has one controlled transition from \`building\` to \`completed\`; detail and BOQ records cannot be updated or deleted.
- Request keys are unique per company and estimate.
- No catalogue price, client selling price or margin is copied into the BOQ snapshot.

## Not included in this slice

This BOQ is a quantity calculation, not yet a complete priced estimate. The following remain separate delivery phases:

1. Automatic dimensional formulas and drawing/PDF tracing.
2. Project-level pack rounding, minimum order rules and stock allocation.
3. Labour productivity, crew scheduling, equipment duration and site allowances where not already modelled as calculator outputs.
4. Commercial costing, overhead, contingency, margin, discounts, tax and quotation presentation.
5. Inventory reservations, purchasing, issue/consume/return/waste transactions and actual-versus-estimated variance.
6. Furniture component generation, sheet/linear cutting optimisation and offcut management.

The calculator formulas and technical standards must be supplied and approved by Davejoe. The system deliberately does not seed invented product coverage, consumption rates, labour rates or prices.

## Deployment and verification

Apply this migration after the existing Estimation calculator and measurement migrations. Run the Estimation module validation workflow and database security/performance advisors after applying it. Before enabling production usage, configure and approve the actual calculator versions and run the documented acceptance cases with Davejoe technical staff.