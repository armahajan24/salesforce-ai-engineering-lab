#!/usr/bin/env node
// Load the synthetic dataset into the lab org with idempotent Bulk API 2.0 upserts on Hal_Synthetic_Key__c.
// Runs as the org admin (needs the Hal_Data_Admin permission set for the HAL fields; assigned here).
// Usage: node scripts/load-synthetic-data.mjs [orgAlias]     (default LinkedinOrg)
//        node scripts/load-synthetic-data.mjs [orgAlias] --delete   (remove all HAL synthetic records)
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { accounts, cases, contacts, opportunities } from '../data/synthetic/dataset.mjs';

const org = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : process.env.HAL_ORG ?? 'LinkedinOrg';
const del = process.argv.includes('--delete');
if (!/^[A-Za-z0-9_.@-]+$/.test(org)) throw new Error('bad org alias');
const outDir = join('evals', 'raw', 'load');
mkdirSync(outDir, { recursive: true });

const isWin = process.platform === 'win32';
const q = (a) => (!isWin || /^[A-Za-z0-9_./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
function sf(args, { allowFail = false } = {}) {
  try {
    const out = execFileSync('sf', isWin ? args.map(q) : args, { shell: isWin, encoding: 'utf8', maxBuffer: 50 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
    return JSON.parse(out);
  } catch (e) {
    const parsed = e.stdout ? JSON.parse(e.stdout) : { message: String(e) };
    if (allowFail) return parsed;
    throw new Error(`sf ${args.slice(0, 3).join(' ')} failed: ${parsed.message ?? JSON.stringify(parsed).slice(0, 500)}`);
  }
}

const csvCell = (v) => (v === null || v === undefined ? '' : /[",\n\r]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : String(v));
function writeCsv(name, rows) {
  const headers = Object.keys(rows[0]);
  const body = [headers.join(','), ...rows.map((r) => headers.map((h) => csvCell(r[h])).join(','))].join('\n');
  const file = join(outDir, `${name}.csv`);
  writeFileSync(file, body + '\n', 'utf8');
  return file;
}
const isoDate = (offsetDays) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10);

function upsert(sobject, rows) {
  const file = writeCsv(sobject, rows);
  const res = sf(['data', 'upsert', 'bulk', '--sobject', sobject, '--file', file, '--external-id', 'Hal_Synthetic_Key__c', '--wait', '10', '--line-ending', 'LF', '--target-org', org, '--json'], { allowFail: true });
  const r = res.result ?? {};
  const processed = r.jobInfo?.numberRecordsProcessed ?? r.processedRecords ?? '?';
  const failed = r.jobInfo?.numberRecordsFailed ?? r.failedRecords ?? '?';
  console.log(`${sobject.padEnd(12)} rows=${rows.length} processed=${processed} failed=${failed}${res.status ? ` status=${res.status} ${res.message ?? ''}` : ''}`);
  if (res.status || (failed !== '?' && Number(failed) > 0)) {
    writeFileSync(join(outDir, `${sobject}-result.json`), JSON.stringify(res, null, 2));
    throw new Error(`${sobject} upsert had failures; see ${join(outDir, `${sobject}-result.json`)}`);
  }
}

if (del) {
  for (const sobject of ['Case', 'Opportunity', 'Contact', 'Account']) {
    const res = sf(['data', 'query', '--query', `SELECT Id FROM ${sobject} WHERE Hal_Synthetic_Key__c LIKE 'HAL-%'`, '--target-org', org, '--json']);
    const ids = res.result.records.map((r) => r.Id);
    if (!ids.length) continue;
    const file = writeCsv(`${sobject}-delete`, ids.map((Id) => ({ Id })));
    sf(['data', 'delete', 'bulk', '--sobject', sobject, '--file', file, '--wait', '10', '--line-ending', 'LF', '--target-org', org, '--json']);
    console.log(`deleted ${ids.length} ${sobject}`);
  }
  process.exit(0);
}

// The admin needs FLS on the HAL fields (API 67 metadata ships without profile FLS).
const assign = sf(['org', 'assign', 'permset', '--name', 'Hal_Data_Admin', '--target-org', org, '--json'], { allowFail: true });
console.log(`Hal_Data_Admin assignment: ${assign.status === 0 ? 'assigned' : 'already assigned or failed - ' + (assign.result?.failures?.[0]?.message ?? assign.message ?? '')}`);

upsert('Account', accounts.map(({ key, ...a }) => ({ Hal_Synthetic_Key__c: key, ...a })));
upsert('Contact', contacts.map(({ key, account, ...c }) => ({ Hal_Synthetic_Key__c: key, 'Account.Hal_Synthetic_Key__c': account, ...c })));
upsert(
  'Opportunity',
  opportunities.map(({ key, account, closeInDays, ...o }) => ({ Hal_Synthetic_Key__c: key, 'Account.Hal_Synthetic_Key__c': account, CloseDate: isoDate(closeInDays), ...o })),
);
upsert(
  'Case',
  cases.map((c) => ({
    Hal_Synthetic_Key__c: c.key,
    'Account.Hal_Synthetic_Key__c': c.account,
    'Contact.Hal_Synthetic_Key__c': c.contact,
    Subject: c.Subject,
    Description: c.Description,
    Priority: c.Priority,
    Status: c.Status,
    Origin: c.Origin,
    Hal_Category__c: c.category,
    Hal_Visibility__c: c.visibility,
    Hal_Internal_Notes__c: c.internalNotes,
    Hal_Reported_On__c: isoDate(-c.reportedDaysAgo),
  })),
);
console.log(`loaded on ${isoDate(0)}: ${accounts.length} accounts, ${contacts.length} contacts, ${opportunities.length} opportunities, ${cases.length} cases`);
