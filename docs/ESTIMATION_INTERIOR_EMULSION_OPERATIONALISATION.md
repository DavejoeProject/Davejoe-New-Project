# Interior wall emulsion calculator — staged baseline

## Scope delivered by migration

- Stages the two legacy Davejoe inventory materials, Emulsion (standard) and Primer Emulsion, in the company-scoped Estimation catalogue as litre-based materials.
- Preserves the historic Rehab Global Resources Ltd label as the legacy supplier/brand field. The exact manufacturer, SKU, pack size and technical specification remain unverified.
- Adds draft Technical Library knowledge records for the CEO-stated emulsion coverage benchmark, primer coverage pending, coat policy, wastage pending and labour productivity pending.
- Adds calculator v1 as a **draft / demo-only** version. Its finish, primer and labour inputs are required and have no defaults. The two material outputs are linked to their corresponding catalogue entries.
- Does not create prices, approve knowledge, approve or publish the calculator, set an active version, or create a production BOQ.

## Supported technical facts

The Davejoe Technical Addendum 01 / PAINT-01-r3-draft file records:
- Regular emulsion: 8 m²/L/coat, explicitly described as a CEO-stated baseline.
- Finish coats: normally 2–3.
- Primer: normally one coat; two only where an undercoat/stain-blocking system requires it.
- Exact primer coverage is pending.
- Material wastage and wall-painting productivity require field validation.

These figures are draft internal knowledge, not manufacturer TDS values or independently validated performance for the Rehab-labelled legacy products.

## Release conditions still outstanding

1. Photograph the front and back labels of the exact emulsion and primer containers in use.
2. Confirm manufacturer, full product name/SKU, pack size, batch/lot and current local TDS/SDS.
3. Confirm manufacturer coverage, permitted dilution, recommended coats, substrate limits, recoat intervals and application method.
4. Run at least three comparable accepted site trials for each product/system and coat build. Record measured area, quantities issued/returned/consumed, product batch, surface condition, coats, direct application person-hours, waste/residue, quality acceptance and rework.
5. Have the Davejoe Technical Officer review the evidence and have the authorised approver publish new immutable knowledge/calculator versions.
6. Only then add approved current unit prices and use the production measurement-to-BOQ workflow.

## Sandbox fixture

The calculator's existing illustrative starter fixture is retained strictly for arithmetic testing: 100 m², 2 finish coats at 10 m²/L/coat with 5% finish allowance; 1 primer coat at 12 m²/L/coat with 8% primer allowance; 0.04 h/m² labour. Expected output is 21 L finish, 9 L primer and 4 labour hours. These are synthetic test values, not Davejoe rates or a coating specification.
