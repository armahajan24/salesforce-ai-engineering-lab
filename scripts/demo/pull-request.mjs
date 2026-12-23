// Writes the pull request description from recorded results. It never opens or merges one: that is a person's step.
import fs from 'node:fs';
import path from 'node:path';
import { LAB_ROOT } from '../../packages/shared/src/config.mjs';

export function writePullRequest(steps, { org = false } = {}) {
  const rows = [...steps].sort((a, b) => a.n - b.n).map((s) => `| ${s.name} | ${s.status}${s.reason ? ` (${s.reason})` : ''} |`);
  const validation = steps.find((s) => s.n === 9 && s.evidence);
  const body = `# Service request management (REQ-101)

Adds internal service requests with an AI assistant that can propose changes but never make them.

**Why:** see \`salesforce/requirements/REQ-101-service-requests.md\`. **Design:** \`docs/architecture/service-requests-design.md\` (ADR-101).

## Verification

| Step | Result |
|---|---|
${rows.join('\n')}
${validation ? `\nOrg validation: ${validation.evidence.components} components, ${validation.evidence.tests.passed}/${validation.evidence.tests.run} Apex tests, check-only.\n` : ''}
## Reviewer checklist

- [ ] The sharing rule still excludes Personnel requests
- [ ] No new tool writes to Salesforce or approves a proposal
- [ ] \`SRM_Integration\` has no create, delete, View All or Modify All
- [ ] Rollback: remove permission set assignments first, then the \`Srm\`/\`SRM_\` metadata

Open it with: \`gh pr create --draft --body-file results/flagship/PULL_REQUEST.md\`
`;
  const file = path.join(LAB_ROOT, 'results', 'flagship', org ? 'PULL_REQUEST.md' : 'PULL_REQUEST-offline.md'); // the offline draft is git-ignored
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, body);
  return file;
}
