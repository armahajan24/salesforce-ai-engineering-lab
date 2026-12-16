# Post 5: What I almost published

The plan was simple: consolidate my older Salesforce + Claude repos into one toolkit. Two things nearly went wrong before any code was written.

First, one of "my" repos wasn't mine. It was a fork of someone else's project, unchanged, with no licence. Forking it on GitHub doesn't give me the right to relicense the text under MIT. So I left it out, linked it, and wrote my own material.

Second, my personal Claude agents, the ones in my home folder that I'd happily call "generic", contained org aliases and process notes from paid work. Copying them into a public repo would have leaked context that isn't mine to share.

What I do now:
- Check provenance (`gh repo view --json isFork,parent,licenseInfo`) before "consolidating".
- Keep a local, git-ignored denylist of terms that must never appear in the repo. A test fails the build if any of them, or any Salesforce Id, org URL, personal email or home path, shows up in a tracked file.
- Run every CLI output through a sanitizer before it becomes "evidence".
- Commit with a noreply email.

None of this is clever. It's the kind of check you skip when the AI is moving fast and everything looks green.

Sources: docs/CONSOLIDATION.md, docs/AI-EXPERIMENT-LOG.md #1 and #8, tests/privacy/privacy.test.js
