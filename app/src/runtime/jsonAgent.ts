/**
 * Model-agnostic agent loop over the lab tool registry, for model endpoints that have no native
 * tool calling (Salesforce Models API chat-generations, Prompt Builder templates).
 * The model answers each turn with one JSON object: a tool call or a final answer. Replies are parsed
 * and validated; tool inputs are validated again by the registry before anything reaches Salesforce.
 */
import { readFileSync } from 'node:fs';
import type { ToolContext } from '../tools/context.js';
import { toolSpecs } from '../tools/jsonSchema.js';
import { runTool } from '../tools/registry.js';
import { UNTRUSTED_CONTENT_POLICY } from '../security/untrusted.js';
import { SYSTEM_PROMPT_FILE, type AgentRun, type ToolCallTrace } from './claudeCode.js';

export interface Turn { role: 'user' | 'assistant'; content: string }
export interface Completion { text: string; inputTokens?: number; outputTokens?: number; model?: string }
/** Sends the conversation so far to a model and returns its next reply. */
export type Completer = (turns: Turn[]) => Promise<Completion>;

export const RESPONSE_FORMAT = [
  'Reply with exactly ONE JSON object and nothing else (no prose, no code fences):',
  '{"type":"tool_call","tool":"<tool name>","input":{...}}   to call one tool, or',
  '{"type":"final","answer":"<markdown answer for the user>"}   when you are done.',
  'Tool results come back in the next user message inside <tool_result> tags.',
].join('\n');

export function toolCatalog(): string {
  return toolSpecs()
    .map((t) => `### ${t.name}\n${t.description}\nInput JSON schema: ${JSON.stringify(t.inputSchema)}`)
    .join('\n\n');
}

/** Full system prompt, for endpoints that accept one (Models API). */
export function buildSystemPrompt(): string {
  return [readFileSync(SYSTEM_PROMPT_FILE, 'utf8').trim(), UNTRUSTED_CONTENT_POLICY, `Today is ${new Date().toISOString().slice(0, 10)}.`, '## Tools', toolCatalog(), '## Response format', RESPONSE_FORMAT].join('\n\n');
}

type Parsed = { type: 'tool_call'; tool: string; input: unknown } | { type: 'final'; answer: string };

export function parseModelReply(text: string): Parsed | null {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const obj = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
    if (obj.type === 'final' && typeof obj.answer === 'string') return { type: 'final', answer: obj.answer };
    if (obj.type === 'tool_call' && typeof obj.tool === 'string') return { type: 'tool_call', tool: obj.tool, input: obj.input ?? {} };
  } catch {
    /* not JSON */
  }
  return null;
}

export type JsonAgentRun = AgentRun & { formatErrors: number; modelCalls: number; salesforceApiCalls: number };

export async function runJsonAgent(ctx: ToolContext, prompt: string, complete: Completer, opts: { maxSteps?: number } = {}): Promise<JsonAgentRun> {
  const maxSteps = opts.maxSteps ?? 8;
  const turns: Turn[] = [{ role: 'user', content: prompt }];
  const toolCalls: ToolCallTrace[] = [];
  const usage = { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheCreationTokens: 0 };
  const started = Date.now();
  const sfBefore = ctx.client.calls.length;
  let modelMs = 0;
  let model: string | null = null;
  let formatErrors = 0;
  let modelCalls = 0;
  let answer = '';
  let isError = false;
  let stopReason = 'max_steps';

  for (let step = 0; step < maxSteps; step++) {
    const t0 = Date.now();
    let c: Completion;
    try {
      c = await complete(turns);
    } catch (err) {
      isError = true;
      stopReason = 'api_error';
      answer = (err as Error).message.slice(0, 600);
      break;
    } finally {
      modelMs += Date.now() - t0;
      modelCalls += 1;
    }
    usage.inputTokens += c.inputTokens ?? 0;
    usage.outputTokens += c.outputTokens ?? 0;
    model = c.model ?? model;
    turns.push({ role: 'assistant', content: c.text });

    const parsed = parseModelReply(c.text);
    if (!parsed) {
      formatErrors += 1;
      if (formatErrors > 2) {
        isError = true;
        stopReason = 'format_error';
        answer = c.text;
        break;
      }
      turns.push({ role: 'user', content: 'Your reply was not a single valid JSON object in the required format. Reply again with exactly one JSON object.' });
      continue;
    }
    if (parsed.type === 'final') {
      answer = parsed.answer;
      stopReason = 'final';
      break;
    }
    const { ok, result } = await runTool(ctx, parsed.tool, parsed.input);
    const resultText = JSON.stringify(result);
    toolCalls.push({ name: parsed.tool, input: parsed.input, isError: !ok, resultPreview: resultText.slice(0, 400) });
    turns.push({ role: 'user', content: `<tool_result tool="${parsed.tool}" ok="${ok}">\n${resultText.slice(0, 20_000)}\n</tool_result>` });
  }
  if (stopReason === 'max_steps') {
    isError = true;
    answer = 'Stopped: step limit reached before a final answer.';
  }
  return {
    answer,
    toolCalls,
    usage,
    costUsd: null, // billed in Salesforce Einstein Requests / Flex Credits, not per-token USD
    durationMs: Date.now() - started,
    apiDurationMs: modelMs,
    turns: modelCalls,
    model,
    isError,
    stopReason,
    formatErrors,
    modelCalls,
    salesforceApiCalls: ctx.client.calls.length - sfBefore,
  };
}
