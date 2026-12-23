# Validation report (flow-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 6 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 30 (conflicts 1, possible duplicates 0, unknown parent 0) |
| Text references (heuristic scan) | 32: verified 6, declared new 25, unverified 1 (3.1%) |
| ERD entities + __c attributes | 18, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 0/6 (0.0%) |

## Manifest findings

- **CONFLICT_ALREADY_EXISTS** CustomField `Account.Customer_Tier__c`

## Unverified text references

- NamedComponent `Can_Deescalate_Case`

## Impact items from the dependency graph

- [ ] Flow:Case_After_Save_Escalation_Actions (automation on Case)
- [ ] Flow:Case_Before_Save_Mark_Responded (automation on Case)
- [ ] Flow:Case_Before_Save_Set_Response_Due (automation on Case)
- [ ] Flow:Case_Scheduled_Response_Check (automation on Case)
- [ ] PermissionSet:Service_Agent (depends on CustomObject Case)
- [ ] PermissionSet:Service_Lead (depends on CustomObject Case)

## Flow vs Apex

- AI: hybrid (normalized: hybrid)
- Baseline: flow (apex 1 / flow 4)
  - R1 Case already has record-triggered flow(s) Case_After_Save_Escalation_Actions, Case_Before_Save_Mark_Responded, Case_Before_Save_Set_Response_Due and no triggers (+3 Flow)
  - note: scheduled flow(s) on Case: Case_Scheduled_Response_Check
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
