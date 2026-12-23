import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const APP_ROOT = path.resolve(here, '..');
export const REPO_ROOT = path.resolve(APP_ROOT, '..');

/** Minimal .env loader (no dependency). Real environment variables win. */
function loadDotEnv(): void {
  const file = path.join(REPO_ROOT, '.env');
  if (!existsSync(file)) return;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
    if (!m || line.trimStart().startsWith('#')) continue;
    const [, key, raw] = m;
    if (key && process.env[key] === undefined) process.env[key] = (raw ?? '').replace(/^"(.*)"$/, '$1');
  }
}
loadDotEnv();

export interface LabConfig {
  /** sf CLI alias the runtime uses. Should be the least-privilege integration user. */
  sfOrgAlias: string;
  /** If set, the resolved instance URL host must end with this value (guards against the wrong org). */
  allowedInstanceSuffix: string | undefined;
  /** Production orgs are refused unless explicitly allowed. */
  allowProduction: boolean;
  apiVersion: string;
  requestTimeoutMs: number;
  dataDir: string;
  proposalTtlMs: number;
  approverName: string;
  agentApiName: string | undefined;
  claudeModel: string;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): LabConfig {
  return {
    sfOrgAlias: env.HAL_SF_ORG ?? 'HalIntegration',
    allowedInstanceSuffix: env.HAL_ALLOWED_INSTANCE_SUFFIX || undefined,
    allowProduction: env.HAL_ALLOW_PRODUCTION === 'true',
    apiVersion: env.HAL_SF_API_VERSION ?? '66.0',
    requestTimeoutMs: Number(env.HAL_SF_TIMEOUT_MS ?? 20000),
    dataDir: env.HAL_DATA_DIR ?? path.join(APP_ROOT, '.data'),
    proposalTtlMs: Number(env.HAL_PROPOSAL_TTL_MS ?? 15 * 60 * 1000),
    approverName: env.HAL_APPROVER_NAME ?? 'local-operator',
    agentApiName: env.HAL_AGENT_API_NAME || undefined,
    claudeModel: env.HAL_CLAUDE_MODEL ?? 'claude-opus-5-5',
  };
}
