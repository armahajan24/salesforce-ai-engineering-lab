# Pending experiments

Nothing in this table has produced a result. Checked on 2026-12-23.

| Experiment | Why it has not run | Needs |
|---|---|---|
| A generic Claude, B with skills, C with testing subagents | Claude CLI not signed in | Sign-in and budget |
| D complete toolkit | Same | Same |
| Test-quality judge (QA golden set) | Same | Same |
| Toolkit benchmark: generic vs plugin | Same | Same |
| Official Salesforce plugin next to this one, in a real task | Same. Only configuration was compared | Same |
| Claude Code with the custom MCP server | Same. The server itself is tested with an MCP client | Sign-in |
| Anthropic API runtime | No API key | Key and budget |
| Salesforce Hosted MCP | A person must create an external client app and sign in through a browser | About 15 minutes, free |
| Agentforce grounded in Knowledge | The agent has no Data Library. The standard action reads from the library attached to the agent | Data Library in Setup |
| Browser tests of the Salesforce UI | Needs a signed-in browser session | Person present |

## Cost ceiling for the paid runs

The CLI stops each run at its budget, so these are maximums, not estimates.

| Run | Runs | Limit each | Maximum |
|---|---|---|---|
| A, B, C, four runs each | 12 | $5 | $60 |
| QA golden set | 3 | $5 | $15 |
| D, four runs | 4 | $5 | $20 |
| Toolkit benchmark | 24 | $3 | $72 |
| **Everything** | 43 | | **$167** |
| **Suggested first step: one run of each condition** | 4 | $5 | **$20** |

One run per condition shows whether the harness works, not which condition is better.

```bash
claude auth login
cd packages/testing-framework
node experiments/run-experiment.mjs --runs A1,B1,C1,D1 --budget 5 --dry-run   # prints the maximum, spends nothing
node experiments/run-experiment.mjs --runs A1,B1,C1,D1 --budget 5
```

Toolkit benchmark: [benchmarks/README.md](../../packages/engineering-toolkit/benchmarks/README.md).

## Hosted MCP, step by step

1. In Setup, turn on the MCP service and activate the read-only server `sobject-reads`.
2. Create an External Client App with PKCE and the callback `http://localhost:8080/callback`. Connected Apps do not work here.
3. Add it and sign in as a restricted user, not as the admin:

```bash
claude mcp add --transport http --client-id <consumer key> --callback-port 8080 sf-hosted \
  https://api.salesforce.com/platform/mcp/v1/platform/sobject-reads
```

Developer Edition orgs may need a different path. See Salesforce's [guide](https://developer.salesforce.com/docs/platform/hosted-mcp-servers/guide)
and a third-party [Claude Code walkthrough](https://www.scalekit.com/blog/salesforce-mcp-server). These steps were not run.

Compare: the same ten questions, the tools each server exposes, whether Personnel requests stay hidden, latency.

## Knowledge grounding, next attempt

1. Create a Data Library on the six synthetic articles, and wait until its index is ready.
2. Select it in the agent's Data section.
3. Check article visibility for the agent's user and channel, and the article language.
4. Repeat the same six questions with the same scoring: `packages/headless-ai/app`, script `scripts/agentforce-eval.ts`.

The 0/6 stays in the results, whatever the next run shows.

## Latency: what is known

One read-only question took a median of 6.8 s (5.9 to 7.2, n=5) with two model calls. The model took 97% of it. The first
request of a process needs about 17 s more, mostly to sign in through the sf CLI. An earlier single run took 52.9 s and
the flagship run 26.2 s, both ending in a proposal; two samples are too few to explain the difference. Faster Salesforce
queries would not help. Fewer model calls or a faster model would.
