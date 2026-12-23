import { execFile } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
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
const isWin = process.platform === 'win32';
/** On Windows `sf` is a .cmd shim that needs a shell, and Node joins args with spaces: quote them ourselves. */
const winQuote = (a: string): string => (/^[A-Za-z0-9_./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);

export async function runSf(args: string[]): Promise<unknown> {
  // Only fixed strings and a validated alias are passed, so no model-controlled text reaches the shell.
  const finalArgs = isWin ? args.map(winQuote) : args;
  try {
    const { stdout } = await execFileAsync('sf', finalArgs, {
      shell: isWin,
      maxBuffer: 10 * 1024 * 1024,
      env: { ...process.env, SF_DISABLE_TELEMETRY: 'true', SF_SKIP_NEW_VERSION_CHECK: 'true' },
    });
    return JSON.parse(stdout);
  } catch (err) {
    const stdout = (err as { stdout?: string }).stdout;
    if (stdout) {
      try {
        return JSON.parse(stdout);
      } catch {
        /* fall through */
      }
    }
    throw err;
  }
}

/** The nearest `.sfai.json` lists the orgs this repository may use. Without one (package used alone) nothing is restricted here. */
export function assertAliasAllowed(alias: string, startDir = path.dirname(fileURLToPath(import.meta.url))): void {
  for (let dir = startDir; ; dir = path.dirname(dir)) {
    const file = path.join(dir, '.sfai.json');
    if (existsSync(file)) {
      const allowed = (JSON.parse(readFileSync(file, 'utf8')) as { allowedOrgs?: string[] }).allowedOrgs ?? [];
      if (!allowed.some((o) => o.toLowerCase() === alias.toLowerCase())) throw new SalesforceError('POLICY', `Org alias ${alias} is not in allowedOrgs of .sfai.json.`);
      return;
    }
    if (path.dirname(dir) === dir) return;
  }
}

/**
 * Development auth: reuse an org the developer already authorized with the sf CLI
 * (`sf org login jwt` for the integration user). The CLI owns the private key and the
 * refresh logic; this process only holds a short-lived access token in memory.
 *
 * Note: recent sf CLI versions REDACT the token in `sf org display`; the supported way to
 * read it is `sf org auth show-access-token` (see docs/ai-experiment-log.md, F7).
 */
export class SfCliAuthProvider implements AuthProvider {
  private cached: SfSession | undefined;

  constructor(private readonly alias: string) {
    if (!ALIAS_PATTERN.test(alias)) throw new SalesforceError('POLICY', `Invalid org alias: ${alias}`);
    assertAliasAllowed(alias);
  }

  describe(): string {
    return `sf-cli:${this.alias}`;
  }

  async getSession(): Promise<SfSession> {
    if (this.cached) return this.cached;
    this.cached = await this.load();
    return this.cached;
  }

  async refresh(): Promise<SfSession> {
    this.cached = undefined;
    // Any authenticated CLI call makes the CLI refresh an expired token (JWT bearer or refresh token).
    await runSf(['data', 'query', '--query', 'SELECT Id FROM Organization LIMIT 1', '--target-org', this.alias, '--json']).catch(() => undefined);
    this.cached = await this.load();
    return this.cached;
  }

  private async load(): Promise<SfSession> {
    type Out = { status?: number; result?: { accessToken?: string; instanceUrl?: string; username?: string } };
    let display: Out;
    let token: Out;
    try {
      [display, token] = (await Promise.all([
        runSf(['org', 'display', '--target-org', this.alias, '--json']),
        runSf(['org', 'auth', 'show-access-token', '--target-org', this.alias, '--no-prompt', '--json']),
      ])) as [Out, Out];
    } catch {
      throw new SalesforceError('AUTH_FAILED', `sf CLI could not provide a session for alias "${this.alias}". Run setup/create-integration-user.mjs.`);
    }
    const instanceUrl = display.result?.instanceUrl;
    const accessToken = token.result?.accessToken;
    if (!instanceUrl || !accessToken || accessToken.startsWith('[REDACTED]')) {
      throw new SalesforceError('AUTH_FAILED', `sf CLI returned no usable session for alias "${this.alias}".`);
    }
    return { accessToken, instanceUrl: instanceUrl.replace(/\/$/, ''), username: display.result?.username ?? 'unknown' };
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
