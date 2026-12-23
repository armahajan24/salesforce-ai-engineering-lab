# Post 2 (failure): My hypothesis was wrong

I set up the experiment to prove one thing: an AI architect without org metadata will hallucinate.

Two groups. Same requirement, same prompt.
- 10 runs with a metadata inventory of the org.
- 4 runs with only the requirement and one sentence about the org.

I wrote a validator that flags every component the design claims exists but doesn't.

Result: 0 hallucinations in both groups.

My first reaction was to look for a bug. There wasn't one. The prompt told the model to mark something
"existing" only if it was confident. Without metadata, it was only confident about standard fields, so
that's all it claimed.

The damage showed up somewhere I wasn't measuring at first:
- 8 components "proposed as new" that already existed, including the main escalation checkbox.
- 0% of the existing automation the change would touch was mentioned. The grounded runs got 100%.

In a real org that's a duplicate field, a second automation on an object that already has one, and a
deployment that breaks a test nobody knew was related.

I'd been measuring the failure I expected instead of the one that happens.

Now the report shows hallucination rate, conflicts, near-duplicates and impact recall side by side.

#Salesforce #AI #LessonsLearned #SalesforceArchitecture
