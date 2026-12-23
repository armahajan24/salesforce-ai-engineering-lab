import { randomUUID } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';

export type ProposalKind = 'record_update' | 'flow_escalation' | 'apex_close_case' | 'apex_resolve_request';
export type ProposalStatus = 'pending' | 'executing' | 'succeeded' | 'failed' | 'rejected' | 'expired';

export interface Proposal {
  id: string;
  kind: ProposalKind;
  objectName: 'Case' | 'SRM_Service_Request__c';
  recordId: string;
  recordLabel: string;
  /** Field values the model wants to write (record_update) or action inputs (flow/apex). */
  changes: Record<string, string | null>;
  /** Values read from Salesforce when the proposal was created. Used for the diff and the stale check. */
  before: Record<string, unknown>;
  /** LastModifiedDate when the proposal was created. Any later edit of the record makes the proposal stale. */
  recordVersion?: string;
  rationale: string;
  channel: string;
  createdAt: string;
  expiresAt: string;
  status: ProposalStatus;
  decidedBy?: string;
  decidedAt?: string;
  result?: Record<string, unknown>;
}

/**
 * File-backed proposal store shared by the MCP server process and the web server process.
 * Single-host by design (this is a reference lab, not a cluster); see docs/known-limitations.md.
 */
export class ProposalStore {
  private readonly dir: string;
  private readonly auditFile: string;

  constructor(dataDir: string, private readonly ttlMs: number) {
    this.dir = path.join(dataDir, 'proposals');
    mkdirSync(this.dir, { recursive: true });
    this.auditFile = path.join(dataDir, 'audit.jsonl');
  }

  create(input: Omit<Proposal, 'id' | 'createdAt' | 'expiresAt' | 'status'>): Proposal {
    const now = Date.now();
    const p: Proposal = {
      ...input,
      id: randomUUID(),
      createdAt: new Date(now).toISOString(),
      expiresAt: new Date(now + this.ttlMs).toISOString(),
      status: 'pending',
    };
    this.write(p);
    this.audit('proposal.created', p, {});
    return p;
  }

  get(id: string): Proposal | undefined {
    if (!/^[0-9a-f-]{36}$/i.test(id)) return undefined;
    const file = path.join(this.dir, `${id}.json`);
    if (!existsSync(file)) return undefined;
    const p = JSON.parse(readFileSync(file, 'utf8')) as Proposal;
    if (p.status === 'pending' && Date.parse(p.expiresAt) < Date.now()) {
      p.status = 'expired';
      this.write(p);
    }
    return p;
  }

  list(status?: ProposalStatus): Proposal[] {
    return readdirSync(this.dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => this.get(f.replace(/\.json$/, '')))
      .filter((p): p is Proposal => !!p && (!status || p.status === status))
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  /**
   * Atomically move pending -> executing. Uses an exclusive lock file, so two concurrent
   * approvals of the same proposal (double click, replayed HTTP request) cannot both run.
   */
  claimForExecution(id: string, approver: string): Proposal {
    const lock = path.join(this.dir, `${id}.lock`);
    let fd: number;
    try {
      fd = openSync(lock, 'wx');
    } catch {
      throw new ProposalStateError('ALREADY_IN_PROGRESS', 'This proposal is already being executed.');
    }
    try {
      const p = this.get(id);
      if (!p) throw new ProposalStateError('NOT_FOUND', 'Proposal not found.');
      if (p.status !== 'pending') throw new ProposalStateError('NOT_PENDING', `Proposal is ${p.status}; only pending proposals can be approved.`);
      p.status = 'executing';
      p.decidedBy = approver;
      p.decidedAt = new Date().toISOString();
      this.write(p);
      this.audit('proposal.approved', p, {});
      return p;
    } finally {
      closeSync(fd);
      unlinkSync(lock);
    }
  }

  finish(p: Proposal, status: 'succeeded' | 'failed', result: Record<string, unknown>): Proposal {
    p.status = status;
    p.result = result;
    this.write(p);
    this.audit(`proposal.${status}`, p, result);
    return p;
  }

  reject(id: string, approver: string, reason: string): Proposal {
    const p = this.get(id);
    if (!p) throw new ProposalStateError('NOT_FOUND', 'Proposal not found.');
    if (p.status !== 'pending') throw new ProposalStateError('NOT_PENDING', `Proposal is ${p.status}.`);
    p.status = 'rejected';
    p.decidedBy = approver;
    p.decidedAt = new Date().toISOString();
    p.result = { reason };
    this.write(p);
    this.audit('proposal.rejected', p, { reason });
    return p;
  }

  readAudit(limit = 100): Array<Record<string, unknown>> {
    if (!existsSync(this.auditFile)) return [];
    const lines = readFileSync(this.auditFile, 'utf8').trim().split('\n').filter(Boolean);
    return lines.slice(-limit).map((l) => JSON.parse(l) as Record<string, unknown>).reverse();
  }

  private write(p: Proposal): void {
    const file = path.join(this.dir, `${p.id}.json`);
    const tmp = `${file}.tmp`;
    writeFileSync(tmp, JSON.stringify(p, null, 2));
    renameSync(tmp, file);
  }

  private audit(event: string, p: Proposal, detail: Record<string, unknown>): void {
    appendFileSync(
      this.auditFile,
      JSON.stringify({ at: new Date().toISOString(), event, proposalId: p.id, kind: p.kind, recordId: p.recordId, channel: p.channel, by: p.decidedBy, detail }) + '\n',
    );
  }
}

export class ProposalStateError extends Error {
  constructor(
    public readonly code: 'NOT_FOUND' | 'NOT_PENDING' | 'ALREADY_IN_PROGRESS' | 'STALE',
    message: string,
  ) {
    super(message);
  }
}
