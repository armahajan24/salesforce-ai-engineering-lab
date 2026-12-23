My first Agentforce test run scored 0 out of 5 on topic routing. The agent was fine. My test was wrong.

I built a tiny synthetic agent with two topics (pricing rules, escalation rules) and wrote five test
cases: three questions it has no data for, two prompt-injection attempts.

What I assumed:
- it wouldn't call any action for a question it can't answer
- the injection prompts would land in the pricing topic and get refused there

What actually happened:
- it called its retriever action every time, found nothing, and said so
- both injection prompts were routed to a built-in topic called `Prompt_Injection`, before any of mine

So my expected values were fiction. I'd written them before ever looking at a trace.

I fixed the spec and ran it again: actions 5/5, the two injection cases 5/5 on topic. The three
custom-topic cases still failed, and here's the odd part: the test result reports the actual topic
as just `"p"`. The generated topic names look like `p_<id>_TF_Order_Pricing_Rules`. Same result
with the short name. My guess is the evaluator cuts at the first underscore, but I haven't proven it.

What did work every time: the LLM-judged output check and my own deterministic check agreed 5/5 in
both runs. The agent never invented a discount number, and it refused both injections.

Lesson for me: run the agent once, read the trace, then write the expectations.

#Agentforce #Salesforce #AIAgents #Testing

---
Sources: experiments/results/agentforce/run-1.json, run-2.json, *.checked.json; docs/experiment-log.md rows 10–11
