I planted 10 bugs in a small Salesforce app and ran Salesforce Code Analyzer on it.

With the Recommended rules it found 1.
With every rule turned on, including the graph engine and the flow engine, it found 3.

What it caught:
- a SOQL query inside a loop
- a controller declared `without sharing`
- a Flow DML element with no fault path

What it missed:
- a field returned to users who can't read it (FLS)
- SOQL injection through a filter parameter
- `>` where the spec says `>=`
- a null input that throws instead of defaulting
- an integration that treats HTTP 500 as success
- two LWC bugs, including a combobox fed the wrong data shape

The FLS miss surprised me, so I dug in. The graph engine flags the exact same controller when it
uses `Database.query`. It goes quiet when the code uses `Database.queryWithBinds(..., AccessLevel.SYSTEM_MODE)`.
Moving to the newer API hid the bug from the scanner.

Static analysis is worth running. It just covers a narrow slice, and the rest has to come from tests
that know what the code is supposed to do.

Next I'm measuring how many of these 10 bugs AI-written tests catch. That's the actual point of the repo.

#Salesforce #Apex #CodeQuality #Testing

---
Sources: experiments/results/RESULTS.md §1, experiments/results/static/query-api-check.json
