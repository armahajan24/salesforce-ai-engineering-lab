# Five implementation case studies

## 1. An assistant that cannot write

**Problem.** People want to say "raise this to Critical". Nobody wants a model with update rights.

**Built.** Ten tools, none of which writes. A change becomes a proposal with old and new values. The approval lives outside the model's reach. Before writing, the app reads the record again and stops if someone has changed it. The update and its audit row are saved together or not at all.

**Checked.** Ten of ten checks on a dev org: hidden records stay hidden, an approval without confirmation is refused, an approval cannot be used twice.

**Missing.** The approver is a name in a setting, not a login. And for the recorded run a script gave the approval, not a person.

*Evidence: `results/flagship/lifecycle-org.json`*

## 2. A design that cannot invent fields

**Problem.** AI designs are full of plausible names. `Account.Customer_Tier__c` sounds right. Does it exist?

**Built.** Every design carries a list: this exists, this is new. A script compares the list with the metadata. For the flagship it also works in reverse: each new component must have been built, and nothing may be built that the design doesn't mention.

**Checked.** In earlier experiments, designs written with metadata had 0 invented components in 206 claims.

**Missing.** The check knows what exists. It cannot tell whether the design is any good.

*Evidence: `packages/architecture-advisor/docs/ACTUAL-RESULTS.md`, `npm run design:check`*

## 3. Breaking an app on purpose

**Problem.** Green tests and high coverage. Would they notice a bug?

**Built.** Ten small defects, each put into a copy of the app: a query in a loop, a boundary off by one, a reversed comparison, too many permissions.

**Checked.** Static analysis found four, component tests two, Apex tests eight. Together, all ten.

**Missing.** I wrote the app, the tests and the defects. So it proves the checks are awake, not that they are complete.

*Evidence: `results/flagship/seeded-defects.json`*

## 4. Four repositories into one

**Problem.** Four projects had two parsers for the same commands, two privacy scans and two versions of one Flow rule.

**Built.** One repository with all commits kept, and one copy of each. The best find: both command guards had holes, and each caught what the other missed.

**Checked.** All old suites pass and 24 of 24 re-run result files are identical.

**Missing.** The packages now need each other. You cannot copy out one folder, except the plugin.

*Evidence: `docs/architecture/MIGRATION-PLAN.md`*

## 5. Where do seven seconds go?

**Problem.** The assistant was slow. My first guess was the Salesforce queries.

**Built.** A small script that times the model separately from everything else.

**Checked.** Five runs, median 6.8 seconds, 97% of it waiting for the model. My queries were not the problem.

**Missing.** Five runs of one easy question. Requests that end in a proposal took 26 and 53 seconds, once each.

*Evidence: `results/flagship/latency.json`*
