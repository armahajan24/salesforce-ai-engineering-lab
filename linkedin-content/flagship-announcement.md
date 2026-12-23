# Announcement

I gave an AI assistant access to Salesforce, and then spent most of my time on everything around it.

The result is a study project, the Salesforce AI Engineering Lab. One small requirement goes through the whole path: an app for internal service requests that you can ask about in plain English.

Along the way:

→ The design is checked against real metadata. A component that does not exist fails the check.
→ The code is analyzed before it goes near an org.
→ I broke the app in ten ways to see if my checks would notice. Without an org they caught six. With Apex tests, all ten.
→ The assistant can read requests and suggest changes. It has no tool to make one. A person approves, and Salesforce records who.

What did not work: my Agentforce agent answered 0 of 6 questions from Knowledge. My own analyzer raised three false alarms on my own code and missed an injection. All of it is in the log.

What I can't tell you yet: whether skills or subagents make Claude better at this. I built the experiment and have not run it.

Personal dev org, invented data, not a product.

Which part would you want to see first?

*Evidence: `results/flagship/`, `docs/research/EXPERIMENT-LOG.md`, `packages/headless-ai/docs/results.md`*
