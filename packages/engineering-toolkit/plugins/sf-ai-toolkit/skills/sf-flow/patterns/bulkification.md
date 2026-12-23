# Bulkification

The single most important correctness property for a record-triggered Flow: it must
behave correctly and stay under governor limits whether it fires for 1 record or
for 200 (the maximum batch size for a single trigger invocation).

## The pattern

```
Get Records (once, outside any loop)
  ↓
Loop
  ↓
Assignment — add/modify item, then "Add" it to a collection variable
  ↓
(after the loop) Update Records — once, on the whole collection
```

vs. the anti-pattern:

```
Loop
  ↓
Get Record (per iteration)      ← SOQL inside a loop
  ↓
Update Record (per iteration)   ← DML inside a loop
```

At 200 records, the anti-pattern issues 200 SOQL queries and 200 DML statements
where Salesforce allows at most 100 SOQL and 150 DML per transaction — it doesn't
just "run slow," it throws `System.LimitException` for any batch above the limit.

## Checklist when reviewing a loop

1. **No `recordLookups` inside the loop.** If per-item data is needed, either query
   it all before the loop (one `recordLookups` returning a collection, then filter
   in-memory / use a formula) or restructure so the loop iterates the query results
   directly.
2. **No `recordCreates` / `recordUpdates` / `recordDeletes` inside the loop.**
   Instead: inside the loop, use an Assignment to append the record (with its
   changes) to a collection variable via the "Add" operator; after the loop, a
   single `recordCreates`/`recordUpdates`/`recordDeletes` on that collection.
3. **Avoid a Subflow call inside a loop when the subflow itself does DML/queries.**
   If the subflow is pure computation (no DML/SOQL), a loop call is fine but still
   consider whether it can be vectorized. If it does DML per call, that's DML-in-a-
   loop one level removed — refactor the subflow to accept a collection instead.
4. **No nested loops over the same or related collections** where a single loop
   with a map/lookup collection would do — nested loops are usually O(n×m) and a
   sign a `recordLookups` should have prefetched a keyed collection instead.
5. **No duplicate `recordLookups`** for the same object/filter appearing more than
   once in the Flow — fetch once into a variable and reuse it.

## Fixing an existing DML-in-loop Flow (refactor shape)

```
BEFORE                          AFTER
Loop_Contacts                   Get_Contacts (once)
  ↓                               ↓
  Get_Contact (per item)  →     Loop_Contacts
  ↓                               ↓
  Update_Contact (per item)      Assignment: add updated contact
                                  to colContactsToUpdate
                                  ↓
                                (after loop) Update_Records: colContactsToUpdate
```

This is almost always a pure structural change with no behavior difference — safe
to apply even in REFACTOR mode without asking, but still show the before/after
diagram and run the regression test matrix in
[../testing/regression-testing.md](../testing/regression-testing.md) to confirm the
per-record outcome is identical.
