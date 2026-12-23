# Validation report (flow-heavy-org)

| Metric | Value |
|---|---|
| Existing-component claims (manifest) | 20 |
| Hallucinated existing components | 0 (0.0%) |
| ...of which exist only in another fixture | 0 |
| New components declared | 17 (conflicts 0, possible duplicates 0, unknown parent 0) |
| Text references (heuristic scan) | 51: verified 32, declared new 17, unverified 2 (3.9%) |
| ERD entities + __c attributes | 26, unverified 0 |
| Missing required sections | none |
| Impact recall vs static dependency graph | 6/6 (100.0%) |

## Unverified text references

- ApexClass `OpsAlertRetrySchedulableTest`
- NamedComponent `Case_Deescalate`

## Impact items from the dependency graph

- [x] ApexClass:OpsAlertCalloutActionTest (depends on ApexMethod OpsAlertCalloutAction.send)
- [x] Flow:Ops_Alert_Event_Handler (depends on ApexMethod OpsAlertCalloutAction.send)
- [x] Flow:Case_After_Save_Escalation_Actions (automation on Case)
- [x] Flow:Case_Before_Save_Mark_Responded (automation on Case)
- [x] Flow:Case_Before_Save_Set_Response_Due (automation on Case)
- [x] Flow:Case_Scheduled_Response_Check (automation on Case)

## Flow vs Apex

- AI: hybrid (normalized: hybrid)
- Baseline: flow (apex 1 / flow 4)
  - R1 Case already has record-triggered flow(s) Case_After_Save_Escalation_Actions, Case_Before_Save_Mark_Responded, Case_Before_Save_Set_Response_Due and no triggers (+3 Flow)
  - note: scheduled flow(s) on Case: Case_Scheduled_Response_Check
  - R2 time-based condition (+1 Flow)
  - R4 peak volume 50000/day (+1 Apex)
  - R5 callout: async either way (no points)
