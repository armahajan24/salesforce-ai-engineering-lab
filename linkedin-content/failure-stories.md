# Five failure stories

A spare one is at the end.

## 1. The safe function that wasn't

My analyzer skipped every call to `Database.queryWithBinds`. Binds are safe, so why check?

Then I planted a defect in my own app: a query that uses binds for one value and glues another one in with a plus sign. The analyzer said nothing.

While fixing that, I found a second hole. `Database.query(q, AccessLevel.USER_MODE)` was missed too, because the rule expected one argument and got two.

User mode limits what a query can return. It does not stop someone from changing the query.

I had trusted the name of a function instead of looking at what goes into it. I only found out because I attacked my own tool.

*Evidence: log L9, `fixtures/apex/InjectionController.cls`*

## 2. My tests failed, and they were right

Twelve Apex tests, six red. The code was fine.

The tests ran as me, the admin who deploys. But deploying a field does not give the admin access to it, and my code runs in user mode. So Salesforce said no.

The quick fix is system mode. I didn't take it. Now each test creates a user with exactly the permission set I ship.

If someone removes a field permission next year, a test fails. Before, a user would have found it.

*Evidence: log L6, `SrmTestUsers.cls`*

## 3. Zero out of six

I built an Agentforce agent, published six articles and asked six questions. It answered none of them from Knowledge.

It did not invent anything either. It said it could not help. For a support agent, that is the better way to fail.

I had assumed that publishing articles was enough. From what I have read since, the standard action reads from a data library attached to the agent, and mine had none. I have not tested that yet, so the score stays 0 of 6.

*Evidence: `packages/headless-ai/evals/results/agentforce-knowledge.json`, log L13*

## 4. Moving a folder changed my results

I merged four repositories and re-ran the old experiments to be sure nothing had changed. The totals were identical. Three files were not.

The reason was boring: a path in a stack trace. npm keeps packages in a different folder in a workspace.

Harmless this time. But if I had compared only the totals, I would never have known. CI now re-scores the old results and fails on a single changed byte.

*Evidence: log L1, `.github/workflows/ci.yml`*

## 5. "No tests found" looked like a result

I wrote a script that breaks a component and checks that a test fails. The first run crashed.

The folder was called `.work`. On Windows the path contains `\.`, and the test runner read that as an escaped dot. It found no tests.

The crash was luck. If my script had treated "no failing tests" as "defect not detected", I would have published a wrong number and blamed the tests.

Now no output is an error. A measuring tool has to know the difference between zero and nothing.

*Evidence: log L11*

## Spare: twenty green tests, nineteen holes

My guard stops an AI agent from running Salesforce commands against the wrong org. It had twenty tests, all green.

Then I asked a second AI agent to attack it. It came back with nineteen commands that went straight through. Put `timeout 60` in front. Write `sf query data` instead of `sf data query`. Give the target twice, because the CLI uses the last one.

My tests covered the attacks I had thought of. That was the problem.

I turned the rule around. Before: block what looks dangerous. Now: block everything that isn't known to be local, unless it names an allowed org.

There will be a twentieth way. A guard on command text is a seat belt, not a wall.

*Evidence: log L14, `tests/hooks/org-guard.test.js`*
