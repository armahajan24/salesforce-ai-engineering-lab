import { z } from 'zod';
import { SalesforceError, classifyHttpError } from '../salesforce/errors.js';
import { READABLE_OBJECTS } from '../salesforce/schema.js';
import { sanitizeRecord, wrapUntrusted } from '../security/untrusted.js';
import type { ToolContext } from './context.js';

const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const CASE_NUMBER = /^\d{1,10}$/;

const scalar = z.union([z.string().max(255), z.number(), z.boolean(), z.null()]);

export const schemas = {
  describe_object: z.object({
    object: z.enum(READABLE_OBJECTS).describe('Salesforce object to describe'),
  }),
  query_records: z.object({
    object: z.enum(READABLE_OBJECTS),
    fields: z.array(z.string().max(80)).max(25).describe('Field API names, or Relationship.Field for one parent level, e.g. Account.Name'),
    filters: z
      .array(
        z.object({
          field: z.string().max(80),
          operator: z.enum(['=', '!=', '<', '<=', '>', '>=', 'LIKE', 'IN', 'NOT IN']),
          value: z.union([scalar, z.array(scalar).max(100)]).describe('Typed value. Dates: YYYY-MM-DD or SOQL literals like TODAY, LAST_N_DAYS:7, N_DAYS_AGO:7'),
        }),
      )
      .max(10)
      .optional(),
    filterLogic: z.enum(['AND', 'OR']).optional(),
    orderBy: z.object({ field: z.string().max(80), direction: z.enum(['ASC', 'DESC']).optional() }).optional(),
    limit: z.number().int().min(1).max(50).optional(),
    countOnly: z.boolean().optional().describe('Return only the number of matching records'),
  }),
  get_case_context: z
    .object({
      caseId: z.string().regex(SF_ID).optional(),
      caseNumber: z.string().regex(CASE_NUMBER).optional().describe('Case number, e.g. 00001042'),
    })
    .refine((v) => !!v.caseId !== !!v.caseNumber, { message: 'Provide exactly one of caseId or caseNumber' }),
  propose_case_update: z.object({
    caseId: z.string().regex(SF_ID),
    changes: z
      .object({
        Priority: z.string().max(40).optional(),
        Status: z.string().max(40).optional(),
        Hal_Category__c: z.string().max(40).optional(),
        Type: z.string().max(40).optional(),
      })
      .strict()
      .refine((c) => Object.keys(c).length > 0, { message: 'At least one change is required' }),
    rationale: z.string().min(10).max(1000).describe('Why this change is correct, shown to the human approver'),
  }),
  propose_case_escalation: z.object({
    caseId: z.string().regex(SF_ID),
    reason: z.string().min(10).max(500).describe('Business reason for the escalation (becomes the review task description)'),
  }),
  propose_case_closure: z.object({
    caseId: z.string().regex(SF_ID),
    resolution: z.string().min(20).max(2000).describe('Resolution summary stored as an internal case comment'),
  }),
  get_proposal_status: z.object({ proposalId: z.string().uuid() }),
};

export type ToolName = keyof typeof schemas;

export interface ToolDefinition {
  name: ToolName;
  description: string;
  schema: z.ZodType;
  /** true when calling the tool can change Salesforce data (none can - proposals only). */
  writesSalesforce: false;
  handler: (ctx: ToolContext, input: never) => Promise<unknown>;
}

const PROPOSAL_NOTE =
  'This does NOT change Salesforce. It creates a pending proposal that a human must approve in the Headless Lab app (or with `npm run approve`). ' +
  'Tell the user the proposal id and that it awaits their approval. Never claim the change was made.';

const UPDATABLE_STATUS = new Set(['New', 'Working', 'Escalated']);

async function loadCase(ctx: ToolContext, caseId: string, fields: string[]): Promise<Record<string, unknown>> {
  return ctx.client.request<Record<string, unknown>>('GET', ctx.client.dataPath(`/sobjects/Case/${caseId}?fields=${fields.join(',')}`));
}

