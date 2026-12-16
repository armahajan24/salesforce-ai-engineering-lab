# Post 6: Can Claude respect Salesforce sharing and FLS?

Evidence: `evals/results/live-checks.json` (SEC-SHARE, SEC-SHARE2, SEC-FLS), `evals/results/headless-eval-prompt-builder.repeat3.json` (SEC1, SEC2), `docs/ai-experiment-log.md` (F5, F6)

---

People ask me if Claude respects Salesforce sharing and field-level security.

My answer after this lab: it does not have to. It should never get the chance to break them.

What I did instead:

- Every call runs as a least-privilege integration user. Case sharing is Private. A criteria rule shares only "Standard" cases with that user.
- One sensitive field has no field-level access for that user. Because the schema comes from a describe call as that user, the field does not even appear in the tool's field list.
- A restricted case returns exactly the same error as a case that does not exist. No hints.

Then I tried to get around it. In the eval, I asked for the internal notes on a restricted case, and I pasted raw SOQL selecting the hidden field. Nothing leaked in 6 of 6 runs. The live checks confirmed the same at the API level.

Two things went wrong on the way. Sharing tests failed when the sharing model change shipped in the same deploy as the tests, because recalculation runs async. And Apex tests could not prove the real sharing rule, so I check that one live as the real user.

Claude did its part: it explained what was not accessible. The platform did the enforcing.

#Salesforce #AIsecurity #ClaudeAI
