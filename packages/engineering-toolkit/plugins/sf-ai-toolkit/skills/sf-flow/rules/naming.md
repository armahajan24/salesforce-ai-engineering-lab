# Naming Conventions (configurable)

Defaults below apply unless overridden in `.claude/flow-config.yaml` under
`flow_rules.naming`. When a repo's existing Flows consistently use a different
convention, follow the existing convention for that repo instead of these defaults
and mention the discrepancy rather than silently mixing styles.

## Flows (record-triggered)

```
<Object>_Before_Save
<Object>_After_Save
```

Examples: `Case_Before_Save`, `Case_After_Save`, `Opportunity_After_Save`.

## Subflows

`<Object>_<Verb>_<Noun>`, describing what it does, not an implementation detail:

```
Case_Get_Knowledge
Case_Create_Followup
Account_Update_Risk
Get_User_Context
Send_Customer_Notification
```

## Variables

| Kind | Prefix | Example |
|---|---|---|
| Scalar variable | `var` | `varCaseId`, `varErrorMessage` |
| Collection variable | `col` | `colCasesToUpdate`, `colContacts` |
| Record (SObject) variable | `rec` | `recCase`, `recAccount` |
| Record collection variable | `col` + plural noun | `colCases` |
| Constant | `const` | `constClosedStatus` |
| Formula | `formula` | `formulaIsHighPriority` |
| Text template | `tpl` | `tplNotificationBody` |

Casing: `camelCase` for the part after the prefix, matching
`flow_rules.naming.variables`.

## Elements (nodes on the canvas)

Use `PascalCase_With_Underscores` describing the action, not `Step1`/`Assignment_3`:

```
Get_Open_Cases
Loop_Cases
Update_Account_Risk_Score
Decision_Is_Closed_Won
```

## Applying this when reviewing

Flag **LOW/INFO** for element or variable names that are generic
(`Assignment1`, `tempVar`, `x`) or don't match the configured prefix convention.
Don't rename working elements as a side effect of an unrelated fix — renaming an
element changes every connector that references it by name and can produce a large,
noisy diff; only rename as part of an explicitly requested refactor, and call out
the blast radius (how many connectors change) before doing it.
