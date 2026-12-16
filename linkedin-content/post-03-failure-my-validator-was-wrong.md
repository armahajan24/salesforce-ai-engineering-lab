# Post 3 (failure): The first bugs I found were in my own checker

I built a deterministic validator to catch AI hallucinations in Salesforce designs. Then I ran it on
the first four real designs.

11 flagged references. I was ready to write the "AI makes things up" post.

Then I opened each one.

5 of the 11 were my bugs:
- `Case.Escalation_Reason_Required`: a validation rule. My scanner read "Object.Something" as a field.
- An external credential that exists, but only as a reference inside a named credential file.
- A custom metadata type written without `__mdt`, which is how people write it in prose.
- `Publish_Ops_Alert`: a real element inside a real Flow. I wasn't indexing Flow elements.

Later runs found two more: `AsyncApexJob` flagged as an Apex class because it ends in "Job", and
`SomethingTest` flagged as a duplicate of `Something`.

The other 6 stayed in the report as unverified mentions for a human to read. The bugs are fixed, each with a test, and every run re-scored with the same validator version. The first version's
output is still in the repo, because "we fixed the checker after seeing the results" should be visible,
not hidden.

If your AI evaluation has never been wrong about the AI, you probably haven't checked the evaluation.

#Salesforce #AIEngineering #Testing #ClaudeCode
