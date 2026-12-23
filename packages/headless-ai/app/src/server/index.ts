/**
 * UC8 backend: a local web server for the headless React app.
 *  - Salesforce credentials and tokens stay in this process (sf CLI JWT session of the integration user);
 *    the browser only sees answers, tool traces and proposals.
 *  - Chat runs the assistant (Claude via Prompt Builder by default) over the same tool registry as the MCP server.
 *  - Approve/Reject are the human-in-the-loop endpoints. They are not reachable by the model.
 * Security for a single-user local lab: bound to 127.0.0.1, JSON-only, and every state-changing request must
 * carry the X-HAL-Client header (a cross-site form or image cannot set it) - basic CSRF protection.
 * Usage (from app/): npm run server   then open http://127.0.0.1:5174
 */
import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ProposalStateError } from '../proposals/store.js';
import { runClaudeCode } from '../runtime/claudeCode.js';
import { runModelsApi, runPromptBuilderAgent } from '../runtime/modelsApi.js';
import { DOMAINS } from '../salesforce/schema.js';
import { createContext, createExecutor } from '../tools/context.js';

const PORT = Number(process.env.HAL_WEB_PORT ?? 5174);
const RUNTIME = process.env.HAL_RUNTIME ?? 'prompt-builder';
const ctx = createContext({ channel: 'headless-web-app' });
const executor = createExecutor(ctx);
const LOCAL_HOSTS = new Set(['127.0.0.1', 'localhost']);
const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '32kb' }));

app.use((req: Request, res: Response, next: NextFunction) => {
  // DNS rebinding: a foreign page that resolves its own name to 127.0.0.1 still sends that name as Host.
  if (!LOCAL_HOSTS.has((req.get('host') ?? '').replace(/:\d+$/, ''))) {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Unexpected host.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'");
  if (req.method !== 'GET' && req.path.startsWith('/api/') && req.get('X-HAL-Client') !== 'web') {
    res.status(403).json({ error: 'FORBIDDEN', message: 'Missing client header.' });
    return;
  }
  next();
});

const publicProposal = (p: ReturnType<typeof ctx.store.list>[number]) => ({
  id: p.id,
  kind: p.kind,
  record: p.recordLabel,
  changes: p.changes,
  before: p.before,
  rationale: p.rationale,
  status: p.status,
  createdAt: p.createdAt,
  expiresAt: p.expiresAt,
  decidedBy: p.decidedBy,
  result: p.result,
});

let busy = false;
app.post('/api/chat', async (req: Request, res: Response) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  const history = Array.isArray(req.body?.history) ? (req.body.history as Array<{ role: string; text: string }>).slice(-6) : [];
  if (!message || message.length > 2000) {
    res.status(400).json({ error: 'VALIDATION', message: 'Message must be 1-2000 characters.' });
    return;
  }
  if (busy) {
    res.status(429).json({ error: 'BUSY', message: 'The assistant is still answering the previous message.' });
    return;
  }
  busy = true;
  const before = new Set(ctx.store.list().map((p) => p.id));
  try {
    const context = history
      .filter((h) => (h.role === 'user' || h.role === 'assistant') && typeof h.text === 'string')
      .map((h) => `${h.role === 'user' ? 'User' : 'Assistant'} earlier: ${h.text.slice(0, 1500)}`)
      .join('\n');
    const prompt = context ? `${context}\n\nCurrent user message: ${message}` : message;
    const run = RUNTIME === 'claude-code' ? await runClaudeCode(prompt) : RUNTIME === 'models-api' ? await runModelsApi(ctx, prompt) : await runPromptBuilderAgent(ctx, prompt);
    const created = ctx.store.list().filter((p) => !before.has(p.id)).map(publicProposal);
    res.json({
      answer: run.answer,
      isError: run.isError,
      toolCalls: run.toolCalls.map((t) => ({ name: t.name, input: t.input, isError: t.isError ?? false })),
      proposals: created,
      metrics: { runtime: RUNTIME, model: run.model, wallMs: run.durationMs, modelMs: run.apiDurationMs, modelCalls: run.turns, salesforceApiCalls: (run as { salesforceApiCalls?: number }).salesforceApiCalls ?? null },
    });
  } catch (err) {
    res.status(502).json({ error: 'ASSISTANT_FAILED', message: err instanceof Error ? err.message.slice(0, 300) : 'Assistant failed.' });
  } finally {
    busy = false;
  }
});

app.get('/api/proposals', (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  res.json(ctx.store.list(status as never).map(publicProposal));
});

app.post('/api/proposals/:id/approve', async (req: Request, res: Response) => {
  if (req.body?.confirm !== true) {
    res.status(400).json({ error: 'CONFIRMATION_REQUIRED', message: 'Explicit confirmation is required to execute a change.' });
    return;
  }
  try {
    const p = await executor.approve(String(req.params.id), ctx.config.approverName);
    res.status(p.status === 'succeeded' ? 200 : 409).json(publicProposal(p));
  } catch (err) {
    if (err instanceof ProposalStateError) res.status(err.code === 'NOT_FOUND' ? 404 : 409).json({ error: err.code, message: err.message });
    else res.status(500).json({ error: 'UNEXPECTED', message: 'Approval failed.' });
  }
});

app.post('/api/proposals/:id/reject', (req: Request, res: Response) => {
  try {
    const reason = typeof req.body?.reason === 'string' && req.body.reason.trim() ? req.body.reason.trim().slice(0, 300) : 'Rejected in web app';
    res.json(publicProposal(ctx.store.reject(String(req.params.id), ctx.config.approverName, reason)));
  } catch (err) {
    if (err instanceof ProposalStateError) res.status(err.code === 'NOT_FOUND' ? 404 : 409).json({ error: err.code, message: err.message });
    else res.status(500).json({ error: 'UNEXPECTED', message: 'Reject failed.' });
  }
});

app.get('/api/audit', (_req: Request, res: Response) => res.json(ctx.store.readAudit(50)));
app.get('/api/health', (_req: Request, res: Response) => res.json({ ok: true, runtime: RUNTIME, domains: [...DOMAINS] }));

const webDist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', '..', 'apps', 'demo-portal', 'dist');
if (existsSync(webDist)) {
  app.use(express.static(webDist));
  app.get(/^\/(?!api\/).*/, (_req: Request, res: Response) => res.sendFile(path.join(webDist, 'index.html')));
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`HAL headless web app on http://127.0.0.1:${PORT} (runtime ${RUNTIME}${existsSync(webDist) ? '' : '; demo portal not built - API only'})`);
});
