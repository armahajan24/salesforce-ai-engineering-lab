# Fault Handling

Any element that can fail at runtime for reasons outside the Flow's control
(`recordCreates`, `recordUpdates`, `recordDeletes`, `actionCalls`, `subflows` that do
DML) should have a fault connector — per `flow_rules.require_fault_paths` in
`flow-config.yaml` (default: `recommended`, not `required`).

```
Action / DML element
   |
   +---- (default connector) Success → Continue
   |
   +---- (faultConnector) Fault → Error Handler
```

## Reusable error handler subflow

For a project with more than a couple of Flows doing meaningful DML, a shared
handler avoids re-building the same "log + notify" logic per Flow:

```
Flow_Error_Handler   (autolaunched subflow)
Inputs:
  - varFlowName      (String)
  - varRecordId      (String)
  - varErrorMessage  (String)
  - varElementName   (String)
Behavior:
  - Create a record of the error (e.g. a custom object, or Apex logging action)
  - Optionally send a notification to an owner/admin
Outputs: none (fire-and-forget)
```

Wire every meaningful DML/action element's `faultConnector` to a call to
`Flow_Error_Handler`, passing `{!$Flow.FaultMessage}` as `varErrorMessage` and
`{!$Flow.CurrentStage}`/the element's own name as `varElementName` (Flow exposes
the failing element's fault message via `$Flow.FaultMessage`).

## When to skip it

Don't force fault handling onto:
- Assignments, Decisions, Loops — they don't have fault-prone external effects.
- A trivially small Flow (a handful of elements, one DML, low blast radius) where
  `require_fault_paths` is `recommended` rather than `required` — note the
  recommendation but don't block on it.

## When reviewing

Flag **MEDIUM** for a `recordCreates`/`recordUpdates`/`recordDeletes`/`actionCalls`/
`subflows` element with no `faultConnector` when `require_fault_paths` is
`recommended` or `required`; flag nothing when it's `off`.
