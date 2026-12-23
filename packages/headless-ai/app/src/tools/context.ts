import { loadConfig, type LabConfig } from '../config.js';
import { ProposalExecutor } from '../proposals/executor.js';
import { ProposalStore } from '../proposals/store.js';
import { SfCliAuthProvider, type AuthProvider } from '../salesforce/auth.js';
import { SalesforceClient } from '../salesforce/client.js';
import { SchemaService } from '../salesforce/schema.js';
import { SoqlBuilder } from '../salesforce/soql.js';

export interface ToolContext {
  config: LabConfig;
  client: SalesforceClient;
  schemas: SchemaService;
  soql: SoqlBuilder;
  store: ProposalStore;
  /** Free-form label written to proposals and audit rows, e.g. "claude-code-mcp" or "headless-app". */
  channel: string;
}

export function createContext(opts: { channel: string; auth?: AuthProvider; config?: LabConfig; fetchImpl?: typeof fetch }): ToolContext {
  const config = opts.config ?? loadConfig();
  const client = new SalesforceClient(opts.auth ?? new SfCliAuthProvider(config.sfOrgAlias), {
    apiVersion: config.apiVersion,
    timeoutMs: config.requestTimeoutMs,
    allowedInstanceSuffix: config.allowedInstanceSuffix,
    allowProduction: config.allowProduction,
    ...(opts.fetchImpl ? { fetchImpl: opts.fetchImpl } : {}),
  });
  const schemas = new SchemaService(client);
  return { config, client, schemas, soql: new SoqlBuilder(schemas), store: new ProposalStore(config.dataDir, config.proposalTtlMs), channel: opts.channel };
}

export function createExecutor(ctx: ToolContext): ProposalExecutor {
  return new ProposalExecutor(ctx.client, ctx.store);
}
