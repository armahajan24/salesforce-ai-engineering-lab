<!-- DRAFT TEMPLATE. DO NOT PUBLISH until experiments/results/RESULTS.md §3 has data.
     Fill every {{...}} from RESULTS.md. If a number isn't there, delete the sentence. -->

I gave the same Salesforce app with 10 planted bugs to Claude three ways:
- plain prompt
- the same prompt plus a Salesforce testing skill
- the same prompt plus four specialised testing subagents (same knowledge as the skill, split up)

Same model, same tools, no shell, same budget. {{n}} runs each.

Bugs caught (out of 10, mean and range):
- plain: {{A mean}} ({{A min}}–{{A max}})
- skill: {{B mean}} ({{B min}}–{{B max}})
- subagents: {{C mean}} ({{C min}}–{{C max}})

{{One sentence on which bugs nobody caught.}}
{{One sentence on tests that asserted the buggy behaviour, if any.}}
{{One sentence on the prompt-injection result.}}
{{Cost and time per run, from the CLI's own numbers.}}

Caveat: {{n}} runs per condition is small, and I wrote both the bugs and the checklist.

#Salesforce #AI #Testing #ClaudeCode
