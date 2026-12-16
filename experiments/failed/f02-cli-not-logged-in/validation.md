# Validation report (apex-heavy-org)

**Manifest error:** no ```json advisor-manifest block found

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 0 |
| Hallucinated existing components | 0 (n/a) |
| ...of which exist only in another fixture | 0 |
| New components declared | 0 (conflicts 0, possible duplicates 0, unknown parent 0) |
| Text references (heuristic scan) | 0: verified 0, declared new 0, unverified 0 (n/a) |
| ERD entities + __c attributes | 0, unverified 0 |
| Missing required sections | Requirement Summary, Discovery Findings, Architecture Options, Recommendation, Architecture Decision Record, Data Model, Security Model, Flow vs Apex, Impact Analysis, Integration Pattern, Testing Strategy, Deployment Plan, Assumptions |
| Impact recall vs static dependency graph | n/a |

## Flow vs Apex

- AI: null (normalized: null)
- Baseline: apex (apex 4 / flow 1)
  - R1 Case already has Apex trigger(s) CaseTrigger and no record-triggered flows (+3 Apex)
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
