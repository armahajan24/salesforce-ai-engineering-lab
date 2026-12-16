# Post 4: My analyzer vs Salesforce Code Analyzer, with the bias left in

I ran Salesforce Code Analyzer (v5, Recommended rules) on the same 45 seeded defects my toolkit's tests use.

- Code Analyzer flagged 25 of the 45 with an equivalent rule.
- My analyzer flagged 45 of 45.

That second number means very little, and I'm saying so up front: I wrote those fixtures while building the analyzer. Of course it finds them. That's selection bias, and it's printed at the top of the comparison file.

What the comparison does show:
- Code Analyzer's defaults didn't flag missing descriptions on @InvocableMethod (Agentforce actions depend on those), SOQL hidden behind a same-class helper inside a loop, risky permission sets, or tests with no assertions.
- On 7 clean files, Code Analyzer raised 10 low-severity style findings (ApexDoc, @IsTest casing). Mine raised 0.
- Code Analyzer does far more overall: copy-paste detection, RetireJS, graph-based analysis, ApexGuru. It stays my CI gate.

My first draft of this comparison claimed 32/45 overlap, because I counted any Code Analyzer hit on the same line. Some of those were ApexDoc warnings on a line that happened to have a real bug. Same line isn't the same finding.

So these are two different tools. One runs in about a millisecond inside the AI's edit loop with nothing installed but Node. The other is the thorough gate before merge.

Sources: validation/evidence/code-analyzer-comparison.md, docs/AI-EXPERIMENT-LOG.md #13
