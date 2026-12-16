# Post 6: Letting an AI read a real org without letting it change it

For this project Claude needed real org metadata. I didn't want "please don't deploy" in a prompt to be
the only thing between an AI agent and my org.

What I did:
1. One allowlist: retrieve, list metadata, describe, and SELECT queries. Everything else is refused,
   including `sf org display` (it prints a token) and `sf org list` (it touches every org on the machine).
2. Every org command must name the org explicitly, and the alias must be in a local, gitignored approved
   list. The CLI default org is never used.
3. The same allowlist runs twice: as a Claude Code PreToolUse hook on every shell command, and inside
   the only module that spawns `sf`. Plus a deny list in settings as a third layer.

It's tested: deploys, data writes, anonymous Apex, scratch org creation and unknown aliases all get exit
code 2 with a reason.

The leak I didn't see coming: I snapshotted standard fields via describe and filtered out custom fields.
The file still contained 15 custom object names, including objects from unrelated projects, hiding in the
`referenceTo` lists of polymorphic lookups like `Task.WhatId`. Caught by a grep before the first commit.

It's a guardrail, not a security boundary. For a hard boundary, use an org user that can't write.

#Salesforce #Security #ClaudeCode #DevOps
