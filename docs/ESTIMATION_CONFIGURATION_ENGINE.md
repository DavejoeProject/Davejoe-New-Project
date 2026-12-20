# Davejoe Estimation & Technical Standards Engine

## Architecture boundary

This module deliberately separates two independent change streams:

1. **Software capability** — service catalogue UI, safe formula evaluation, test execution, estimate workflow, versioning, approvals, access control and integrations.
2. **Davejoe technical knowledge** — approved consumption rates, brands/specifications, installation methods, wastage, labour/productivity benchmarks, furniture templates, cutting parameters, tools and site-condition rules.

Technical personnel can create and test new knowledge/formula versions through the application. A developer is not required to change the formula engine when these operational standards are updated.

## Configuration lifecycle

Draft → Testing → Pending approval → Approved → Published/current.

Approved formula and technical-knowledge versions are immutable. A change creates another version. An estimate stores the selected formula and knowledge version references, inputs, line-item/quantity snapshot and revision. Approval freezes the estimate; changes require a new estimate revision. The historical version chain remains attached to the earlier estimate.

## Formula language

Formula definitions are declarative JSON trees. The evaluator does not execute JavaScript, SQL, eval, Function constructors, or database expressions. Supported operators include:

- Numeric: const, input, add, subtract, multiply, divide, min, max, ceil, floor, abs, round.
- Decisions: if, gt, gte, lt, lte, eq, neq.

The same declarative formula language is implemented in both TypeScript (for previews and deterministic unit tests) and a server-side PostgreSQL evaluator (the source of truth for saved tests and estimates). Saved test runs are created through an authenticated RPC that validates the configured input schema, evaluates the formula, and records actual/expected results and the runner. Estimate creation is also server-side: the RPC calculates the quantity, resolves linked technical versions, and snapshots the exact formula, input schema, input values, and technical definitions. Direct authenticated inserts into estimate and test-run tables are revoked.

Limits on nesting and argument count constrain expressions. Division by zero, missing inputs, input-schema mismatches, unsupported operators and non-finite results fail closed.

Example only (not an approved Davejoe production standard):

```json
{
  "op": "divide",
  "args": [
    {
      "op": "multiply",
      "args": [
        { "op": "input", "key": "area_m2" },
        { "op": "input", "key": "coats" }
      ]
    },
    { "op": "input", "key": "coverage_m2_per_litre" }
  ]
}
```

The example demonstrates how a future painting formula can be represented. Its input values and results must remain DEMONSTRATION ONLY until Davejoe supplies and approves product-specific coverage and site/process standards.

## Security model

- Rows are company-scoped and protected by PostgreSQL RLS.
- A caller needs Davejoe company access and the relevant `estimation.*` permission.
- Management and Executive Director receive all estimation permissions initially.
- Technical receives view/configure/test/submit, but not approval or pricing.
- Admin and CRM Sales receive view/create.
- Procurement and Accounts receive view/pricing.
- Commercial catalogue prices and estimate totals reside in separate tables guarded by `estimation.pricing.view`.
- Approval events are append-only.
- Approved formula/knowledge versions and estimates cannot be edited or deleted.
- Estimate creation and formula test execution are server-authoritative RPCs; clients cannot directly write estimate or test-run records.
- Internal formula evaluation and input validation helpers are not executable by authenticated end users.
- Cross-company relationships are rejected by database triggers.

Additional roles can be granted the granular permissions through the existing Roles & Permissions workspace.

## Existing-system integrations

The database model references existing Davejoe projects and service requests, and is designed to feed approved material requirements, procurement, project costing and quotation/contract workflows. The new estimation subsystem does not replace existing projects, service requests, materials, workforce or client quotation/contract tables. It provides the safe quantity-calculation and frozen technical snapshot foundation; commercial line-item costing, labour/material procurement breakdowns, furniture cut-list optimization and final quotation publishing remain follow-on integrations requiring the V4 workflow reference and approved Davejoe technical inputs.

## Technical knowledge onboarding checklist

For each service/sub-service, capture and approve:

- Measurement rules, units, inclusions and exclusions.
- Brand/product and technical specification, including source evidence and date checked.
- Preparation and installation method/sequence.
- Material consumption and pack/coverage assumptions.
- Wastage allowance and when it applies.
- Artisan/team composition, productivity unit and labour rate.
- Tools, equipment, accessories and consumables.
- Site conditions that change the method, rate or quantity.
- Minimum/maximum values, tolerances, test cases and QC criteria.

Do not publish a standard until a technical owner submits it, the required test suite passes, and an authorised approver records approval.

## Version 4 functional reference

The Davejoe Estimation Studio V4 HTML prototype has now been supplied and studied. Its six engines, 27 declarative service schemas, specialised painting / ceiling / POP / furniture calculators, detailed estimate lifecycle, role boundaries, drawing take-off, cutting/offcut workflows, stock allocation, actual consumption and acceptance tests are documented in [ESTIMATION_V4_FUNCTIONAL_REFERENCE_AND_PARITY_AUDIT.md](./ESTIMATION_V4_FUNCTIONAL_REFERENCE_AND_PARITY_AUDIT.md).

The separately supplied Rehab Factory Inventory & Customer Service Dashboard specification is not the V4 estimator. It is an adjacent integration reference only. Davejoe and Rehab Global must retain distinct company/legal-entity inventory, costing and transaction records; internal Davejoe orders must be identified as intercompany activity rather than silently merged into Rehab stock.

This branch is the initial configuration/versioning foundation, not yet full V4 functional parity. The parity audit records the outstanding production work. V4's localStorage role switcher, illustrative rates, browser-only attachments, simulated stock/offcut reservations and heuristic cutting layout are prototype behaviour, not production requirements to copy literally. Implement the workflows in the existing secured Davejoe application and replace demonstration values with independently approved technical configurations as they become available.
