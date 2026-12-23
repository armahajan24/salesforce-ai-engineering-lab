import { describe, expect, it } from 'vitest';
import { StaticAuthProvider } from '../src/salesforce/auth.js';
import { NON_PRODUCTION_HOST, SalesforceClient } from '../src/salesforce/client.js';

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function client(instanceUrl: string, orgResponse: () => Response, opts: { allowProduction?: boolean } = {}) {
  const calls: string[] = [];
  const fetchImpl = (async (url: string | URL) => {
    const u = String(url);
    calls.push(u);
    if (u.includes('FROM%20Organization')) return orgResponse();
    return json(200, { totalSize: 0, records: [] });
  }) as typeof fetch;
  const c = new SalesforceClient(new StaticAuthProvider({ accessToken: 't', instanceUrl, username: 'u' }), {
    apiVersion: '66.0',
    timeoutMs: 5000,
    allowProduction: opts.allowProduction ?? false,
    fetchImpl,
  });
  return { c, calls };
}

const PROD = 'https://acme.my.salesforce.com';
const DEV = 'https://acme-dev-ed.develop.my.salesforce.com';

describe('production guard', () => {
  it('recognises non-production My Domain hosts only', () => {
    expect(NON_PRODUCTION_HOST.test(new URL(DEV).host)).toBe(true);
    expect(NON_PRODUCTION_HOST.test('acme--uat.sandbox.my.salesforce.com')).toBe(true);
    expect(NON_PRODUCTION_HOST.test('acme.my.salesforce.com')).toBe(false);
    expect(NON_PRODUCTION_HOST.test('develop.my.salesforce.com.evil.example')).toBe(false);
  });

  it('allows a Developer Edition host without querying Organization', async () => {
    const { c, calls } = client(DEV, () => json(400, [{ errorCode: 'INVALID_TYPE' }]));
    await c.request('GET', c.dataPath('/query?q=x'));
    expect(calls.some((u) => u.includes('Organization'))).toBe(false);
  });

  it('refuses a production org identified by Organization', async () => {
    const { c } = client(PROD, () => json(200, { records: [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }] }));
    await expect(c.request('GET', c.dataPath('/query?q=x'))).rejects.toMatchObject({ kind: 'POLICY' });
  });

  it('fails closed - and stays closed - when Organization cannot be read (regression F8)', async () => {
    const { c } = client(PROD, () => json(400, [{ errorCode: 'INVALID_TYPE', message: "sObject type 'Organization' is not supported." }]));
    await expect(c.request('GET', c.dataPath('/query?q=x'))).rejects.toMatchObject({ kind: 'POLICY' });
    await expect(c.request('GET', c.dataPath('/query?q=x'))).rejects.toMatchObject({ kind: 'POLICY' });
  });

  it('allows a sandbox identified by Organization on a custom host', async () => {
    const { c } = client(PROD, () => json(200, { records: [{ IsSandbox: true, OrganizationType: 'Enterprise Edition' }] }));
    await expect(c.request('GET', c.dataPath('/query?q=x'))).resolves.toBeDefined();
  });

  it('honours an explicit production opt-in', async () => {
    const { c } = client(PROD, () => json(200, { records: [{ IsSandbox: false, OrganizationType: 'Enterprise Edition' }] }), { allowProduction: true });
    await expect(c.request('GET', c.dataPath('/query?q=x'))).resolves.toBeDefined();
  });
});
