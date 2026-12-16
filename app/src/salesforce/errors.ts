/** Errors are classified so the model gets a safe, actionable message and never a stack trace or token. */
export type SfErrorKind =
  | 'AUTH_EXPIRED'
  | 'AUTH_FAILED'
  | 'NOT_FOUND_OR_NO_ACCESS'
  | 'FIELD_NOT_ACCESSIBLE'
  | 'VALIDATION'
  | 'DUPLICATE'
  | 'TIMEOUT'
  | 'RATE_LIMITED'
  | 'SERVER'
  | 'NETWORK'
  | 'POLICY';

export class SalesforceError extends Error {
  constructor(
    public readonly kind: SfErrorKind,
    message: string,
    public readonly status?: number,
    public readonly sfErrorCode?: string,
  ) {
    super(message);
    this.name = 'SalesforceError';
  }

  /** What a tool returns to the model. */
  toToolResult(): { error: SfErrorKind; message: string } {
    return { error: this.kind, message: this.message };
  }
}

interface SfApiErrorBody {
  errorCode?: string;
  message?: string;
}

/** Map an HTTP status + Salesforce error payload to a SalesforceError. */
export function classifyHttpError(status: number, body: unknown): SalesforceError {
  const first: SfApiErrorBody = Array.isArray(body) ? ((body[0] as SfApiErrorBody) ?? {}) : ((body as SfApiErrorBody) ?? {});
  const code = first.errorCode ?? '';
  const msg = (first.message ?? '').slice(0, 500);
  if (status === 401 || code === 'INVALID_SESSION_ID') return new SalesforceError('AUTH_EXPIRED', 'Salesforce session expired or invalid.', status, code);
  if (status === 403 && code === 'REQUEST_LIMIT_EXCEEDED') return new SalesforceError('RATE_LIMITED', 'Salesforce API limit exceeded.', status, code);
  if (status === 403) return new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Not found or you do not have access.', status, code);
  if (status === 404 || code === 'NOT_FOUND' || code === 'INVALID_CROSS_REFERENCE_KEY' || code === 'ENTITY_IS_DELETED')
    return new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Not found or you do not have access.', status, code);
  if (code === 'INVALID_FIELD' || code === 'INVALID_FIELD_FOR_INSERT_UPDATE' || code === 'INSUFFICIENT_ACCESS_ON_CROSS_REFERENCE_ENTITY')
    return new SalesforceError('FIELD_NOT_ACCESSIBLE', `Field or record not accessible: ${msg}`, status, code);
  if (code === 'DUPLICATE_VALUE') return new SalesforceError('DUPLICATE', 'This action was already executed (duplicate idempotency key).', status, code);
  if (code === 'INSUFFICIENT_ACCESS' || code === 'INSUFFICIENT_ACCESS_OR_READONLY')
    return new SalesforceError('NOT_FOUND_OR_NO_ACCESS', 'Not found or you do not have access.', status, code);
  if (status >= 500) return new SalesforceError('SERVER', 'Salesforce returned a server error. Try again later.', status, code);
  return new SalesforceError('VALIDATION', msg || `Request rejected (${status}).`, status, code);
}
