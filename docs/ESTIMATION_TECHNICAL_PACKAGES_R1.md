# Davejoe Estimation Technical Packages R1 — Integration

## Purpose and compatibility

This is an additive technical-configuration extension to the original Version 4 Estimation Module and its work-package / measurement workflow. It does not replace Version 4 scope, quotation, approval, procurement, stock, labour, equipment, handover, actual-consumption, revision, audit or integration requirements.

The feature is configuration-driven: the executable calculation engine remains stable while service schemas, input definitions, expression trees, consumption rows, unit/pack metadata, site-condition checks, productivity, equipment rules and approved reference material are stored as versioned data.

## Imported package set

| Package | Version/date | Contents | Initial state |
|---|---|---|---|
| PAINT-01 | R3 · 13 Dec 2026 | Painting, surface preparation, wall defects, screeding, decision routes and site-trial method | Draft; pending validation |
| FX-02 | R2 · 14 Dec 2026 | Decorative effects, product-system distinctions, technical decision rules and qualified research candidates | Draft; pending validation |
| CE-03 | R1 · 16 Dec 2026 | Gypsum ceiling, non-load-bearing drywall and exposed T-grid ceiling references, checks and examples | Draft; pending validation |
| Custom Service & Calculator Builder | R1 | One-off project scope and reusable configurable calculator contracts | Draft; pending validation |

The package loader also imports the 27 service calculator schemas. V4-only service definitions with no corresponding issued technical package are explicitly tagged as future-package-pending. Their schema presence does not mean their recipe, productivity or product system is approved.

## Source and status model

Each knowledge/formula version records:
- package code and revision;
- source class (CEO, manufacturer, site trial, assumption, prototype or mixed);
- structured source metadata and evidence references;
- validation state, validating user/time and validation notes;
- a distinct workflow status for draft, testing, pending approval, approved and published versions.

Imported versions are demo-only and pending validation. This keeps source content inspectable and testable without giving it commercial authority. Research references imported from FX-02 remain qualified candidate references, not accepted product specifications.

## Release workflow

1. Import or create a draft version; no default is silently promoted.
2. Technical Officer reviews product/SKU, system, substrate, application method, input units, consumption basis, waste, productivity, safety/QC, evidence and applicability.
3. A service schema must pass at least one server-side sandbox test. The test output and inputs are retained.
4. Technical validation is recorded with specific notes and evidence.
5. Management, as a different user from the validator, approves and publishes the validated version.
6. Commercial calculation is allowed only from approved, non-demo, technically validated versions and their approved, validated references.
7. A change creates a new version and requires re-validation; approved versions and estimate snapshots are not overwritten.

A failing site-condition check or an unresolved technical specification is a hold, not an implicit zero, allowance or automatic fallback.

## Custom services

**One-off project line:** capture a single project's scope, inputs, materials/formulas, labour, equipment, method, QC checks, location and evidence. Keep the entry held until reviewed. It does not automatically create a reusable master service.

**Reusable calculator:** clone/create a versioned schema with typed inputs, geometry/area logic, declarative material expressions, units, pack sizes, waste, trade/productivity, rates, tools/equipment and technical checks. Run sandbox tests, then use the independent Technical Officer and Management release workflow.

Calculator expressions are parsed into a bounded JSON AST. JavaScript `eval`, SQL execution and arbitrary user-supplied code are not supported.

## Future packages

The R1 register reserves extension families for furniture/workshop/woodwork, upholstery, flooring, wall coverings/cladding, doors/joinery and remaining painting/specialist services. These are placeholders only; no recipe or productivity standard is inferred for them. A new technical package can add schema and versioned knowledge records without redesigning or replacing the core engine.

## Non-goals / production boundaries

- The importer does not insert live catalogue prices, supplier quotes or inventory balances.
- It does not use Rehab Global Resources Ltd factory formulations, stock or production cost as Davejoe site estimate data. Intercompany movements require separately identified legal entities and documented prices.
- The importer does not change existing approved estimates or V4 functional requirements.
- The migration in this PR is a proposed migration. It is not applied to the live Supabase project and must be reviewed with the preceding V4 work-package migration before rollout.
- Actual production operation still depends on completing drawing/file handling, real catalogue/SKU mapping, verified price feeds, project inventory integration, stock reservation/issue/return/waste, live workforce scheduling, QC, and site actuals within the original V4 implementation plan.

## Regression coverage

The R1 validation script checks all 27 schemas, parser safety, service-level holds, the V4 500m² paint calculation and stock allocation, exact-SKU consolidation with colour separation, and future-package placeholders. Existing V4 formula and work-package regression scripts remain in the CI workflow.
