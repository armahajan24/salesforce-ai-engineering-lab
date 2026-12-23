# Post 8: What failed (19 times)

Evidence: `docs/ai-experiment-log.md` (F1-F19), `evals/results/classification-models-api.json` (F18), `evals/results/uc8-web-app.json` (F19)

---

I built a Salesforce + Claude lab with an AI coding assistant. I logged every time the AI's assumption met the real org and lost. 19 entries. A few favourites:

- Apex reserves the word "bulk". The generated test used it as a variable name. Compile error.
- Apex at API 67 runs in user mode by default. The tests assumed system mode.
- A query threw "Variable does not exist: tmpVar1". The AI's first diagnosis was wrong. The real cause was a missing field permission.
- The production guard failed open. It set "checked" before the check succeeded.
- The integration user license cannot see Tasks. Unit tests used a full license and passed. The first live run failed 4 of 18 checks.
- The Models API in Developer Edition allows about 100 tokens a minute. My agent prompt needed about 2,000.
- A slow, paced benchmark outlived its login token: 24 of 28 calls got "Invalid token". No labels at all.
- My first eval scored 13 of 16. All 3 failures were bugs in my test data.
- The React app went blank after its first answer. A local TLS problem hid behind "Could not reach Salesforce".
- Agentforce Knowledge grounding: 0 of 6. Still unresolved.

What I take from it: the AI wrote good code fast. But almost every real problem showed up only when I ran it against the org, as the real user, with the real license.

#Salesforce #ClaudeAI #LessonsLearned
