# Post 2: The org guard that guarded nothing

My laptop is logged into a lot of Salesforce orgs. One of them is mine; the rest belong to other people. An AI agent running `sf project deploy start` without `--target-org` deploys to whatever the default org happens to be.

So I wrote a hook that blocks any `sf` command targeting an org that isn't on the project's allowlist. I wrote 21 unit tests for the policy function. All green.

Then I wrote one more test that runs the actual hook the way Claude Code does: JSON on stdin, check the exit code. It failed. The hook let everything through.

The culprit was one regex. Before doing any parsing, the hook did a quick check for "does this command mention sf at all?" with `/\bsfdx?\b/`.

I read that as "sf, optionally followed by dx". But `?` binds only to the `x`, so the pattern actually means "sfd, optionally followed by x". It never matches `sf project deploy`. So the hook exited early, every time, before the well-tested policy ever ran.

The fix was `/\bsf(dx)?\b/`.

What I took from it:
1. Testing the pure function isn't the same as testing the thing that runs. The end-to-end test is the one that mattered.
2. A silent guard rail is worse than none, because you stop checking.
3. An AI wrote that regex, and I reviewed it, and we were both wrong in the same way.

It's in the experiment log as entry #6, with the test that caught it.

Sources: docs/AI-EXPERIMENT-LOG.md #6, tests/hooks/hook-process.test.js
