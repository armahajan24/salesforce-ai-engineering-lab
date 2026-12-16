# Validation report (flow-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 9 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 28 (conflicts 0, possible duplicates 0, unknown parent 0) |
| Text references (heuristic scan) | 44: verified 24, declared new 18, unverified 2 (4.5%) |
| ERD entities + __c attributes | 29, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 0/0 (n/a) |

## Unverified text references

- CustomField `ERP_Sync_Config__mdt.Batch_Size__c`
- BareCustomName `Max_Callouts_Per_Run__c`

## Flow vs Apex

- AI: hybrid (normalized: hybrid)
- Baseline: apex (apex 2 / flow 0)
  - R1 no record automation on Account yet (no points)
  - R3 complex logic (+2 Apex)
  - R5 callout: async either way (no points)
