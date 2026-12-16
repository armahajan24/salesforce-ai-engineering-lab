/**
 * Ask the headless assistant one question.
 *   npx tsx scripts/ask.ts "question"                      (Claude via Prompt Builder template Hal_Assistant_Turn - default)
 *   HAL_RUNTIME=models-api npx tsx scripts/ask.ts "..."    (Claude via Models API; DE limit ~100 tokens/min)
 *   HAL_RUNTIME=claude-code npx tsx scripts/ask.ts "..."   (Claude Code headless + MCP; needs `claude` logged in, outside another Claude Code session)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { runClaudeCode } from '../src/runtime/claudeCode.js';
import { runModelsApi, runPromptBuilderAgent } from '../src/runtime/modelsApi.js';
import { createContext } from '../src/tools/context.js';

const q = process.argv.slice(2).join(' ');
if (!q) {
  console.error('Usage: npx tsx scripts/ask.ts "question"');
  process.exit(1);
}
const runtime = process.env.HAL_RUNTIME ?? 'prompt-builder';
const ctx = createContext({ channel: 'ask-cli' });
const run = runtime === 'claude-code' ? await runClaudeCode(q) : runtime === 'models-api' ? await runModelsApi(ctx, q) : await runPromptBuilderAgent(ctx, q);
for (const c of run.toolCalls) console.log(`tool> ${c.name} ${JSON.stringify(c.input)}${c.isError ? '  [error]' : ''}`);
console.log(`\n${run.answer}\n`);
console.log(
  `runtime=${runtime} model=${run.model} turns=${run.turns} tools=${run.toolCalls.length} in=${run.usage.inputTokens} out=${run.usage.outputTokens} wall=${run.durationMs}ms modelApi=${run.apiDurationMs}ms stop=${run.stopReason}`,
);
mkdirSync('../evals/raw', { recursive: true });
writeFileSync('../evals/raw/ask-last.json', JSON.stringify({ question: q, runtime, ...run }, null, 2));
