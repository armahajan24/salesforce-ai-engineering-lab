---
name: sf-agentforce
description: Design and review Agentforce agent actions backed by Apex/Flow - @InvocableMethod/@InvocableVariable with planner-quality labels and descriptions, bulk-safe and user-mode actions, topic and instruction design, prompt template grounding, trust-layer and data exposure review, agent testing. Use for "Agentforce action", "agent topic", "invocable method for an agent", "prompt template", "why does the agent pick the wrong action".
---

# Agentforce actions and topics

Scope: the *code and metadata* an agent calls. For scaffolding agents with Agent Script /
the Agentforce DX workflow, prefer the official `agentforce-adlc` plugin or the `sf agent`
CLI commands if available. This skill hardens what those actions do.

## Actions (Apex)

The planner chooses actions and fills inputs **from labels and descriptions**. The
analyzer flags missing ones (`invocable-missing-description`, `invocable-variable-missing-description`).

```apex
public with sharing class CaseActions {
    public class Request {
        @InvocableVariable(label='Case Id' description='Id of the case to escalate' required=true)
        public Id caseId;
    }
    @InvocableMethod(label='Escalate Case'
        description='Escalates one or more cases to tier 2. Use when the customer asks for a supervisor or the case is older than 48 hours. Returns the new owner queue name.')
    public static List<String> escalate(List<Request> requests) { /* bulk: one query, one DML */ }
}
```

Rules:
1. **Description = when to use + what it returns.** Distinguish it from neighbouring actions.
2. **Bulk-safe**: invocables receive a `List`; no SOQL/DML per element.
3. **User mode**: the agent acts as the running user. Use `WITH USER_MODE` and
   `as user` DML so the agent cannot read or write beyond that user's access.
4. **Minimal outputs**: return only fields the conversation needs. Everything returned
   can be shown to the user and goes to the LLM.
5. **Deterministic errors**: return a clear failure message rather than throwing raw
   exceptions the planner cannot interpret.

## Topics and instructions

- One job per topic. Its scope says what it does *and does not* do.
- Instructions are testable statements ("Always confirm the case number before escalating"),
  not personality prose.
- Keep the number of actions per topic small; overlapping descriptions cause mis-routing.

## Test before trusting

- Apex unit tests for every action (see `sf-testing`), including a `System.runAs` test.
- Agent tests (`sf agent test` / Testing Center) with utterances for each action, plus
  negative utterances that must NOT trigger it. Record actual pass rates; do not estimate.

## Review checklist

- [ ] Every invocable method and variable has a label and description (analyzer clean)
- [ ] Actions are `with sharing` / user mode; no `without sharing` without written justification
- [ ] No PII returned beyond need; trust-layer masking settings reviewed
- [ ] Topic scopes do not overlap; negative test utterances exist
