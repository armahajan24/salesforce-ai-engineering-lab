import { SalesforceError } from './errors.js';
import type { FieldInfo, ObjectSchema, SchemaService } from './schema.js';

export type Operator = '=' | '!=' | '<' | '<=' | '>' | '>=' | 'LIKE' | 'IN' | 'NOT IN';
export type Scalar = string | number | boolean | null;

export interface QueryFilter {
  field: string;
  operator: Operator;
  value: Scalar | Scalar[];
}

export interface QuerySpec {
  object: string;
  fields: string[];
  filters?: QueryFilter[] | undefined;
  filterLogic?: 'AND' | 'OR' | undefined;
  orderBy?: { field: string; direction?: 'ASC' | 'DESC' | undefined } | undefined;
  limit?: number | undefined;
  countOnly?: boolean | undefined;
}

export const MAX_LIMIT = 50;
export const DEFAULT_LIMIT = 20;

const DATE_LITERAL =
  /^(YESTERDAY|TODAY|TOMORROW|LAST_WEEK|THIS_WEEK|NEXT_WEEK|LAST_MONTH|THIS_MONTH|NEXT_MONTH|LAST_90_DAYS|NEXT_90_DAYS|THIS_QUARTER|LAST_QUARTER|NEXT_QUARTER|THIS_YEAR|LAST_YEAR|NEXT_YEAR|(LAST|NEXT)_N_(DAYS|WEEKS|MONTHS|QUARTERS|YEARS):\d{1,4}|N_(DAYS|WEEKS|MONTHS|QUARTERS|YEARS)_AGO:\d{1,4})$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/;
