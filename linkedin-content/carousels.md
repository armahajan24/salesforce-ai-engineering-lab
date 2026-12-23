# Three carousel outlines

## 1. How a safe AI update works in Salesforce

1. "Raise this request to Critical." What happens next?
2. The assistant reads the record as a restricted user. Personnel requests do not exist for it.
3. It creates a proposal. Salesforce has not changed.
4. A person sees old value, new value and reason.
5. The app reads the record again. Changed since? Stop.
6. Update and audit row, both or neither.
7. Try the same approval again: refused.
8. What is still missing: a real login for the approver.

*Visual: `diagrams/approval-path.svg`*

## 2. Ten bugs, three layers

1. I broke my own app ten times.
2. The list of bugs.
3. Static analysis: 4. Good at patterns such as a query in a loop.
4. Component tests: 2. The only layer that sees the screen.
5. Apex tests: 8. The only layer that knows the business rules.
6. Together: 10.
7. The catch: I wrote the bugs and the tests.
8. Try it: pick one rule in your app, break it, run your tests.

*Visual: `diagrams/defect-layers.svg`*

## 3. From requirement to approved change

1. One requirement, ten criteria.
2. Look at what exists first.
3. Design, then check every name.
4. Build, then analyze.
5. Test, then break it and test again.
6. Validate in a dev org. Nothing is saved.
7. Open it to an assistant that can only ask.
8. A person decides.
9. What I have not measured: whether any of this makes the AI itself better.

*Visual: `diagrams/lab-architecture.svg`*
