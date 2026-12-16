import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { SalesforceError } from './errors.js';

const execFileAsync = promisify(execFile);

export interface SfSession {
  accessToken: string;
  instanceUrl: string;
  username: string;
}

/** Supplies a Salesforce session. Implementations keep tokens server-side only. */
export interface AuthProvider {
  getSession(): Promise<SfSession>;
  /** Called after a 401. Must return a fresh session or throw AUTH_FAILED. */
  refresh(): Promise<SfSession>;
  describe(): string;
}

const ALIAS_PATTERN = /^[A-Za-z0-9_.@-]{1,80}$/;

async function runSf(args: string[]): Promise<unknown> {
  // On Windows `sf` is a .cmd shim and needs a shell. Arguments are fixed strings plus a
  // validated alias, so no user/model-controlled text ever reaches the shell.
  const { stdout } = await execFileAsync('sf', args, {
    shell: process.platform === 'win32',
    maxBuffer: 10 * 1024 * 1024,
    env: { ...process.env, SF_DISABLE_TELEMETRY: 'true', SF_SKIP_NEW_VERSION_CHECK: 'true' },
  });
  return JSON.parse(stdout);
}

/**
 * Development auth: reuse an org the developer already authorized with the sf CLI
 * (`sf org login jwt` for the integration user). The CLI owns refresh tokens and
 * private keys; this process only ever holds a short-lived access token in memory.
 */
export class SfCliAuthProvider implements AuthProvider {
  private cached: SfSession | undefined;

  constructor(private readonly alias: string) {
    if (!ALIAS_PATTERN.test(alias)) throw new SalesforceError('POLICY', `Invalid org alias: ${alias}`);
  }

  describe(): string {
    return `sf-cli:${this.alias}`;
  }

  async getSession(): Promise<SfSession> {
    if (this.cached) return this.cached;
    this.cached = await this.display();
    return this.cached;
  }

  async refresh(): Promise<SfSession> {
    this.cached = undefined;
    try {
      // Any authenticated CLI call makes the CLI refresh an expired token (JWT or refresh-token flow).
      await runSf(['data', 'query', '--query', 'SELECT Id FROM Organization LIMIT 1', '--target-org', this.alias, '--json']);
    } catch {
      // fall through: display() reports the real auth failure
    }
    this.cached = await this.display();
    return this.cached;
  }

  private async display(): Promise<SfSession> {
    let out: { result?: { accessToken?: string; instanceUrl?: string; username?: string } };
    try {
      out = (await runSf(['org', 'display', '--target-org', this.alias, '--json'])) as typeof out;
    } catch {
      throw new SalesforceError('AUTH_FAILED', `sf CLI could not provide a session for alias "${this.alias}". Run the setup script to log in.`);
    }
    const r = out.result;
    if (!r?.accessToken || !r.instanceUrl) {
      throw new SalesforceError('AUTH_FAILED', `sf CLI returned no session for alias "${this.alias}".`);
    }
    return { accessToken: r.accessToken, instanceUrl: r.instanceUrl.replace(/\/$/, ''), username: r.username ?? 'unknown' };
  }
}

/** For tests and for callers that already hold a token (e.g. a per-user OAuth session). */
export class StaticAuthProvider implements AuthProvider {
  constructor(
    private session: SfSession,
    private readonly onRefresh?: () => Promise<SfSession>,
  ) {}
  describe(): string {
    return 'static';
  }
  async getSession(): Promise<SfSession> {
    return this.session;
  }
  async refresh(): Promise<SfSession> {
    if (!this.onRefresh) throw new SalesforceError('AUTH_FAILED', 'Session expired and cannot be refreshed.');
    this.session = await this.onRefresh();
    return this.session;
  }
}
