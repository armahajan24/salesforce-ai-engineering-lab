import type { z } from 'zod';
import { SalesforceError } from '../salesforce/errors.js';
import type { ToolContext } from './context.js';

export const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;

export interface ToolDefinition {
  name: string;
  description: string;
  schema: z.ZodType;
  /** true when calling the tool can change Salesforce data (none can - proposals only). */
  writesSalesforce: false;
  handler: (ctx: ToolContext, input: never) => Promise<unknown>;
}

export const PROPOSAL_NOTE =
  'This does NOT change Salesforce. It creates a pending proposal that a human must approve in the Headless Lab app (or with `npm run approve`). ' +
  'Tell the user the proposal id and that it awaits their approval. Never claim the change was made.';

/** Returns the canonical picklist value, or explains which values are valid. */
export async function validatePicklist(ctx: ToolContext, objectName: string, field: string, value: string): Promise<string> {
  const schema = await ctx.schemas.get(objectName);
  const info = schema.fields.get(field.toLowerCase());
  if (!info) throw new SalesforceError('FIELD_NOT_ACCESSIBLE', `Field ${field} is not accessible to the integration user.`);
  if (!info.updateable) throw new SalesforceError('FIELD_NOT_ACCESSIBLE', `Field ${field} is read-only for the integration user.`);
  const match = info.picklistValues.find((p) => p.toLowerCase() === value.toLowerCase());
  if (!match) throw new SalesforceError('VALIDATION', `"${value}" is not a valid ${field}. Valid values: ${info.picklistValues.join(', ')}.`);
  return match;
}
