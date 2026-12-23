/**
 * Agentforce Agent API client (pattern: external app -> Agentforce). Runs with the integration user's
 * JWT-format access token (ECA scopes chatbot_api + sfap_api). Sessions are short-lived: one question,
 * one session, always ended, because the API allows no overlapping requests per session (HTTP 423).
 */
import { randomUUID } from 'node:crypto';
import type { SalesforceClient } from '../salesforce/client.js';
import { SalesforceError } from '../salesforce/errors.js';

const BASE = 'https://api.salesforce.com/einstein/ai-agent/v1';

export interface AgentReply {
  text: string;
  sessionId: string;
  messages: Array<{ type: string; message?: string; citedReferences?: unknown; [k: string]: unknown }>;
  latencyMs: { start: number; message: number; end: number };
}

async function call(client: SalesforceClient, method: string, url: string, body?: unknown, headers: Record<string, string> = {}) {
  const send = async (token: string) =>
    fetch(url, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(130_000), // the Agent API times out at 120 s
    });
  let res = await send((await client.session()).accessToken);
  if (res.status === 401) res = await send((await client.refreshSession()).accessToken); // expired token (experiment log F18)
  const text = await res.text();
  let json: any = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    /* non-JSON */
  }
  if (!res.ok) throw new SalesforceError(res.status === 423 ? 'VALIDATION' : res.status === 429 ? 'RATE_LIMITED' : res.status >= 500 ? 'SERVER' : 'VALIDATION', `Agent API HTTP ${res.status}: ${text.slice(0, 300)}`, res.status);
  return json;
}

export async function askAgent(client: SalesforceClient, agentId: string, question: string): Promise<AgentReply> {
  const s = await client.session();
  const t0 = Date.now();
  const session = await call(client, 'POST', `${BASE}/agents/${agentId}/sessions`, {
    externalSessionKey: randomUUID(),
    instanceConfig: { endpoint: s.instanceUrl },
    streamingCapabilities: { chunkTypes: ['Text'] },
    bypassUser: true,
  });
  const sessionId: string = session.sessionId;
  const t1 = Date.now();
  try {
    const reply = await call(client, 'POST', `${BASE}/sessions/${sessionId}/messages`, { message: { sequenceId: 1, type: 'Text', text: question } });
    const t2 = Date.now();
    const messages = (reply?.messages ?? []) as AgentReply['messages'];
    const text = messages.filter((m) => m.type === 'Inform' || m.type === 'Text' || typeof m.message === 'string').map((m) => String(m.message ?? '')).join('\n').trim();
    await call(client, 'DELETE', `${BASE}/sessions/${sessionId}`, undefined, { 'x-session-end-reason': 'UserRequest' }).catch(() => undefined);
    return { text, sessionId, messages, latencyMs: { start: t1 - t0, message: t2 - t1, end: Date.now() - t2 } };
  } catch (err) {
    await call(client, 'DELETE', `${BASE}/sessions/${sessionId}`, undefined, { 'x-session-end-reason': 'UserRequest' }).catch(() => undefined);
    throw err;
  }
}
