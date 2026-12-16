# Post 12 (failure story): my production guard failed open

Evidence: `docs/ai-experiment-log.md` (F8), `app/src/salesforce/client.ts`, `app/test/guard.test.ts`

---

I wrote a guard so my AI tool layer would refuse to talk to a production Salesforce org. It failed open on the first real run.

The original logic, written with an AI assistant:

1. Set a flag: "guard checked". The comment said this was to avoid recursion.
2. Query the Organization object to see if the org is a sandbox or Developer Edition.

Looks harmless. Then I ran it as the least-privilege integration user. That user cannot query Organization at all. The query failed, so the first tool call returned an error.

Every call after that skipped the guard. The flag was already set.

Against my Developer Edition org, nothing bad happened. Against production, the second call would have gone straight through.

The fix: the guard passes only after a positive signal that the org is not production. Either the My Domain host is a develop, sandbox or scratch host, or Organization says sandbox or Developer Edition. Any error is a refusal, every time. I added six unit tests for it, including this exact case.

What I keep from it: "set the flag first" is a classic fail-open pattern. It reads fine in review. A least-privilege user found it in one call. An admin user never would have.

Run your safety checks as the weakest user you have.

#Salesforce #AIsecurity #LessonsLearned
