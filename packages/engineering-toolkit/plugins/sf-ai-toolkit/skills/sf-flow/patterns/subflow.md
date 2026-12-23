# Reusable Subflows

A subflow is an autolaunched Flow (`processType = Flow`, no `start.object`/
`triggerType`) called via a `<subflows>` element. It exists to give one business
responsibility a name, inputs, outputs, and independent testability.

## When to extract one

- The same logic block (a Get + Decision + Update, a notification send, a task
  creation) appears in **two or more** places — extract instead of duplicating.
  This is the "duplicated business logic" anti-pattern.
- A single record-triggered Flow has grown multiple distinct responsibilities (see
  [orchestrator.md](orchestrator.md)) — extract each responsibility.
- The logic is independently meaningful and likely to be reused later (e.g.
  `Get_Account_Details`, `Create_Followup_Task`, `Send_Customer_Notification`).

Don't extract a subflow for a one-off, single-use block just to look modular — that
adds an interview boundary, an extra element to navigate, and input/output
variables to maintain for no reuse benefit.

## Interface contract

Every subflow must declare its inputs and outputs explicitly as flow variables with
`isInput`/`isOutput` set — never rely on implicit global variable access across the
subflow boundary.

```xml
<!-- Input -->
<variables>
  <name>recCase</name>
  <dataType>SObject</dataType>
  <objectType>Case</objectType>
  <isCollection>false</isCollection>
  <isInput>true</isInput>
  <isOutput>false</isOutput>
</variables>

<!-- Output -->
<variables>
  <name>varTaskId</name>
  <dataType>String</dataType>
  <isCollection>false</isCollection>
  <isInput>false</isInput>
  <isOutput>true</isOutput>
</variables>
```

Document the contract at the top of the subflow's `<description>`:
`Inputs: recCase (Case). Outputs: varTaskId (String, Id of created Task, blank if
none created).`

## Naming examples

```
Get_User_Context
Get_Account_Details
Create_Followup_Task
Update_Case_Status
Send_Customer_Notification
```

Verb-first, object-second, matching what it *does* — not `Case_Helper_1`.

## Fault handling ownership

A subflow that performs DML should have its own fault connector(s) (see
[error-handling.md](error-handling.md)) rather than assuming the caller will catch
failures — a `<subflows>` call element can have a `faultConnector` too, but by the
time control returns to the caller, the subflow's own DML has already succeeded or
failed; handle it at the point of failure.
