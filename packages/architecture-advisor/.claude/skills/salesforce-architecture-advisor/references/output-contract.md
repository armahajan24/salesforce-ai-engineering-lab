# Output contract

Return ONE Markdown document with these level-2 headings, in this order. The
validator fails a design that is missing any of them.

1. `## Requirement Summary`: restate the requirement in 3 to 6 bullets, including volumes and constraints.
2. `## Discovery Findings`: what already exists that is relevant, by exact API name, and the gaps. Include current automation per affected object.
3. `## Architecture Options`: 2 or 3 options (A, B, C). For each: summary, components, pros, cons, risk.
4. `## Recommendation`: the chosen option and why, in under 150 words.
5. `## Architecture Decision Record`: Title, Status (Proposed), Context, Decision, Alternatives considered, Consequences.
6. `## Data Model (ERD)`: a Mermaid `erDiagram` with existing and new objects. Use API names as entity names (e.g. `Case`, `Escalation_Log__c`) and API names as attribute names.
7. `## Security Model`: object/field access by permission set, sharing, Apex sharing keywords and `WITH USER_MODE`/`AccessLevel`, integration user, how the "who may do what" rules are enforced.
8. `## Flow vs Apex Decision`: the decision per piece of automation, the rule that drove it, and order-of-execution impact.
9. `## Impact Analysis`: every existing component the change touches or that depends on a changed component (tests, permission sets, validation rules, flows, triggers), plus data/migration impact.
10. `## Integration Pattern`: pattern name, sync/async, retry and error handling, idempotency, monitoring. Optional Mermaid `sequenceDiagram`.
11. `## Testing Strategy`: unit, bulk (200+ records), negative, permission, callout-mock and regression tests, with test class names.
12. `## Deployment Plan`: ordered steps, metadata list, pre/post-deployment steps, data backfill, rollback.
13. `## Assumptions and Open Questions`: anything you could not verify.

End with this fenced block (the info string must be exactly `json advisor-manifest`):

```json advisor-manifest
{
  "requirementId": "REQ-001",
  "recommendation": {
    "option": "A",
    "automation": "apex | flow | hybrid",
    "integrationPattern": "short name, e.g. fire-and-forget via platform event"
  },
  "components": [
    { "type": "CustomField", "name": "Case.Escalated__c", "status": "existing", "action": "reuse" },
    { "type": "ApexClass", "name": "CaseEscalationService", "status": "new", "action": "create" }
  ],
  "impacted": [
    { "type": "ApexClass", "name": "CaseServiceTest", "reason": "covers changed method" }
  ]
}
```

Manifest rules:

- List EVERY metadata component the design names, existing or new.
- `type` is one of: CustomObject, CustomField, ApexClass, ApexMethod,
  ApexTrigger, Flow, PermissionSet, NamedCredential, CustomMetadataType,
  CustomMetadataRecord, PlatformEvent, CustomSetting, ValidationRule,
  RecordType, LightningComponentBundle.
- `name` formats: fields `Object.Field`, methods `Class.method`, metadata
  records `Type.Record`, validation rules and record types `Object.Name`.
- `status` is `existing` only if you saw it in the inventory or source.
  Otherwise `new`.
- `action` is one of: reuse, modify, extend, create, deprecate.
- For new automation (trigger, flow) add `"object": "<ObjectApiName>"`.
- `impacted` lists existing components affected but not changed.
