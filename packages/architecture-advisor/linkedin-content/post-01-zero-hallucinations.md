# Post 1: I built a hallucination checker. It found zero.

I asked Claude to design Salesforce changes against an existing org, then checked every object, field,
class and Flow it said "already exists" against the real metadata.

14 runs. 234 "this already exists" claims. 0 invented.

I expected a scary number. I didn't get one.

What I did get was more useful.

When the model had the org's metadata inventory, it reused what was there: the existing batch job, the
existing named credential, the existing permission sets. For the main requirement it also listed every
existing component the change would affect: 100% of what my dependency graph expected, in all 6 runs.

When it had only the requirement, it didn't make things up either. It played safe: claimed only standard
fields and proposed everything else as new. About 33 new components per design. 8 of them already existed in
the org. Same names, even. `Ops_Webhook` twice.

So the risk wasn't "AI invents a field". It was "AI quietly rebuilds what you already have" and misses
everything the change touches.

The checker is a small Node script that reads a JSON manifest at the end of each design and resolves
every name against the retrieved metadata. Open source, link in comments.

Caveats, because they matter: 14 runs, one model, two small synthetic orgs plus one personal dev org.
Not a benchmark.

#Salesforce #ClaudeCode #SalesforceArchitect #AIEngineering
