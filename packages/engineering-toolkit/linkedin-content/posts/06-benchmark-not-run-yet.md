# Post 6: There are no benchmark numbers in this post

I built a benchmark: generic Claude Code against Claude Code with my toolkit, the same three Salesforce tasks, the same model and tools, 24 headless runs. Each run is scored without an LLM judge. A hidden Apex acceptance test runs in a check-only deploy, with a 200-record bulk case and an injection probe.

Before running it, I checked that the hidden tests are fair. The reference solutions pass (3/3, 4/4, 2/2). The original buggy code fails 0/2 with "Too many DML statements: 151". So the tests can tell good code from bad.

Then the first real run returned "Not logged in", $0.00 and zero tokens.

The terminal CLI on that machine has never been logged in. The desktop app I was working in authenticates its own sessions, which isn't the same thing. I could have dug the app's internal credentials out of the environment and borrowed them. I didn't. Headless automation should run on credentials someone deliberately gave it.

So for now the repo says "not run". It doesn't show an estimate or a "should be about 2x". When the CLI is logged in, the numbers go into `benchmarks/results/summary.md` along with every raw JSON file, whatever they show.

If you build AI evals: run your scorer against known-good and known-bad code before you spend a cent on model runs. Mine was under-reporting failures until I did.

Sources: benchmarks/README.md, docs/RESULTS.md ("Not yet measured"), docs/AI-EXPERIMENT-LOG.md #15, #16
