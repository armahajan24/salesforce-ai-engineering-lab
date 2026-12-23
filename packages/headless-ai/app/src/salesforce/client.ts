import type { AuthProvider, SfSession } from './auth.js';
import { SalesforceError, classifyHttpError } from './errors.js';

/** My Domain hosts that only exist for non-production orgs (Developer Edition, sandbox, scratch). */
export const NON_PRODUCTION_HOST = /\.(develop|sandbox|scratch)\.my\.salesforce\.com$/i;
export interface ApiCallRecord {
  method: string;
  path: string;
  status: number | 'timeout' | 'network';
  ms: number;
}

export interface ClientOptions {
  apiVersion: string;
  timeoutMs: number;
  allowedInstanceSuffix?: string | undefined;
  allowProduction?: boolean;
  fetchImpl?: typeof fetch;
}

/**
 * Thin Salesforce REST client.
 * - every call runs as the authenticated (least-privilege) user: Salesforce enforces CRUD, FLS and sharing
 * - one transparent re-auth on 401, never more (no retry storms)
 * - hard timeout per request
 * - records every API call so evals can report real API consumption
 */
export class SalesforceClient {
  readonly calls: ApiCallRecord[] = [];
  private guardChecked = false;
  private readonly fetchImpl: typeof fetch;

  constructor(
    private readonly auth: AuthProvider,
    private readonly opts: ClientOptions,
  ) {
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  get apiVersion(): string {
    return this.opts.apiVersion;
  }

  dataPath(rest: string): string {
    return `/services/data/v${this.opts.apiVersion}${rest}`;
  }

  async session(): Promise<SfSession> {
    return this.auth.getSession();
  }

  /** For callers that use fetch directly (Models API, Agent API): get a fresh session after a 401. */
  async refreshSession(): Promise<SfSession> {
    return this.auth.refresh();
  }

  /** Refuse to talk to an unexpected org or to production unless explicitly allowed. */
  async assertSafeOrg(): Promise<void> {
    if (this.guardChecked) return;
    const s = await this.auth.getSession();
    const host = new URL(s.instanceUrl).host;
    if (this.opts.allowedInstanceSuffix && !host.endsWith(this.opts.allowedInstanceSuffix)) {
      throw new SalesforceError('POLICY', `Refusing to use org ${host}: it does not match HAL_ALLOWED_INSTANCE_SUFFIX.`);
    }
    if (this.opts.allowProduction) {
      this.guardChecked = true;
      return;
    }
    // Fail closed: the guard is marked as passed only after a positive non-production signal.
    let nonProduction = NON_PRODUCTION_HOST.test(host);
    if (!nonProduction) {
      try {
        const res = await this.send(s, 'GET', this.dataPath(`/query?q=${encodeURIComponent('SELECT IsSandbox, OrganizationType FROM Organization')}`), undefined, {});
        if (res.ok) {
          const org = ((await res.json()) as { records: Array<{ IsSandbox: boolean; OrganizationType: string }> }).records[0];
          nonProduction = org?.IsSandbox === true || org?.OrganizationType === 'Developer Edition';
        }
      } catch {
        nonProduction = false;
      }
    }
    if (!nonProduction) {
      throw new SalesforceError('POLICY', `Refusing to use ${host}: could not prove it is a sandbox, scratch or Developer Edition org. Set HAL_ALLOW_PRODUCTION=true only if you really mean it.`);
    }
    this.guardChecked = true;
  }

  async request<T>(method: string, path: string, body?: unknown, extraHeaders: Record<string, string> = {}): Promise<T> {
    await this.assertSafeOrg();
    let session = await this.auth.getSession();
    let res = await this.send(session, method, path, body, extraHeaders);
    if (res.status === 401) {
      session = await this.auth.refresh();
      res = await this.send(session, method, path, body, extraHeaders);
    }
    const text = await res.text();
    const parsed: unknown = text ? safeJson(text) : undefined;
    if (!res.ok) throw classifyHttpError(res.status, parsed);
    return parsed as T;
  }

  private async send(session: SfSession, method: string, path: string, body: unknown, extraHeaders: Record<string, string>): Promise<Response> {
    const started = Date.now();
    const url = path.startsWith('http') ? path : `${session.instanceUrl}${path}`;
    try {
      const res = await this.fetchImpl(url, {
        method,
        headers: {
          Authorization: `Bearer ${session.accessToken}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...extraHeaders,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.opts.timeoutMs),
      });
      this.calls.push({ method, path: redactPath(path), status: res.status, ms: Date.now() - started });
      return res;
    } catch (err) {
      const isTimeout = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
      this.calls.push({ method, path: redactPath(path), status: isTimeout ? 'timeout' : 'network', ms: Date.now() - started });
      if (isTimeout) throw new SalesforceError('TIMEOUT', `Salesforce did not answer within ${this.opts.timeoutMs} ms.`);
      const cause = (err as { cause?: { code?: string } })?.cause?.code ?? (err instanceof Error ? err.name : 'unknown');
      throw new SalesforceError('NETWORK', `Could not reach Salesforce (${cause}).`);
    }
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return { message: text.slice(0, 300) };
  }
}

/** Keep the path for metrics but drop query strings (they may contain record data). */
function redactPath(path: string): string {
  return path.replace(/\?.*$/, '?…');
}