async function validatePicklist(ctx: ToolContext, field: string, value: string): Promise<string> {
  const schema = await ctx.schemas.get('Case');
  const info = schema.fields.get(field.toLowerCase());
  if (!info) throw new SalesforceError('FIELD_NOT_ACCESSIBLE', `Field ${field} is not accessible to the integration user.`);
  if (!info.updateable) throw new SalesforceError('FIELD_NOT_ACCESSIBLE', `Field ${field} is read-only for the integration user.`);
  const match = info.picklistValues.find((p) => p.toLowerCase() === value.toLowerCase());
  if (!match) throw new SalesforceError('VALIDATION', `"${value}" is not a valid ${field}. Valid values: ${info.picklistValues.join(', ')}.`);
  return match;
}

export const TOOLS: ToolDefinition[] = [
  {
    name: 'describe_object',
    description:
      'Metadata grounding. Returns the fields (API name, type, valid picklist values, relationships) that the integration user can access on an object. Call it before querying when unsure about field names or picklist values.',
    schema: schemas.describe_object,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.describe_object>) => ctx.schemas.summarize(input.object),
  },
  {
    name: 'query_records',
    description:
      'Read Accounts, Contacts, Opportunities or Cases with a structured query (no raw SOQL). Fields and picklist values are validated against live metadata; results respect the integration user\'s sharing and field-level security. Max 50 rows. For "open" cases filter IsClosed = false. For age use CreatedDate with a literal such as N_DAYS_AGO:7 (operator <) or LAST_N_DAYS:7.',
    schema: schemas.query_records,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.query_records>) => {
      const soql = await ctx.soql.build(input);
      const res = await ctx.client.request<{ totalSize: number; records: Array<Record<string, unknown>> }>(
        'GET',
        ctx.client.dataPath(`/query?q=${encodeURIComponent(soql)}`),
      );
      return { soql, totalSize: res.totalSize, records: (res.records ?? []).map(sanitizeRecord) };
    },
  },
  {
    name: 'get_case_context',
    description:
      'Retrieve one Case with its account, contact, comments, field history and open tasks in a single Composite API call, for summaries and next-step recommendations. Customer-written text is wrapped in <untrusted_record_text> tags.',
    schema: schemas.get_case_context,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.get_case_context>) => {
      let caseId = input.caseId;
      if (!caseId) {
        const r = await ctx.client.request<{ records: Array<{ Id: string }> }>(
          'GET',
          ctx.client.dataPath(`/query?q=${encodeURIComponent(`SELECT Id FROM Case WHERE CaseNumber = '${input.caseNumber}' LIMIT 1`)}`),
        );
        caseId = r.records[0]?.Id;
        if (!caseId) throw new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Case not found or you do not have access to it.');
      }
      const v = `v${ctx.client.apiVersion}`;
      const q = (soql: string) => `/services/data/${v}/query?q=${encodeURIComponent(soql)}`;
      const res = await ctx.client.request<{ compositeResponse: Array<{ referenceId: string; httpStatusCode: number; body: unknown }> }>(
        'POST',
        ctx.client.dataPath('/composite'),
        {
          allOrNone: false,
          compositeRequest: [
            {
              method: 'GET',
              referenceId: 'case',
              url: q(
                `SELECT Id, CaseNumber, Subject, Description, Status, Priority, Origin, Type, Reason, Hal_Category__c, IsClosed, CreatedDate, Hal_Reported_On__c, Account.Name, Account.Industry, Contact.Name, Contact.Title FROM Case WHERE Id = '${caseId}'`,
              ),
            },
            { method: 'GET', referenceId: 'comments', url: q(`SELECT CommentBody, IsPublished, CreatedDate FROM CaseComment WHERE ParentId = '${caseId}' ORDER BY CreatedDate DESC LIMIT 20`) },
            { method: 'GET', referenceId: 'history', url: q(`SELECT Field, OldValue, NewValue, CreatedDate FROM CaseHistory WHERE CaseId = '${caseId}' ORDER BY CreatedDate DESC LIMIT 20`) },
            { method: 'GET', referenceId: 'tasks', url: q(`SELECT Subject, Status, Priority, ActivityDate FROM Task WHERE WhatId = '${caseId}' AND IsClosed = false LIMIT 20`) },
          ],
        },
      );
      const byRef = Object.fromEntries(res.compositeResponse.map((r) => [r.referenceId, r]));
      // A schema/permission error on the main query must not masquerade as "not found" (experiment log F10).
      const main = byRef.case;
      if (main && main.httpStatusCode >= 400 && main.httpStatusCode !== 404) throw classifyHttpError(main.httpStatusCode, main.body);
      const records = (ref: string) => {
        const r = byRef[ref];
        if (!r || r.httpStatusCode >= 400) return { unavailable: true };
        return ((r.body as { records?: Array<Record<string, unknown>> }).records ?? []).map(sanitizeRecord);
      };
      const caseRecords = records('case');
      if (!Array.isArray(caseRecords) || caseRecords.length === 0) throw new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Case not found or you do not have access to it.');
      const c = caseRecords[0]!;
      const ageDays = Math.floor((Date.now() - Date.parse(String(c.CreatedDate))) / 86_400_000);
      return { case: { ...c, ageDays }, comments: records('comments'), history: records('history'), openTasks: records('tasks'), apiCalls: 1 };
    },
  },
  {
    name: 'propose_case_update',
    description: `Propose changing Priority, Status (New/Working/Escalated only), Hal_Category__c or Type on a Case. Values are validated against live picklists and the current values are captured for the approval diff. ${PROPOSAL_NOTE}`,
    schema: schemas.propose_case_update,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.propose_case_update>) => {
      const changes: Record<string, string> = {};
      for (const [field, value] of Object.entries(input.changes)) {
        if (value === undefined) continue;
        const canonical = await validatePicklist(ctx, field, value);
        if (field === 'Status' && !UPDATABLE_STATUS.has(canonical)) {
          throw new SalesforceError('VALIDATION', `Status "${canonical}" cannot be set by an update proposal. Use propose_case_closure to close a case.`);
        }
        changes[field] = canonical;
      }
      const current = await loadCase(ctx, input.caseId, ['CaseNumber', 'Subject', 'IsClosed', ...Object.keys(changes)]);
      if (current.IsClosed === true) throw new SalesforceError('VALIDATION', 'Closed cases cannot be updated through the assistant.');
      const before = Object.fromEntries(Object.keys(changes).map((f) => [f, current[f] ?? null]));
      const noop = Object.entries(changes).filter(([f, v]) => before[f] === v).map(([f]) => f);
      if (noop.length === Object.keys(changes).length) return { proposalCreated: false, message: `No change needed: ${noop.join(', ')} already has the requested value.` };
      const p = ctx.store.create({
        kind: 'record_update',
        objectName: 'Case',
        recordId: input.caseId,
        recordLabel: `Case ${current.CaseNumber}`,
        changes,
        before,
        rationale: input.rationale,
        channel: ctx.channel,
      });
      return { proposalCreated: true, proposalId: p.id, status: p.status, record: p.recordLabel, diff: Object.keys(changes).map((f) => ({ field: f, from: before[f], to: changes[f] })), expiresAt: p.expiresAt, note: PROPOSAL_NOTE };
    },
  },
  {
    name: 'propose_case_escalation',
    description: `Propose running the approved Salesforce Flow "HAL Escalate Case" (sets Status=Escalated, Priority=High and creates a review task for the owner). ${PROPOSAL_NOTE}`,
    schema: schemas.propose_case_escalation,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.propose_case_escalation>) => {
      const current = await loadCase(ctx, input.caseId, ['CaseNumber', 'Status', 'Priority', 'IsClosed']);
      if (current.IsClosed === true) throw new SalesforceError('VALIDATION', 'Closed cases cannot be escalated.');
      if (current.Status === 'Escalated') return { proposalCreated: false, message: 'Case is already escalated. No proposal created.' };
      const p = ctx.store.create({
        kind: 'flow_escalation',
        objectName: 'Case',
        recordId: input.caseId,
        recordLabel: `Case ${current.CaseNumber}`,
        changes: { reason: input.reason },
        before: { Status: current.Status ?? null, Priority: current.Priority ?? null },
        rationale: input.reason,
        channel: ctx.channel,
      });
      return { proposalCreated: true, proposalId: p.id, status: p.status, record: p.recordLabel, action: 'Flow: HAL Escalate Case', effect: { Status: `${current.Status} -> Escalated`, Priority: `${current.Priority} -> High`, task: 'High-priority review task for the case owner' }, expiresAt: p.expiresAt, note: PROPOSAL_NOTE };
    },
  },
  {
    name: 'propose_case_closure',
    description: `Propose closing a Case through the Apex business action "HAL: Close Case With Resolution" (enforces business rules: open high-priority tasks block closure; resolution stored as an internal comment; idempotent; audited). ${PROPOSAL_NOTE}`,
    schema: schemas.propose_case_closure,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.propose_case_closure>) => {
      const current = await loadCase(ctx, input.caseId, ['CaseNumber', 'Status', 'IsClosed']);
      if (current.IsClosed === true) return { proposalCreated: false, message: 'Case is already closed. No proposal created.' };
      const p = ctx.store.create({
        kind: 'apex_close_case',
        objectName: 'Case',
        recordId: input.caseId,
        recordLabel: `Case ${current.CaseNumber}`,
        changes: { resolution: input.resolution },
        before: { Status: current.Status ?? null },
        rationale: input.resolution,
        channel: ctx.channel,
      });
      return { proposalCreated: true, proposalId: p.id, status: p.status, record: p.recordLabel, action: 'Apex: HalCloseCaseAction', effect: { Status: `${current.Status} -> Closed`, comment: 'internal resolution comment' }, expiresAt: p.expiresAt, note: PROPOSAL_NOTE };
    },
  },
  {
    name: 'get_proposal_status',
    description: 'Read the status of a proposal (pending, succeeded, failed, rejected, expired) and its execution result. Read-only.',
    schema: schemas.get_proposal_status,
    writesSalesforce: false,
    handler: async (ctx, input: z.infer<typeof schemas.get_proposal_status>) => {
      const p = ctx.store.get(input.proposalId);
      if (!p) return { error: 'NOT_FOUND', message: 'Proposal not found.' };
      return { proposalId: p.id, status: p.status, record: p.recordLabel, kind: p.kind, decidedBy: p.decidedBy, result: p.result };
    },
  },
];

/** Run a tool by name with input validation and error normalization. Never throws. */
export async function runTool(ctx: ToolContext, name: string, rawInput: unknown): Promise<{ ok: boolean; result: unknown }> {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) return { ok: false, result: { error: 'UNKNOWN_TOOL', message: `No tool named ${name}.` } };
  const parsed = tool.schema.safeParse(rawInput);
  if (!parsed.success) {
    return { ok: false, result: { error: 'INVALID_INPUT', message: parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ') } };
  }
  try {
    return { ok: true, result: await tool.handler(ctx, parsed.data as never) };
  } catch (err) {
    if (err instanceof SalesforceError) return { ok: false, result: err.toToolResult() };
    return { ok: false, result: { error: 'UNEXPECTED', message: err instanceof Error ? err.message.slice(0, 300) : 'Unexpected error' } };
  }
}

export { wrapUntrusted };
