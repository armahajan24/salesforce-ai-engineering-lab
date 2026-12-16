#!/usr/bin/env node
/**
 * Human approval CLI. This is the ONLY path (besides the web app's approval endpoint) that executes
 * a proposal. It is never exposed to the model as a tool.
 *
 *   npm run approve -- list [status]
 *   npm run approve -- show <id>
 *   npm run approve -- approve <id> [--yes]
 *   npm run approve -- reject <id> <reason...>
 *   npm run approve -- audit [n]
 */
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';
import { createContext, createExecutor } from '../tools/context.js';
import { ProposalStateError, type Proposal, type ProposalStatus } from '../proposals/store.js';

const ctx = createContext({ channel: 'approval-cli' });
const [cmd = 'list', ...rest] = process.argv.slice(2);

function render(p: Proposal): string {
  const lines = [`${p.id}  [${p.status}]  ${p.kind}  ${p.recordLabel} (${p.recordId})`, `  created ${p.createdAt}  expires ${p.expiresAt}  via ${p.channel}`];
  for (const [field, to] of Object.entries(p.changes)) lines.push(`  ${field}: ${JSON.stringify(p.before[field] ?? null)} -> ${JSON.stringify(to)}`);
  lines.push(`  rationale: ${p.rationale}`);
  if (p.result) lines.push(`  result: ${JSON.stringify(p.result)}`);
  return lines.join('\n');
}

try {
  switch (cmd) {
    case 'list': {
      const items = ctx.store.list(rest[0] as ProposalStatus | undefined);
      console.log(items.length ? items.map(render).join('\n\n') : 'No proposals.');
      break;
    }
    case 'show': {
      const p = ctx.store.get(rest[0] ?? '');
      console.log(p ? render(p) : 'Not found.');
      break;
    }
    case 'approve': {
      const id = rest[0] ?? '';
      const p = ctx.store.get(id);
      if (!p) throw new ProposalStateError('NOT_FOUND', 'Proposal not found.');
      console.log(render(p));
      if (!rest.includes('--yes')) {
        const rl = createInterface({ input: stdin, output: stdout });
        const answer = await rl.question('\nExecute this change in Salesforce? Type "yes" to approve: ');
        rl.close();
        if (answer.trim().toLowerCase() !== 'yes') {
          console.log('Not approved. Nothing changed.');
          break;
        }
      }
      const done = await createExecutor(ctx).approve(id, ctx.config.approverName);
      console.log(`\n${render(done)}`);
      process.exitCode = done.status === 'succeeded' ? 0 : 2;
      break;
    }
    case 'reject': {
      const [id = '', ...reason] = rest;
      console.log(render(ctx.store.reject(id, ctx.config.approverName, reason.join(' ') || 'Rejected by reviewer')));
      break;
    }
    case 'audit': {
      for (const row of ctx.store.readAudit(Number(rest[0] ?? 20))) console.log(JSON.stringify(row));
      break;
    }
    default:
      console.log('Usage: list [status] | show <id> | approve <id> [--yes] | reject <id> <reason> | audit [n]');
  }
} catch (err) {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
  process.exitCode = 1;
}
