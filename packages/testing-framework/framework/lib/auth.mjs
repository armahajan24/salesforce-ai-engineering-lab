// Detects a headless `claude -p` answer that is an auth failure rather than a model result.
// Such output must be recorded as blocked and never scored.
export const AUTH_FAIL = /Not logged in|Please run \/login|Invalid API key|OAuth token has (expired|been revoked)|authentication_error/i;

export function isAuthFailure(r, parsed) {
  const text = [parsed && parsed.result, parsed && parsed.is_error ? JSON.stringify(parsed) : '', r && r.stdout, r && r.stderr].filter(Boolean).join('\n');
  return AUTH_FAIL.test(text);
}
