import type { SalesforceClient } from '../salesforce/client.js';
import { SalesforceError, classifyHttpError } from '../salesforce/errors.js';
import { ProposalStateError, type Proposal, type ProposalStore } from './store.js';

interface CompositeSubResponse {
  body: unknown;
  httpStatusCode: number;
  referenceId: string;
}

interface ActionResult {
  isSuccess: boolean;
  outputValues?: Record<string, unknown> | null;
  errors?: Array<{ statusCode?: string; message?: string }> | null;
}

const ROLLBACK_CODES = new Set(['PROCESSING_HALTED', 'ALL_OR_NONE_OPERATION_ROLLED_BACK']);

/**
 * Executes a proposal AFTER a human approved it. This code path is not reachable from the
 * model: no MCP tool and no Claude tool maps to it. Only the web server's approve endpoint
 * and the local `npm run approve` CLI call it.
 */
export class ProposalExecutor {
  constructor(
    private readonly client: SalesforceClient,
    private readonly store: ProposalStore,
  ) {}

  async approve(id: string, approver: string): Promise<Proposal> {
    const p = this.store.claimForExecution(id, approver);
    try {
      const result = await this.execute(p, approver);
      return this.store.finish(p, result.ok ? 'succeeded' : 'failed', result);
    } catch (err) {
      const detail =
        err instanceof SalesforceError ? err.toToolResult() : err instanceof ProposalStateError ? { error: err.code, message: err.message } : { error: 'UNEXPECTED', message: String(err) };
      return this.store.finish(p, 'failed', { ok: false, ...detail });
    }
  }

  private async execute(p: Proposal, approver: string): Promise<{ ok: boolean } & Record<string, unknown>> {
    switch (p.kind) {
      case 'record_update':
        return this.executeUpdate(p, approver);
      case 'flow_escalation':
        return this.executeFlow(p, approver);
      case 'apex_close_case':
        return this.executeApex(p);
      case 'apex_resolve_request':
        return this.executeResolveRequest(p, approver);
    }
  }

  /** Optimistic concurrency: refuse if the record changed since the proposal was shown to the human. */
  private async assertNotStale(p: Proposal): Promise<void> {
    const expected: Record<string, unknown> = { ...p.before, ...(p.recordVersion ? { LastModifiedDate: p.recordVersion } : {}) };
    const fields = Object.keys(expected).filter((f) => f !== 'Id');
    if (!fields.length) return;
    const current = await this.client.request<Record<string, unknown>>('GET', this.client.dataPath(`/sobjects/${p.objectName}/${p.recordId}?fields=${fields.join(',')}`));
    const changed = fields.filter((f) => (current[f] ?? null) !== (expected[f] ?? null));
    if (changed.length) {
      throw new ProposalStateError('STALE', `Record changed since the proposal was created (${changed.join(', ')}). Ask the assistant for a fresh proposal.`);
    }
  }

  private auditBody(p: Proposal, action: string, approver: string, keySuffix = ''): Record<string, unknown> {
    return {
      Action__c: action,
      Target_Record_Id__c: p.recordId,
      Idempotency_Key__c: `${p.id}${keySuffix}`,
      Proposal_Id__c: p.id,
      Channel__c: p.channel.slice(0, 40),
      Approved_By__c: approver.slice(0, 120),
      Request_JSON__c: JSON.stringify({ changes: p.changes, before: p.before, rationale: p.rationale }).slice(0, 32000),
    };
  }

  private async executeUpdate(p: Proposal, approver: string): Promise<{ ok: boolean } & Record<string, unknown>> {
    await this.assertNotStale(p);
    const action = p.objectName === 'Case' ? 'UPDATE_CASE' : 'UPDATE_SERVICE_REQUEST';
    // One Composite request, allOrNone: the audit row (unique idempotency key) and the record
    // update commit together or not at all. A replayed approval fails on DUPLICATE_VALUE.
    const res = await this.client.request<{ compositeResponse: CompositeSubResponse[] }>('POST', this.client.dataPath('/composite'), {
      allOrNone: true,
      compositeRequest: [
        {
          method: 'POST',
          url: this.client.dataPath('/sobjects/Hal_Action_Audit__c'),
          referenceId: 'audit',
          body: { ...this.auditBody(p, action, approver), Outcome__c: 'Succeeded', Result_JSON__c: JSON.stringify({ applied: p.changes }) },
        },
        { method: 'PATCH', url: this.client.dataPath(`/sobjects/${p.objectName}/${p.recordId}`), referenceId: 'update', ...(p.recordVersion ? { httpHeaders: { 'If-Unmodified-Since': new Date(p.recordVersion).toUTCString() } } : {}), body: p.changes },
      ],
    });
    const failure = res.compositeResponse.find((r) => r.httpStatusCode >= 400 && !isRollbackOnly(r.body));
    if (failure?.httpStatusCode === 412) {
      // Someone saved the record between our check and the write. Salesforce rolled both rows back.
      throw new ProposalStateError('STALE', 'Record changed while the approval was being written. Ask the assistant for a fresh proposal.');
    }
    if (failure) {
      const err = classifyHttpError(failure.httpStatusCode, failure.body);
      await this.recordFailure(p, action, approver, err);
      return { ok: false, ...err.toToolResult(), failedStep: failure.referenceId };
    }
    const audit = res.compositeResponse.find((r) => r.referenceId === 'audit')?.body as { id?: string } | undefined;
    return { ok: true, applied: p.changes, auditRecordId: audit?.id, apiCalls: 2 };
  }

