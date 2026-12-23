Before measuring how well AI writes Salesforce tests, I had to make sure my measuring tool worked.
It didn't, twice.

The harness runs every test suite against a correct version of an app and against versions with one
planted bug each. So I wrote a reference suite that knows every bug and should pass on the correct
app and fail on each broken one.

Failure 1. The Jest side reported my reference suite as broken: 1 of 5 passing on the correct app,
`getOrders.emit is not a function`. The tests were fine. The harness ran them from a temp folder,
and the Apex wire mock never applied out there. Moving the work folder back inside the repo fixed
it: 5 of 5.

Failure 2. My static-analysis baseline said Code Analyzer found 5 of 10 bugs. I'd counted any
warning near a bug's line as "found". That credited an ESLint style rule with finding a crashing
`reduce()` and a sharing rule with finding an FLS bug. With a proper rule-to-bug mapping it's 3 of 10.

Neither bug would have thrown an error. Both would have produced a clean-looking table with wrong
numbers in it.

Now the harness checks itself in CI on every push: the reference suite must pass on the correct
app and fail on each broken variant, or the build fails.

#Testing #Salesforce #SoftwareEngineering

---
Sources: docs/experiment-log.md rows 2 and 5; framework/selfcheck.mjs
