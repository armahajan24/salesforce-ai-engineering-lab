/**
 * Tools of the optional `service-requests` domain (flagship demo). Same contract as the Case tools:
 * reads run as the least-privilege integration user, writes are only proposed.
 */
import { z } from 'zod';
import { SalesforceError } from '../salesforce/errors.js';
import { SERVICE_REQUEST } from '../salesforce/schema.js';
import { sanitizeRecord } from '../security/untrusted.js';
import type { ToolContext } from './context.js';
import { PROPOSAL_NOTE, SF_ID, validatePicklist, type ToolDefinition } from './shared.js';

const FIELDS = ['Id', 'Name', 'Subject__c', 'Description__c', 'Category__c', 'Priority__c', 'Status__c', 'Due_At__c', 'Resolution__c', 'Resolved_At__c', 'CreatedDate', 'LastModifiedDate'];

const contextInput = z
  .object({
    requestId: z.string().regex(SF_ID).optional(),
    requestNumber: z.string().regex(/^SR-\d{5,10}$/).optional().describe('Request number, e.g. SR-00012'),
  })
  .refine((v) => !!v.requestId !== !!v.requestNumber, { message: 'Provide exactly one of requestId or requestNumber' });
const updateInput = z.object({
  requestId: z.string().regex(SF_ID),
  changes: z
    .object({ Priority__c: z.string().max(40).optional(), Category__c: z.string().max(40).optional(), Status__c: z.string().max(40).optional() })
    .strict()
    .refine((c) => Object.keys(c).length > 0, { message: 'At least one change is required' }),
  rationale: z.string().min(10).max(1000).describe('Why this change is correct, shown to the human approver'),
});
const resolutionInput = z.object({
  requestId: z.string().regex(SF_ID),
  resolution: z.string().min(20).max(2000).describe('What was done, as told by the user. Stored on the request.'),
});

async function load(ctx: ToolContext, where: string): Promise<Record<string, unknown>> {
  const res = await ctx.client.request<{ records: Array<Record<string, unknown>> }>(
    'GET',
    ctx.client.dataPath(`/query?q=${encodeURIComponent(`SELECT ${FIELDS.join(', ')} FROM ${SERVICE_REQUEST} WHERE ${where} LIMIT 1`)}`),
  );
  const record = res.records[0];
  if (!record) throw new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Service request not found or you do not have access to it.');
  return record;
}

export const SERVICE_REQUEST_TOOLS: ToolDefinition[] = [
  {
    name: 'get_service_request',
    description: `Read one service request by id or number (SR-00012) with subject, description, category, priority, status and due date. To list service requests use query_records with object ${SERVICE_REQUEST}; "open" means Status__c != Resolved, "overdue" means open and Due_At__c < now.`,
    schema: contextInput,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof contextInput>) => {
      const r = await load(ctx, input.requestId ? `Id = '${input.requestId}'` : `Name = '${input.requestNumber}'`);
      const due = r.Due_At__c ? Date.parse(String(r.Due_At__c)) : null;
      return { serviceRequest: { ...sanitizeRecord(r), overdue: r.Status__c !== 'Resolved' && due !== null && due < Date.now() } };
    },
  },
  {
    name: 'propose_service_request_update',
    description: `Propose changing Priority__c, Category__c or Status__c (New/In Progress/Waiting only) of a service request. Changing the priority recalculates the due date in Salesforce. ${PROPOSAL_NOTE}`,
    schema: updateInput,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof updateInput>) => {
      const changes: Record<string, string> = {};
      for (const [field, value] of Object.entries(input.changes)) {
        if (value !== undefined) changes[field] = await validatePicklist(ctx, SERVICE_REQUEST, field, value);
      }
      if (changes.Status__c === 'Resolved') throw new SalesforceError('VALIDATION', 'Use propose_service_request_resolution to resolve a request.');
      // Moving a request to Personnel would hide it from this user and from the audit reader: a person does that in Salesforce.
      if (changes.Category__c === 'Personnel') throw new SalesforceError('VALIDATION', 'Requests cannot be moved to Personnel through the assistant.');
      const current = await load(ctx, `Id = '${input.requestId}'`);
      if (current.Status__c === 'Resolved') throw new SalesforceError('VALIDATION', 'Resolved requests cannot be updated through the assistant.');
      const before = Object.fromEntries(Object.keys(changes).map((f) => [f, current[f] ?? null]));
      if (Object.entries(changes).every(([f, v]) => before[f] === v)) return { proposalCreated: false, message: 'No change needed: the request already has these values.' };
      const p = ctx.store.create({
        kind: 'record_update', objectName: SERVICE_REQUEST, recordId: String(current.Id), recordLabel: `Service request ${current.Name}`, recordVersion: String(current.LastModifiedDate),
        changes, before, rationale: input.rationale, channel: ctx.channel,
      });
      return { proposalCreated: true, proposalId: p.id, status: p.status, record: p.recordLabel, diff: Object.keys(changes).map((f) => ({ field: f, from: before[f], to: changes[f] })), expiresAt: p.expiresAt, note: PROPOSAL_NOTE };
    },
  },
  {
    name: 'propose_service_request_resolution',
    description: `Propose resolving a service request through the Apex action "SRM: Resolve Service Request" (requires an explanation, idempotent, audited). ${PROPOSAL_NOTE}`,
    schema: resolutionInput,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof resolutionInput>) => {
      const current = await load(ctx, `Id = '${input.requestId}'`);
      if (current.Status__c === 'Resolved') return { proposalCreated: false, message: 'Service request is already resolved. No proposal created.' };
      const p = ctx.store.create({
        kind: 'apex_resolve_request', objectName: SERVICE_REQUEST, recordId: String(current.Id), recordLabel: `Service request ${current.Name}`, recordVersion: String(current.LastModifiedDate),
        changes: { resolution: input.resolution }, before: { Status__c: current.Status__c ?? null }, rationale: input.resolution, channel: ctx.channel,
      });
      return { proposalCreated: true, proposalId: p.id, status: p.status, record: p.recordLabel, action: 'Apex: SrmResolveRequestAction', effect: { Status__c: `${current.Status__c} -> Resolved` }, expiresAt: p.expiresAt, note: PROPOSAL_NOTE };
    },
  },
];