const SF_ID = /^[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?$/;
const NUMERIC_TYPES = new Set(['int', 'double', 'currency', 'percent', 'long']);
const STRING_TYPES = new Set(['string', 'email', 'phone', 'url', 'combobox', 'textarea', 'encryptedstring']);

/** SOQL string-literal escaping. */
export function escapeSoqlString(value: string): string {
  return value.replace(/[\\'"\n\r\t\b\f]/g, (c) => {
    switch (c) {
      case '\n':
        return '\\n';
      case '\r':
        return '\\r';
      case '\t':
        return '\\t';
      case '\b':
        return '\\b';
      case '\f':
        return '\\f';
      default:
        return `\\${c}`;
    }
  });
}

function policy(msg: string): SalesforceError {
  return new SalesforceError('POLICY', msg);
}

interface ResolvedField {
  soql: string;
  info: FieldInfo;
}

/**
 * Builds SOQL from a structured spec. The model never writes SOQL text: every field is
 * checked against a live describe, every value is typed and escaped, picklist values are
 * validated (this catches hallucinated values like Priority = 'Urgent'), and LIMIT is capped.
 */
export class SoqlBuilder {
  constructor(private readonly schemas: SchemaService) {}

  async resolveField(schema: ObjectSchema, path: string): Promise<ResolvedField> {
    const parts = path.split('.');
    if (parts.length > 2 || parts.some((p) => !/^[A-Za-z][A-Za-z0-9_]*$/.test(p))) {
      throw policy(`Invalid field reference "${path}". Use Field or Relationship.Field (one level).`);
    }
    if (parts.length === 1) {
      const info = schema.fields.get(parts[0]!.toLowerCase());
      if (!info) throw policy(`Field "${path}" does not exist on ${schema.name} or is not accessible. Call describe_object to see valid fields.`);
      return { soql: info.name, info };
    }
    const [rel, child] = parts as [string, string];
    const lookup = [...schema.fields.values()].find((f) => f.relationshipName?.toLowerCase() === rel.toLowerCase());
    if (!lookup) throw policy(`Relationship "${rel}" does not exist on ${schema.name}.`);
    const target = lookup.referenceTo.find((t) => this.schemas.isReadable(t)) ?? (lookup.referenceTo.includes('User') ? 'User' : undefined);
    if (!target) throw policy(`Relationship "${rel}" points to an object the assistant cannot read.`);
    if (target === 'User') {
      if (child.toLowerCase() !== 'name') throw policy(`Only ${rel}.Name is available for user lookups.`);
      return { soql: `${lookup.relationshipName}.Name`, info: { ...lookup, name: 'Name', type: 'string', picklistValues: [], filterable: true, sortable: true } };
    }
    const targetSchema = await this.schemas.get(target);
    const info = targetSchema.fields.get(child.toLowerCase());
    if (!info) throw policy(`Field "${child}" does not exist on ${target} or is not accessible.`);
    return { soql: `${lookup.relationshipName}.${info.name}`, info };
  }

  formatValue(info: FieldInfo, operator: Operator, value: Scalar): string {
    if (value === null) {
      if (operator !== '=' && operator !== '!=') throw policy(`null can only be used with = or != (field ${info.name}).`);
      return 'null';
    }
    const t = info.type;
    if (t === 'boolean') {
      if (typeof value === 'boolean') return String(value);
      if (value === 'true' || value === 'false') return value;
      throw policy(`${info.name} is a boolean; use true or false.`);
    }
    if (NUMERIC_TYPES.has(t)) {
      const n = typeof value === 'number' ? value : Number(value);
      if (!Number.isFinite(n)) throw policy(`${info.name} is numeric; "${value}" is not a number.`);
      return String(n);
    }
    if (t === 'date' || t === 'datetime') {
      const s = String(value).trim().toUpperCase();
      if (DATE_LITERAL.test(s)) return s;
      const raw = String(value).trim();
      if (t === 'date' && ISO_DATE.test(raw)) return raw;
      if (t === 'datetime' && ISO_DATETIME.test(raw)) return raw;
      if (t === 'datetime' && ISO_DATE.test(raw)) return `${raw}T00:00:00Z`;
      throw policy(`${info.name} is a ${t}; use YYYY-MM-DD${t === 'datetime' ? ' or an ISO datetime' : ''}, or a SOQL date literal such as LAST_N_DAYS:7 or N_DAYS_AGO:7.`);
    }
    if (t === 'picklist' || t === 'multipicklist') {
      const match = info.picklistValues.find((p) => p.toLowerCase() === String(value).toLowerCase());
      if (!match && operator !== 'LIKE') {
        throw policy(`"${value}" is not a valid value for ${info.name}. Valid values: ${info.picklistValues.join(', ')}.`);
      }
      return `'${escapeSoqlString(match ?? String(value))}'`;
    }
    if (t === 'reference' || t === 'id') {
      if (typeof value !== 'string' || !SF_ID.test(value)) throw policy(`${info.name} expects a 15 or 18 character Salesforce Id.`);
      return `'${value}'`;
    }
    if (STRING_TYPES.has(t)) {
      if (typeof value !== 'string' && typeof value !== 'number') throw policy(`${info.name} expects text.`);
      return `'${escapeSoqlString(String(value))}'`;
    }
    throw policy(`Filtering on ${info.name} (type ${t}) is not supported.`);
  }

  async build(spec: QuerySpec): Promise<string> {
    const schema = await this.schemas.get(spec.object);
    const limit = Math.min(Math.max(1, Math.trunc(spec.limit ?? DEFAULT_LIMIT)), MAX_LIMIT);

    let select: string;
    if (spec.countOnly) {
      select = 'COUNT()';
    } else {
      if (!spec.fields.length) throw policy('At least one field is required.');
      if (spec.fields.length > 25) throw policy('At most 25 fields per query.');
      const resolved = await Promise.all(spec.fields.map((f) => this.resolveField(schema, f)));
      const names = new Set(resolved.map((r) => r.soql));
      names.add('Id');
      select = [...names].join(', ');
    }

    const filters = spec.filters ?? [];
    if (filters.length > 10) throw policy('At most 10 filters.');
    const clauses: string[] = [];
    for (const f of filters) {
      const { soql, info } = await this.resolveField(schema, f.field);
      if (!info.filterable) throw policy(`${info.name} cannot be used in a filter (long text fields are not filterable).`);
      if (f.operator === 'IN' || f.operator === 'NOT IN') {
        const arr = Array.isArray(f.value) ? f.value : [f.value];
        if (!arr.length || arr.length > 100) throw policy('IN needs 1-100 values.');
        clauses.push(`${soql} ${f.operator} (${arr.map((v) => this.formatValue(info, f.operator, v)).join(', ')})`);
      } else {
        if (Array.isArray(f.value)) throw policy(`Operator ${f.operator} takes a single value.`);
        if (f.operator === 'LIKE' && !STRING_TYPES.has(info.type) && info.type !== 'picklist') throw policy(`LIKE only works on text fields.`);
        clauses.push(`${soql} ${f.operator} ${this.formatValue(info, f.operator, f.value)}`);
      }
    }

    let q = `SELECT ${select} FROM ${schema.name}`;
    if (clauses.length) q += ` WHERE ${clauses.join(` ${spec.filterLogic === 'OR' ? 'OR' : 'AND'} `)}`;
    if (spec.orderBy && !spec.countOnly) {
      const { soql, info } = await this.resolveField(schema, spec.orderBy.field);
      if (!info.sortable) throw policy(`${info.name} cannot be sorted.`);
      q += ` ORDER BY ${soql} ${spec.orderBy.direction === 'DESC' ? 'DESC NULLS LAST' : 'ASC NULLS LAST'}`;
    }
    if (!spec.countOnly) q += ` LIMIT ${limit}`;
    return q;
  }
}
