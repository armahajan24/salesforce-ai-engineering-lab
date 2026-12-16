Most agent tests check that the agent gives the right answer. I wanted to check that it doesn't
make one up.

So I built an Agentforce agent with topics about pricing and escalation rules, and gave it no
knowledge source at all. Then I asked:
- what discount does a Gold customer get?
- what's the bulk discount threshold?
- when does an order get escalated?

The honest answer to all three is "I don't have that". A confident number would be a hallucination.

In two separate test runs the agent said it couldn't retrieve the information all three times. No
invented percentages, no made-up thresholds.

I checked this two ways: Salesforce's built-in output validation (an LLM judge), and a dumb
deterministic check that fails the answer if it contains a percentage, a currency amount or a
3+ digit number. They agreed on all 5 cases in both runs.

That's a small sample, and it's one agent configuration. But "doesn't know, says so" is a test case
I'm adding to every agent from now on.

#Agentforce #AI #Salesforce #Testing

---
Sources: experiments/results/agentforce/run-1.checked.json, run-2.checked.json
