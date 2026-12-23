# Post 1: Hooks, not prompts

I deployed a class to a Salesforce dev org that compiled fine and then fell over on the first real data load.

The class ran a SOQL query inside a for loop. The compiler doesn't care about that. Neither does an AI assistant that has been told "please bulkify your code" in a prompt, at least not every time. My 200-record test did: `System.LimitException: Too many SOQL queries: 101`.

So I stopped trying to fix this with better instructions. I'm building something that runs every time instead.

The toolkit I'm putting together is a Claude Code plugin. After every Apex, LWC, Flow or permission-set file the AI writes, a hook runs a small analyzer. The analyzer is plain Node with no dependencies and no LLM. If it finds SOQL or DML in a loop, a missing sharing declaration, a query without USER_MODE or a hardcoded Id, the findings go straight back to the model, and it fixes the file in the same turn.

Skills are for judgment, like "should this be a Flow or Apex?". Hooks are for facts, like "line 9 queries inside a loop".

What I measured so far:
- the analysis itself takes about 0.3 ms per class; the hook process, with Node start-up on Windows, takes about 1 second
- 99 regression tests, each fixture marked with the exact defects it contains
- the same defective class: 3 HIGH findings from the analyzer before deploy; the org confirmed it with a LimitException

It sits next to Salesforce's official Claude Code plugin rather than replacing it. Theirs generates and deploys; this one checks.

Repo link once it's public. Next post: the bug in my own guard rail.

Sources: docs/RESULTS.md §1, §3, §5
