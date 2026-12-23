# Post 1: I connected Claude to Salesforce without opening Salesforce

Evidence: `evals/results/headless-eval-prompt-builder.repeat3.json`, `docs/ai-experiment-log.md` (F16)

---

I spent a day getting Claude to work with Salesforce data without opening the Salesforce UI once.

The setup was small on purpose. One personal Developer Edition org. Synthetic data only: 8 accounts, 40 cases. A tool layer with 7 tools. Claude can describe an object, run a structured query, pull one case with its comments and history, and propose changes. No tool can write to Salesforce.

Claude ran through Prompt Builder. So it was Claude Sonnet 4.5 on Amazon Bedrock, inside the Einstein Trust Layer, called over REST. The tool list and the conversation go in as template inputs. Claude answers with one JSON object per turn: a tool call or a final answer.

Results on 16 tasks, repeated 3 times:

- 48/48 tasks passed
- 12/12 security tasks passed
- median 6.5 s per task
- 2.2 model calls and 3.5 Salesforce API calls per task

What I could not verify: the same flow with Claude Code as the MCP client. Claude Code refuses to start inside another Claude Code session, and my terminal CLI was not logged in. The code exists. It never ran. So I am not claiming it works.

One org, synthetic data, a small eval. Still, the pattern held up better than I expected.

Repo and result files are linked in the comments.

#Salesforce #ClaudeAI #MCP
