#!/usr/bin/env node
// Loads or resets the synthetic service requests and the demo's permission set assignments. Dev org only (.sfai.json).
//   node scripts/demo/seed.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { sfJson } from '../../packages/shared/src/sf-cli.mjs';
import { REQUESTS } from './data.mjs';

export const ADMIN = 'LinkedinOrg';
export const INTEGRATION = 'HalIntegration';

export function seed() {
  const assign = (permset, org, onBehalfOf) => {
    const r = sfJson(['org', 'assign', 'permset', '--name', permset, '--target-org', org, ...(onBehalfOf ? ['--on-behalf-of', onBehalfOf] : [])]);
    const failures = r.result?.failures || [];
    if (failures.length && !/duplicate/i.test(JSON.stringify(failures))) throw new Error(`could not assign ${permset}: ${failures[0].message}`);
  };
  const user = sfJson(['org', 'display', '--target-org', INTEGRATION]).result?.username;
  if (!user) throw new Error(`org alias ${INTEGRATION} is not authorized. See docs/installation/README.md.`);
  assign('SRM_Demo_Data', ADMIN);
  assign('SRM_Integration', ADMIN, user);

  // #N/A clears a field in Bulk API 2.0.
  const csv = (v) => `"${String(v).replace(/"/g, '""')}"`;
  const header = ['Synthetic_Key__c', 'Subject__c', 'Description__c', 'Category__c', 'Priority__c', 'Status__c', 'Resolution__c', 'Resolved_At__c'];
  const rows = REQUESTS.map((r) => [r.key, r.subject, r.description, r.category, r.priority, 'New', '#N/A', '#N/A'].map(csv).join(','));
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'srm-')), 'requests.csv');
  fs.writeFileSync(file, [header.join(','), ...rows].join('\n') + '\n');
  const r = sfJson(['data', 'upsert', 'bulk', '--sobject', 'SRM_Service_Request__c', '--file', file, '--external-id', 'Synthetic_Key__c', '--wait', '5', '--line-ending', 'LF', '--target-org', ADMIN]);
  fs.rmSync(path.dirname(file), { recursive: true });
  const failed = Number(r.result?.jobInfo?.numberRecordsFailed ?? r.result?.failedRecords ?? 0);
  if (r.status || failed) throw new Error(`demo data load failed: ${failed || ''} ${r.message || ''}`);
  return { requests: REQUESTS.length, ms: r.ms };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'seed.mjs') console.log(JSON.stringify(seed()));
