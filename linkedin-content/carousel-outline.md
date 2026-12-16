# Carousel: "I tried to catch an AI architect hallucinating"

10 slides, one idea per slide, numbers from docs/ACTUAL-RESULTS.md.

1. **Title.** I tried to catch an AI Salesforce architect making things up. Here's what I found instead.
2. **Setup.** 2 synthetic orgs (Apex-first, Flow-first), 1 personal dev org, 3 requirements, 14 runs.
3. **The check.** Every design ends with a JSON list of components: "existing" or "new". A script
   resolves each name against the real metadata. Diagram 1.
4. **Headline.** 234 "already exists" claims. 0 invented.
5. **But.** Without metadata: 8 components "proposed as new" that already existed. 0% of affected
   automation mentioned. Diagram 2.
6. **With metadata.** Reused the batch job, the callout service, the permission sets. Impact analysis
   matched the dependency graph 100% on the main requirement.
7. **Two orgs, two designs.** Apex-first org got Apex. Flow-first org kept Flow and added Apex only for
   the retrying callout. Diagram 3.
8. **Failure 1.** 5 of my checker's first 11 flags were my bugs, not the model's.
9. **Failure 2.** One design invented a *reason*: cited a scoring rule that didn't apply. Name checks
   can't catch that. Diagram 5.
10. **Takeaways + caveats.** Ground it in metadata. Validate names deterministically. Review reasoning by
    hand. 14 runs, one model, synthetic orgs: a lab, not a benchmark. Repo link.
