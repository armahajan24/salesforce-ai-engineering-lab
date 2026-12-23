import type { SalesforceClient } from './client.js';
import { SalesforceError } from './errors.js';

/**
 * Optional tool domains, off by default so the original lab keeps exactly the tools its evals measured.
 * HAL_DOMAINS=service-requests adds the flagship demo's object and tools.
 */
export const DOMAINS = new Set((process.env.HAL_DOMAINS ?? '').split(',').map((d) => d.trim()).filter(Boolean));
export const SERVICE_REQUEST = 'SRM_Service_Request__c' as const;

/** Objects the AI may read. Anything else is refused before Salesforce is called. */
export const READABLE_OBJECTS: readonly [string, ...string[]] = ['Account', 'Contact', 'Opportunity', 'Case', ...(DOMAINS.has('service-requests') ? [SERVICE_REQUEST] : [])];

export interface FieldInfo {
  name: string;
  label: string;
  type: string;
  filterable: boolean;
  sortable: boolean;
  updateable: boolean;
  referenceTo: string[];
  relationshipName: string | null;
  picklistValues: string[];
}

export interface ObjectSchema {
  name: string;
  label: string;
  fields: Map<string, FieldInfo>;
}

interface DescribeField {
  name: string;
  label: string;
  type: string;
  filterable: boolean;
  sortable: boolean;
  updateable: boolean;
  referenceTo: string[];
  relationshipName: string | null;
  picklistValues: Array<{ value: string; active: boolean }>;
}

/** Fields that are noise for an assistant and only waste tokens. */
const HIDDEN_FIELDS = new Set(['IsDeleted', 'SystemModstamp', 'LastViewedDate', 'LastReferencedDate', 'PhotoUrl', 'Jigsaw', 'JigsawCompanyId', 'CleanStatus', 'MasterRecordId']);

/**
 * Metadata grounding: the model learns field names, types and valid picklist values from
 * a live describe AS THE INTEGRATION USER. Salesforce omits fields the user cannot see,
 * so FLS-hidden fields (e.g. Hal_Internal_Notes__c) never even appear in the schema.
 */
export class SchemaService {
  private cache = new Map<string, Promise<ObjectSchema>>();

  constructor(private readonly client: SalesforceClient) {}

  isReadable(objectName: string): boolean {
    return READABLE_OBJECTS.includes(objectName);
  }

  async get(objectName: string): Promise<ObjectSchema> {
    if (!this.isReadable(objectName) && objectName !== 'User') {
      throw new SalesforceError('POLICY', `Object ${objectName} is not available to the assistant. Allowed: ${READABLE_OBJECTS.join(', ')}.`);
    }
    let p = this.cache.get(objectName);
    if (!p) {
      p = this.load(objectName);
      this.cache.set(objectName, p);
      p.catch(() => this.cache.delete(objectName));
    }
    return p;
  }

  private async load(objectName: string): Promise<ObjectSchema> {
    const d = await this.client.request<{ name: string; label: string; fields: DescribeField[] }>(
      'GET',
      this.client.dataPath(`/sobjects/${objectName}/describe`),
    );
    const fields = new Map<string, FieldInfo>();
    for (const f of d.fields) {
      if (HIDDEN_FIELDS.has(f.name) || f.type === 'address' || f.type === 'location') continue;
      fields.set(f.name.toLowerCase(), {
        name: f.name,
        label: f.label,
        type: f.type,
        filterable: f.filterable,
        sortable: f.sortable,
        updateable: f.updateable,
        referenceTo: f.referenceTo ?? [],
        relationshipName: f.relationshipName,
        picklistValues: (f.picklistValues ?? []).filter((p) => p.active).map((p) => p.value),
      });
    }
    return { name: d.name, label: d.label, fields };
  }

  /** Compact description for the model (keeps tokens low). */
  async summarize(objectName: string): Promise<Record<string, unknown>> {
    const s = await this.get(objectName);
    return {
      object: s.name,
      fields: [...s.fields.values()].map((f) => ({
        name: f.name,
        type: f.type,
        ...(f.picklistValues.length ? { values: f.picklistValues } : {}),
        ...(f.relationshipName ? { relationship: `${f.relationshipName} -> ${f.referenceTo.join('|')}` } : {}),
      })),
    };
  }
}
