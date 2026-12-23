'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Toolkit configuration: `.sfai.json` at (or above) the project root.
 * Everything is optional; defaults are safe for a public repository.
 *
 * {
 *   "allowedOrgs": ["MyDevOrg"],          // org guard: only these aliases/usernames may be targeted
 *   "requireExplicitTargetOrg": true,     // org guard: block org commands that rely on the CLI default org
 *   "blockScratchOrgs": false,            // org guard: block `sf org create scratch`
 *   "blockDefaultOrgChange": true,        // org guard: block `sf config set target-org`
 *   "blockRunAllTests": true,             // org guard: block --test-level RunAllTestsInOrg / RunLocalTests on shared orgs
 *   "hookFeedbackSeverity": "MEDIUM",     // post-edit hook: report findings at or above this severity
 *   "disabledRules": []                   // rules switched off for this project
 * }
 */
const DEFAULTS = {
  allowedOrgs: [],
  requireExplicitTargetOrg: true,
  blockScratchOrgs: false,
  blockDefaultOrgChange: true,
  blockRunAllTests: false,
  hookFeedbackSeverity: 'MEDIUM',
  disabledRules: []
};

function findConfigFile(startDir) {
  let dir = path.resolve(startDir || process.cwd());
  for (;;) {
    const candidate = path.join(dir, '.sfai.json');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function loadToolkitConfig(startDir) {
  const file = findConfigFile(startDir);
  let user = {};
  let error = null;
  if (file) {
    try {
      user = JSON.parse(fs.readFileSync(file, 'utf8'));
      const orgs = user.allowedOrgs;
      if (orgs !== undefined && !(Array.isArray(orgs) && orgs.every((o) => typeof o === 'string'))) throw new Error('allowedOrgs must be a list of names');
    } catch (err) {
      user = {};
      error = `Invalid ${file}: ${err.message}`;
    }
  }
  const config = { ...DEFAULTS, ...user };
  if (process.env.SFAI_ALLOWED_ORGS) {
    config.allowedOrgs = process.env.SFAI_ALLOWED_ORGS.split(',').map((s) => s.trim()).filter(Boolean);
  }
  return { config, file, error };
}

module.exports = { loadToolkitConfig, DEFAULTS };
