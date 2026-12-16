# Post 7: Shared dev orgs need rules, and agents need them enforced

My Salesforce dev org is shared by several side projects, and AI agents run in all of them. The ground rules are simple:
- prefix everything you deploy (`Tk`, `TK_`)
- never touch components you didn't create
- run only your own tests (`RunSpecifiedTests`), never `RunLocalTests`
- always name the org explicitly, never rely on the CLI default

Humans forget these on a Friday afternoon. Agents forget them on any afternoon.

So the toolkit reads a `.sfai.json` in the project:

```json
{ "allowedOrgs": ["MyDevOrg"], "blockRunAllTests": true }
```

Then a PreToolUse hook blocks, before execution:
- `sf ... --target-org SomeOtherOrg`, because it isn't on the allowlist
- `sf project deploy start` with no `--target-org`, because implicit defaults are blocked
- `sf config set target-org`, because the agent may not redirect future commands
- `--test-level RunLocalTests`, because those aren't your tests

I tested all of those against the real hook, and every org command in the project itself went through it.

It's a seatbelt, not a sandbox. It reads command text, so a script that shells out to `sf` gets past it. For anything that matters, give the agent an org user with the permissions it needs and no more.

Sources: docs/SECURITY-AND-PRIVACY.md, tests/hooks/org-guard.test.js, docs/RESULTS.md §6
