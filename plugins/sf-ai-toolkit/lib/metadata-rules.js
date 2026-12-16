'use strict';

const { finding, lineIndex, applySuppressions, sortFindings } = require('./core');

/**
 * Permission Set / Profile / Permission Set Group risk rules.
 * Reads the XML as text with tag-level regexes (no XML dependency); the
 * metadata format for these elements is flat and stable.
 */
const RULES = {
  'perm-system-critical': 'Grants ModifyAllData / ViewAllData / ManageUsers / AuthorApex style system permissions',
  'perm-object-modify-all': 'Object permission grants Modify All / View All records',
  'perm-object-delete': 'Object permission grants Delete'
};

const CRITICAL_PERMS = {
  ModifyAllData: 'CRITICAL',
  ViewAllData: 'HIGH',
  ManageUsers: 'HIGH',
  AuthorApex: 'HIGH',
  CustomizeApplication: 'HIGH',
  ManageProfilesPermissionsets: 'HIGH',
  ResetPasswords: 'MEDIUM',
  ApiEnabled: 'LOW',
  ExportReport: 'LOW'
};

function blocks(source, tag) {
  const re = new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, 'g');
  const out = [];
  let m;
  while ((m = re.exec(source))) out.push({ body: m[1], at: m.index });
  return out;
}
const val = (body, tag) => {
  const m = body.match(new RegExp(`<${tag}>([^<]*)<\\/${tag}>`));
  return m ? m[1].trim() : null;
};

function analyzePermissions(source, file = 'Perm.permissionset-meta.xml') {
  const findings = [];
  const lineOf = lineIndex(source);
  const add = (rule, severity, message, offset, opts = {}) =>
    findings.push(finding(rule, severity, message, { ...opts, file, line: lineOf(offset) }));

  for (const b of blocks(source, 'userPermissions')) {
    const name = val(b.body, 'name');
    if (val(b.body, 'enabled') === 'true' && CRITICAL_PERMS[name]) {
      add('perm-system-critical', CRITICAL_PERMS[name], `Grants system permission '${name}'.`, b.at, {
        impact: 'System permissions bypass sharing and object security for every record of every object they touch.',
        recommendation: 'Grant via a narrowly-assigned Permission Set (never a broad profile), document the owner, and review quarterly.'
      });
    }
  }
  for (const b of blocks(source, 'objectPermissions')) {
    const obj = val(b.body, 'object');
    for (const flag of ['modifyAllRecords', 'viewAllRecords']) {
      if (val(b.body, flag) === 'true') {
        add('perm-object-modify-all', 'MEDIUM', `${flag} on ${obj}.`, b.at, {
          impact: 'Bypasses sharing for this object.',
          recommendation: 'Use sharing rules / groups instead unless this is an integration or admin persona.'
        });
      }
    }
    if (val(b.body, 'allowDelete') === 'true') {
      add('perm-object-delete', 'LOW', `allowDelete on ${obj}.`, b.at, {
        recommendation: 'Confirm the persona needs delete; most do not.'
      });
    }
  }
  return sortFindings(applySuppressions(findings, source));
}

module.exports = { analyzePermissions, RULES };
