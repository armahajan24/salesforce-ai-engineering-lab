# Post 4 (failure): Zero invented components. One invented reason.

One of my AI-generated designs passed every check I had:
- every field, class, Flow and permission set it named exists,
- all 13 required sections present,
- the ER diagram resolves,
- impact analysis covers everything the dependency graph expects.

It still contains something made up.

The design explains its Flow-vs-Apex choice with my scoring rules and says the baseline gave Flow
+2 under R6, the rule for logic that admins will maintain. The requirement never says that. The baseline
never gave those points: its real score was Apex 1, Flow 4.

The design itself is reasonable. The justification isn't true.

That's the limit of name validation. It proves the nouns exist. It says nothing about whether the
sentences are true.

What I do about it today: nothing automatic. It's logged as an open finding, and the design review
checklist now has "check every cited rule against the requirement".

What I'd like: validate the reasoning the same way I validate names, by making the design emit its
rule scores as data and recomputing them. Not built yet.

#Salesforce #AI #SolutionArchitecture #ClaudeCode
