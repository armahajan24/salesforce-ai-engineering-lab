# Recursion Protection

A record-triggered Flow can re-invoke itself (directly or via another automation)
when it writes to the same object it triggers on. Left unguarded, this either loops
until Salesforce's recursion-depth limit throws, or silently re-runs logic that
should only fire once.

## Where recursion risk comes from

- The Flow's `start.object` is updated by a `recordUpdates` element **inside the
  same Flow** (most common — updating the triggering record from an after-save
  Flow).
- The Flow's `start.object` is updated by a *different* automation (another Flow,
  a trigger, a Process Builder process) that this Flow's entry conditions don't
  guard against.
- A Subflow called from this Flow updates the same object type.

## Guard pattern

Add a condition — on `start.filters` if possible, otherwise as the first Decision —
that only lets the Flow proceed when the specific field(s) it cares about actually
changed:

```xml
<!-- Conceptually: only run when Status just became "Closed Won" -->
<filters>
  <field>StageName</field>
  <operator>EqualTo</operator>
  <value><stringValue>Closed Won</stringValue></value>
</filters>
```

Combined with `recordTriggerType = Update`, Salesforce Flow's own before/after
values (`{!$Record.Field__c}` vs `{!$Record__Prior.Field__c}`) give the
ISCHANGED-equivalent check — always prefer expressing "did X change" via a
before/after comparison over a value-only filter when the concern is re-entry
rather than initial state:

```
{!$Record.StageName} = "Closed Won" AND {!$Record__Prior.StageName} != "Closed Won"
```

This is what actually prevents re-entry: on the second, self-triggered pass,
`$Record.StageName` will already equal `$Record__Prior.StageName` (both "Closed
Won"), so the filter is false and the Flow doesn't re-run its body.

## What to check when reviewing

1. Does any `recordUpdates` in this Flow (or a subflow it calls) target the same
   object as `start.object`?
2. If yes, does `start.filters` (or the first Decision) include a before/after
   comparison on the field(s) that update touches?
3. If no guard exists, flag it as **HIGH** — "recursion risk: Flow updates
   `{start.object}` without a changed-field guard, and could re-trigger itself
   indefinitely under certain field-update chains."
4. Don't flag recursion risk for updates to a **different** object than
   `start.object` (updating a Contact from a Case-triggered Flow can't recurse into
   the Case Flow) unless that other object has its own Flow that writes back to
   this one — a cross-object cycle is worth calling out but is a design smell to
   raise with the user, not something to silently "fix."
