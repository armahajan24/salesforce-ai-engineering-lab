"No local changes to deploy."

That's what the Salesforce CLI told me when I tried to deploy a test class that definitely did not
exist in the org yet.

The setup: my test harness builds a throwaway SFDX project for every variant of an app and deploys
it. I put those throwaway projects in a `.work/` folder inside the repo, which is git-ignored,
because nobody wants that in a commit.

The CLI respects `.gitignore` when it decides which files are part of a deploy. So from its point
of view the folder was empty, and an empty deploy is "nothing to deploy". No warning about ignored
files, nothing in the output.

I lost the time you'd expect before a dry-run from a copy outside the repo deployed fine.
Fix: the work folder now lives in the OS temp directory.

The part that stuck with me: the message was technically true. It just answered a different
question than the one I had.

If you generate SFDX projects on the fly (CI, test harnesses, codegen), don't put them under a
git-ignored path.

#Salesforce #SalesforceDevelopers #DevOps #SFDX

---
Source: docs/experiment-log.md row 1
