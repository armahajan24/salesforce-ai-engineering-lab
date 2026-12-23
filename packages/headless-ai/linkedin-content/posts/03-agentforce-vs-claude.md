# Post 3: Agentforce vs Claude, in one Developer Edition org

Evidence: `evals/results/agentforce-knowledge.json`, `evals/results/headless-eval-prompt-builder.repeat3.json`, `docs/ai-experiment-log.md` (F17)

---

I tried Agentforce and Claude in the same Developer Edition org. This is not a fair fight, and I want to say why before the numbers.

They did different jobs.

Claude (via Prompt Builder) drove my own tool layer: structured queries, case summaries, change proposals. 48 of 48 eval tasks passed over 3 runs.

The Agentforce agent was supposed to answer policy questions from 6 Knowledge articles I published. I called it headless through the Agent API. The API worked fine: session start around 0.5 s, message median 3.2 s.

But grounding did not work. 0 of 6 fact questions were answered from Knowledge. No citations. Every answer said it was unable to retrieve the information.

My assumption was that published articles plus read access would be enough. It was not. My best guess is a missing Agentforce Data Library, which is set up in the browser. I did not confirm it.

The part I liked: 0 invented facts. It declined instead of making up refund days or fees. It also declined the out-of-scope and the injection prompt.

So my honest takeaway is not "Claude beats Agentforce". It is: the agent platform was fine, my grounding setup was incomplete, and declining beats hallucinating.

0/6 is still 0/6.

#Agentforce #Salesforce #ClaudeAI
