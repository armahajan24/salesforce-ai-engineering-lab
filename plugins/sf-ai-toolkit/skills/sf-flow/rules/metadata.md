# Flow Metadata XML — Reading Conventions

`*.flow-meta.xml` is a flat list of typed element blocks under the root `<Flow>`,
not a nested tree — the *visual* nesting (loop bodies, decision branches) is encoded
entirely through connector references by element `<name>`, not XML nesting. Read it
as a graph, not a document.

## Element types you'll see

| XML tag | Canvas meaning |
|---|---|
| `start` | Entry point: object, trigger moment, entry filters, and `connector` to the first real element |
| `decisions` | Decision (branches via `rules[].connector`, plus `defaultConnector`) |
| `loops` | Loop (`nextValueConnector` = body entry, `noMoreValuesConnector` = exit) |
| `recordLookups` | Get Records (SOQL) |
| `recordCreates` | Create Records (DML insert) |
| `recordUpdates` | Update Records (DML update) |
| `recordDeletes` | Delete Records (DML delete) |
| `assignments` | Assignment |
| `subflows` | Subflow call |
| `actionCalls` | Action/Apex invocable call |
| `variables` / `constants` / `formulas` / `textTemplates` | Resources (not on canvas, but referenced by name via `{!name}`) |
| `status` | `Draft` / `Active` / `InvalidDraft` |
| `processType` | `AutoLaunchedFlow` (subflow/general), `Flow` (screen flow), record-triggered Flows also use `AutoLaunchedFlow` with a `start.object` set |

## Building the conceptual graph

1. Collect every element (across all the tag types above) keyed by its `<name>`.
2. For each element, collect its outgoing edges: `connector`, `faultConnector`,
   `defaultConnector`, each `rules[].connector`, and for loops specifically
   `nextValueConnector` (→ body) and `noMoreValuesConnector` (→ after-loop).
3. Walk from `start.connector` to produce the "happy path" order for the summary
   diagram.
4. For each loop, walk from its `nextValueConnector` target along `connector` edges
   (ignore `faultConnector` — that's error path, not the loop body) until you reach
   an element whose only path leads back to the loop itself, or a dead end. Every
   element visited this way is "inside" that loop — this is how the analyzer (and
   you, when reviewing by hand) determines DML/Get-Records-in-loop, not by XML
   nesting or canvas coordinates.

## Before modifying an existing Flow

Always render the current-behavior summary (see `SKILL.md` §4 step 1) before
touching metadata — this both catches misunderstandings early and gives the user
something to sanity-check your read of the Flow against.

```
Flow: Case_After_Save
Trigger: Case after update
Entry Conditions: Status changed
Execution:
Start
 ↓
Check Status
 ↓
Get Contact
 ↓
Loop Contacts
 ↓
Update Contact
```

## Preserve on refactor

Unless the user asks otherwise, preserve: `processType`, `status` (don't flip
Draft→Active or vice versa), the Flow's own `label`/API name, and any element name
referenced by something outside the file you're editing (e.g. another Flow's
`subflows` call, an Apex `Flow.Interview` reference, a Process Builder reference) —
grep the repo for the Flow's API name before renaming it.
