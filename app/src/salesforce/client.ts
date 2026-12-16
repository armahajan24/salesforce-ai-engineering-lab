import type { AuthProvider, SfSession } from './auth.js';
import { SalesforceError, classifyHttpError } from './errors.js';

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

  /** Refuse to talk to an unexpected org or to production unless explicitly allowed. */
  async assertSafeOrg(): Promise<void> {
    if (this.guardChecked) return;
    const s = await this.auth.getSession();
    const host = new URL(s.instanceUrl).host;
    if (this.opts.allowedInstanceSuffix && !host.endsWith(this.opts.allowedInstanceSuffix)) {
      throw new SalesforceError('POLICY', `Refusing to use org ${host}: it does not match HAL_ALLOWED_INSTANCE_SUFFIX.`);
    }
    this.guardChecked = true; // set before the query below so it does not recurse
    if (!this.opts.allowProduction) {
      const res = await this.request<{ records: Array<{ IsSandbox: boolean; OrganizationType: string }> }>(
        'GET',
        this.dataPath(`/query?q=${encodeURIComponent('SELECT IsSandbox, OrganizationType FROM Organization')}`),
      );
      const org = res.records[0];
      const nonProduction = org?.IsSandbox === true || org?.OrganizationType === 'Developer Edition';
      if (!nonProduction) {
        this.guardChecked = false;
        throw new SalesforceError('POLICY', 'Refusing to run against a production org. Set HAL_ALLOW_PRODUCTION=true only if you really mean it.');
      }
    }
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
      throw new SalesforceError('NETWORK', 'Could not reach Salesforce.');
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