  private async executeFlow(p: Proposal, approver: string): Promise<{ ok: boolean } & Record<string, unknown>> {
    await this.assertNotStale(p);
    const out = await this.client.request<ActionResult[]>('POST', this.client.dataPath('/actions/custom/flow/Hal_Escalate_Case'), {
      inputs: [{ caseId: p.recordId, reason: p.changes.reason ?? '' }],
    });
    const r = out[0];
    const code = String(r?.outputValues?.resultCode ?? (r?.isSuccess ? 'UNKNOWN' : 'FAILED'));
    const message = String(r?.outputValues?.resultMessage ?? r?.errors?.[0]?.message ?? '');
    const ok = r?.isSuccess === true && code === 'ESCALATED';
    await this.client
      .request('POST', this.client.dataPath('/sobjects/Hal_Action_Audit__c'), {
        ...this.auditBody(p, 'FLOW_ESCALATE_CASE', approver),
        Outcome__c: ok ? 'Succeeded' : 'Rejected',
        Result_JSON__c: JSON.stringify({ code, message }),
      })
      .catch(() => undefined); // audit failure must not hide the business result; it is also in the local audit log
    return { ok, code, message };
  }

  private async executeApex(p: Proposal): Promise<{ ok: boolean } & Record<string, unknown>> {
    await this.assertNotStale(p);
    // Idempotency and the Salesforce-side audit row are enforced inside Apex (HalCaseResolutionService).
    const out = await this.client.request<ActionResult[]>('POST', this.client.dataPath('/actions/custom/apex/HalCloseCaseAction'), {
      inputs: [{ caseId: p.recordId, resolution: p.changes.resolution ?? '', idempotencyKey: p.id, channel: p.channel.slice(0, 40) }],
    });
    const r = out[0];
    const v = r?.outputValues ?? {};
    return { ok: v.success === true, code: v.code, message: v.message, auditRecordId: v.auditId, errors: r?.errors ?? undefined };
  }

  private async executeResolveRequest(p: Proposal, approver: string): Promise<{ ok: boolean } & Record<string, unknown>> {
    await this.assertNotStale(p);
    // Idempotency, business rules and the audit row are enforced inside Apex (SrmResolutionService).
    const out = await this.client.request<ActionResult[]>('POST', this.client.dataPath('/actions/custom/apex/SrmResolveRequestAction'), {
      inputs: [{ requestId: p.recordId, resolution: p.changes.resolution ?? '', idempotencyKey: p.id, proposalId: p.id, approvedBy: approver.slice(0, 120), channel: p.channel.slice(0, 40) }],
    });
    const v = out[0]?.outputValues ?? {};
    return { ok: v.success === true, code: v.code, message: v.message, auditRecordId: v.auditId, errors: out[0]?.errors ?? undefined };
  }

  private async recordFailure(p: Proposal, action: string, approver: string, err: SalesforceError): Promise<void> {
    await this.client
      .request('POST', this.client.dataPath('/sobjects/Hal_Action_Audit__c'), {
        ...this.auditBody(p, action, approver, '#failed'),
        Outcome__c: err.kind === 'DUPLICATE' ? 'Rejected' : 'Failed',
        Result_JSON__c: JSON.stringify(err.toToolResult()),
      })
      .catch(() => undefined);
  }
}

function isRollbackOnly(body: unknown): boolean {
  const first = Array.isArray(body) ? (body[0] as { errorCode?: string } | undefined) : undefined;
  return !!first?.errorCode && ROLLBACK_CODES.has(first.errorCode);
}
