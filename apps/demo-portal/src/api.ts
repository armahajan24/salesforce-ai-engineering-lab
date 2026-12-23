export interface ToolCall { name: string; input: unknown; isError: boolean }
export interface Proposal {
  id: string;
  kind: 'record_update' | 'flow_escalation' | 'apex_close_case' | 'apex_resolve_request';
  record: string;
  changes: Record<string, string | null>;
  before: Record<string, unknown>;
  rationale: string;
  status: string;
  createdAt: string;
  expiresAt: string;
  decidedBy?: string;
  result?: Record<string, unknown>;
}
export interface ChatResponse {
  answer: string;
  isError: boolean;
  toolCalls: ToolCall[];
  proposals: Proposal[];
  metrics: { runtime: string; model: string | null; wallMs: number; modelCalls: number; salesforceApiCalls: number | null };
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json', 'X-HAL-Client': 'web' },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 409) throw new Error((json as { message?: string }).message ?? `HTTP ${res.status}`);
  return json as T;
}

export const api = {
  health: () => call<{ domains?: string[] }>('GET', '/api/health'),
  chat: (message: string, history: Array<{ role: string; text: string }>) => call<ChatResponse>('POST', '/api/chat', { message, history }),
  proposals: (status?: string) => call<Proposal[]>('GET', `/api/proposals${status ? `?status=${status}` : ''}`),
  approve: (id: string) => call<Proposal>('POST', `/api/proposals/${id}/approve`, { confirm: true }),
  reject: (id: string, reason: string) => call<Proposal>('POST', `/api/proposals/${id}/reject`, { reason }),
};
