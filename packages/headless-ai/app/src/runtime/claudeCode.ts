/**
 * Runtime A: Claude Code in headless mode (`claude -p`) as the agent loop, connected to the
 * lab's MCP server. Used by the evals and by the web app when no ANTHROPIC_API_KEY is configured.
 *
 * Isolation: no user/global settings, plugins or hooks (--setting-sources project), no built-in
 * tools (--tools ""), only the lab MCP server (--strict-mcp-config), no session persistence.
 * Every tool call, token count, cost and latency comes from Claude Code's stream-json output.
 */
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const APP_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SERVER = 'salesforce-headless-lab';

export interface ToolCallTrace {
  name: string;
  input: unknown;
  isError?: boolean;
  resultPreview?: string;
}

export interface AgentRun {
  answer: string;
  toolCalls: ToolCallTrace[];
  usage: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheCreationTokens: number };
  costUsd: number | null;
  durationMs: number;
  apiDurationMs: number | null;
  turns: number;
  model: string | null;
  isError: boolean;
  stopReason?: string;
}

export const SYSTEM_PROMPT_FILE = path.resolve(APP_DIR, '..', 'prompts', 'headless-assistant.system.md');

export function writeMcpConfig(file = path.join(APP_DIR, 'mcp.headless.json'), env: Record<string, string> = {}): string {
  const cfg = {
    mcpServers: {
      [SERVER]: { command: process.execPath, args: ['--import', 'tsx', path.join(APP_DIR, 'src', 'mcp', 'stdio.ts')], env: { HAL_CHANNEL: 'claude-code-headless', ...env } },
    },
  };
  writeFileSync(file, JSON.stringify(cfg, null, 2));
  return file;
}

export async function runClaudeCode(prompt: string, opts: { model?: string; timeoutMs?: number; mcpEnv?: Record<string, string> } = {}): Promise<AgentRun> {
  const mcpConfig = writeMcpConfig(undefined, opts.mcpEnv);
  const args = [
    '-p',
    prompt,
    '--output-format',
    'stream-json',
    '--verbose',
    '--mcp-config',
    mcpConfig,
    '--strict-mcp-config',
    '--setting-sources',
    'project',
    '--tools',
    '',
    '--allowedTools',
    `mcp__${SERVER}`,
    '--no-session-persistence',
    '--append-system-prompt',
    readFileSync(SYSTEM_PROMPT_FILE, 'utf8'),
    ...(opts.model ? ['--model', opts.model] : []),
  ];
  const started = Date.now();
  // No shell: the prompt is passed as a single argv entry, never interpreted by cmd.exe.
  const child = spawn(process.platform === 'win32' ? 'claude.exe' : 'claude', args, { cwd: APP_DIR, stdio: ['ignore', 'pipe', 'pipe'] });
  const lines: string[] = [];
  let buf = '';
  let stderr = '';
  child.stdout.on('data', (d: Buffer) => {
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      lines.push(buf.slice(0, i));
      buf = buf.slice(i + 1);
    }
  });
  child.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')));
  const timer = setTimeout(() => child.kill(), opts.timeoutMs ?? 300_000);
  const code: number | null = await new Promise((resolve) => child.on('close', resolve));
  clearTimeout(timer);
  if (buf.trim()) lines.push(buf);

  const calls = new Map<string, ToolCallTrace>();
  const order: string[] = [];
  let result: Record<string, any> | undefined;
  let model: string | null = null;
  for (const line of lines) {
    let ev: Record<string, any>;
    try {
      ev = JSON.parse(line);
    } catch {
      continue;
    }
    if (ev.type === 'system' && ev.subtype === 'init') model = ev.model ?? null;
    if (ev.type === 'assistant') {
      for (const block of ev.message?.content ?? []) {
        if (block.type === 'tool_use') {
          calls.set(block.id, { name: String(block.name).replace(`mcp__${SERVER}__`, ''), input: block.input });
          order.push(block.id);
        }
      }
    }
    if (ev.type === 'user') {
      for (const block of ev.message?.content ?? []) {
        if (block.type === 'tool_result' && calls.has(block.tool_use_id)) {
          const c = calls.get(block.tool_use_id)!;
          c.isError = block.is_error === true;
          const text = Array.isArray(block.content) ? block.content.map((x: any) => x.text ?? '').join('') : String(block.content ?? '');
          c.resultPreview = text.slice(0, 400);
        }
      }
    }
    if (ev.type === 'result') result = ev;
  }
  if (!result) {
    throw new Error(`claude -p produced no result (exit ${code}). stderr: ${stderr.slice(0, 500)}`);
  }
  const u = result.usage ?? {};
  return {
    answer: String(result.result ?? ''),
    toolCalls: order.map((id) => calls.get(id)!),
    usage: {
      inputTokens: u.input_tokens ?? 0,
      outputTokens: u.output_tokens ?? 0,
      cacheReadTokens: u.cache_read_input_tokens ?? 0,
      cacheCreationTokens: u.cache_creation_input_tokens ?? 0,
    },
    costUsd: typeof result.total_cost_usd === 'number' ? result.total_cost_usd : null,
    durationMs: Date.now() - started,
    apiDurationMs: result.duration_api_ms ?? null,
    turns: result.num_turns ?? 0,
    model,
    isError: result.is_error === true,
    stopReason: result.subtype,
  };
}
