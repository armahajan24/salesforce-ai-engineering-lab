# Test-Driven Flow Development & Regression Testing

## CREATE: requirement → tests → design

```
Requirement
     ↓
Acceptance Criteria
     ↓
Test Scenarios
     ↓
Flow Design
     ↓
Flow Metadata
     ↓
Validation
     ↓
Testing
```

Write the test scenarios **before** designing the Flow. This surfaces edge cases
(duplicate triggers, bulk volume, missing related data, failure paths) while
they're cheap to design around, not after the metadata is already written.

### Example

Requirement: *"When an Opportunity becomes Closed Won, create a follow-up Task for
the Opportunity Owner."*

```
Test 1 — Opportunity changes Prospecting → Closed Won
  Expected: 1 Task created, assigned to OwnerId.

Test 2 — Opportunity changes Closed Won → Closed Won (e.g. an unrelated field edit)
  Expected: No duplicate Task. (Proves the recursion/changed-field guard.)

Test 3 — 200 Opportunities become Closed Won in one bulk operation
  Expected: 200 Tasks created, no Flow/DML/SOQL limit exceptions.
  (Proves bulkification.)

Test 4 — Opportunity remains Prospecting (unrelated field changes)
  Expected: No Task created. (Proves entry conditions are correctly scoped.)

Test 5 — Task creation fails (e.g. OwnerId inactive/missing)
  Expected: Fault path executes (logs/handles the error, does not silently swallow
  or throw an unhandled Flow interview fault).
```

Design the Flow only after these are written, then implement each as a Flow Test
scenario (see [flow-testing.md](flow-testing.md)) alongside the metadata.

## REFACTOR: capture existing behavior before changing anything

```
Existing Flow
     ↓
Understand Existing Behavior   (read the metadata, produce the plain-English diagram)
     ↓
Capture Tests                  (write Flow Test scenarios against CURRENT metadata)
     ↓
Refactor
     ↓
Run Tests                      (same scenarios, against NEW metadata)
     ↓
Compare Behavior                (all scenarios must produce identical outcomes)
```

**Critical principle: refactoring must not change observable business behavior
unless the user explicitly asked for a behavior change.** If a scenario's expected
outcome differs before vs. after and that wasn't explicitly requested, that's a
regression — stop and flag it rather than reporting success.

## Behavioral test matrix (use for every REFACTOR)

| Scenario | Existing Behavior | Expected After Refactor |
|---|---|---|
| (primary trigger condition met) | ... | same |
| (trigger condition not met) | ... | same |
| Bulk update (200 records) | ... | same *(and now provably limit-safe if it wasn't)* |
| Missing/invalid related data | ... | same |
| Action/DML failure | ... | same *(or improved, if adding fault handling was part of the ask)* |

Fill in "Existing Behavior" from reading the current metadata (don't guess), run the
same inputs against the refactored metadata (via Flow Tests where possible, or by
tracing the new metadata by hand if no org/CLI is available), and only report the
refactor complete when every row matches — call out explicitly any row that
intentionally changed because the user asked for a behavior change, and any row
that's a genuine improvement (e.g. new fault handling) that wasn't strictly asked
for but is a direct consequence of fixing an anti-pattern the user did ask about.
