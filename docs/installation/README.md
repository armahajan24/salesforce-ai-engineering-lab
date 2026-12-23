# Installation

## 1. This machine

Node.js 22 or later, then:

```bash
npm install
npm run doctor
```

`doctor` checks Node, packages, `.sfai.json`, the sf CLI, both org aliases and the Claude sign-in, and prints a fix for each problem.
You can stop here for analyzers, design checks, local tests and the offline demo.

If Node reports `UNABLE_TO_VERIFY_LEAF_SIGNATURE`, antivirus software is probably inspecting TLS. Point
`NODE_EXTRA_CA_CERTS` to its root certificate. Do not turn verification off.

## 2. The Claude Code plugin

```bash
claude plugin marketplace add ./salesforce-ai-engineering-lab
claude plugin install sf-ai-toolkit@salesforce-ai-engineering-lab --scope project
```

Then add `.sfai.json` to your SFDX project:

```json
{ "allowedOrgs": ["MyDevOrg"], "requireExplicitOrg": true, "blockRunAllTests": true }
```

It works next to the official Salesforce plugin. Details: [toolkit installation](../../packages/engineering-toolkit/docs/INSTALL.md).

## 3. A Developer Edition org

Use a personal org with no real data. The scripts expect two aliases:

| Alias | User | Used for |
|---|---|---|
| `LinkedinOrg` | Your admin | Deploying and checking results |
| `HalIntegration` | A restricted integration user | Everything the assistant does |

1. Follow [headless-ai setup](../../packages/headless-ai/docs/setup.md). It creates the integration user, JWT sign-in, audit object and prompt template.
2. Validate and deploy the flagship:

```bash
npm run test:org
node scripts/org-validate.mjs --deploy
node scripts/demo/seed.mjs
```

To use other aliases, change `.sfai.json` and the two constants in `scripts/demo/seed.mjs`.

## 4. Claude Code with the MCP server

```bash
claude mcp add salesforce-lab --env HAL_DOMAINS=service-requests -- npm run -s mcp --prefix /path/to/salesforce-ai-engineering-lab
```

The server has been tested with an MCP client over stdio. It has not been tested from Claude Code.
