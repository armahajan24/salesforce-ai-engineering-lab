# Post 3: Two lines of Apex my own analyzer couldn't catch

While validating the toolkit against a real dev org, the AI (and I) wrote a test class. It looked fine. It failed to compile, twice:

1. `WHERE Description LIKE 'TK contacts:%'`. Account.Description is a Long Text Area, and you can't filter on those in SOQL.
2. `private static final Integer BULK = 200;`. `bulk` is a reserved word in Apex.

Neither is something a static analyzer without org schema knowledge will catch, and mine doesn't have that knowledge. The org compiler caught both in one check-only deploy.

That's why the toolkit doesn't claim "analyzer clean = done":
- the analyzer catches the governor-limit and security patterns fast, while the AI is still writing
- a check-only deploy (`sf project deploy validate`, RunSpecifiedTests) proves it compiles and the tests pass
- only then do I write "deployed" anywhere

The fixed version passed 3/3 tests with 100% line coverage and was deployed for real. Both failures are logged with root cause and evidence. AI-generated Apex isn't done until an org has compiled it.

Sources: docs/AI-EXPERIMENT-LOG.md #9, #10; docs/RESULTS.md §3
