'use strict';

const { finding, lineIndex, applySuppressions, sortFindings } = require('./core');
const { mask, findLoops, inAny, findInlineQueries, findMethods, matchBracket } = require('./apex-lexer');

/**
 * Deterministic Apex rules. Every rule has an id, a severity and a one-line
 * rationale; the catalogue is documented in docs/ANALYZER-RULES.md and every
 * rule has at least one positive and one negative regression fixture in tests/.
 */
const RULES = {
  'soql-in-loop': 'SOQL/SOSL executed inside a loop body (100 sync SOQL limit)',
  'dml-in-loop': 'DML executed inside a loop body (150 DML limit)',
  'soql-in-loop-indirect': 'Loop calls a same-class method that runs SOQL',
  'dml-in-loop-indirect': 'Loop calls a same-class method that performs DML',
  'callout-in-loop': 'HTTP callout / email / enqueueJob inside a loop',
  'missing-sharing-declaration': 'Top-level class has no with/without/inherited sharing keyword',
  'without-sharing-unjustified': '`without sharing` with no justification comment nearby',
  'soql-missing-user-mode': 'Query does not enforce CRUD/FLS (WITH USER_MODE / AccessLevel.USER_MODE)',
  'dml-missing-user-mode': 'DML runs in system mode (no `as user`, AccessLevel.USER_MODE or stripInaccessible)',
  'soql-injection': 'Dynamic SOQL built by string concatenation without escaping or bind variables',
  'hardcoded-id': 'Hard-coded Salesforce record Id literal',
  'hardcoded-credential': 'Credential-looking literal assigned to a secret-named variable or header',
  'hardcoded-endpoint': 'Callout endpoint is a literal URL instead of a Named Credential',
  'trigger-contains-logic': 'Trigger body contains SOQL/DML/loops instead of delegating to a handler',
  'test-without-assertions': 'Test class contains no assertions',
  'test-see-all-data': 'Test uses SeeAllData=true',
  'invocable-missing-description': '@InvocableMethod without a description (Agentforce actions rely on it)',
  'invocable-variable-missing-description': '@InvocableVariable without a description'
};

const LOOP_CALLOUT_RE = /\.send\s*\(|Messaging\.sendEmail\s*\(|System\.enqueueJob\s*\(|EventBus\.publish\s*\(/g;
const DML_STMT_RE = /(^|[;{}\s)])(insert|update|upsert|delete|undelete|merge)\s+(as\s+(user|system)\s+)?(?=[A-Za-z_(\[])/gi;
const DB_DML_RE = /\bDatabase\.(insert|update|upsert|delete|undelete|merge|insertImmediate|updateImmediate|deleteImmediate)\s*\(/gi;
const DB_QUERY_RE = /\b(Database\.(query|queryWithBinds|countQuery|countQueryWithBinds|getQueryLocator)|Search\.query)\s*\(/gi;
const ID_RE = /^[a-zA-Z0-9]{15}(?:[a-zA-Z0-9]{3})?$/;

function looksLikeSalesforceId(value) {
  // Real Ids are 15/18 alnum, start with a 3-char key prefix and almost always
  // contain a run of zeros from the pod/reserved characters. Requiring "00" and
  // >= 4 digits keeps words like 'Closed_Won_Stage' or 'AbCdEfGhIjKlMnO' out.
  return ID_RE.test(value) && /00/.test(value) && (value.match(/\d/g) || []).length >= 4;
}

/** The query is always the first argument; later ones are the bind map and the access level. */
function firstArgument(args) {
  let depth = 0;
  for (let i = 0; i < args.length; i++) {
    if ('([{'.includes(args[i])) depth++;
    else if (')]}'.includes(args[i])) depth--;
    else if (args[i] === ',' && depth === 0) return args.slice(0, i);
  }
  return args;
}

function analyzeApex(source, file = 'Anonymous.cls') {
  const findings = [];
  const lineOf = lineIndex(source);
  const { masked, strings } = mask(source);
  const isTrigger = /\.trigger$/i.test(file);
  const originalLines = source.split(/\r?\n/);
  const add = (rule, severity, message, offset, opts = {}) =>
    findings.push(finding(rule, severity, message, { ...opts, file, line: offset == null ? null : lineOf(offset) }));

  const isTestClass = /@isTest\b/i.test(masked.slice(0, (masked.search(/\bclass\s+\w+/i) + 1) || masked.length)) ||
    /\btestMethod\b/i.test(masked);
  const usesStripInaccessible = /Security\.stripInaccessible\s*\(/i.test(masked);

  const loops = findLoops(masked);
  const queries = findInlineQueries(masked);
  const insideQuery = (offset) => queries.some((q) => offset > q.start && offset < q.end);

  // ---------- operations inside loops ----------
  for (const q of queries) {
    const loop = inAny(loops, q.start);
    if (loop) {
      add('soql-in-loop', 'HIGH', `${q.kind.toUpperCase()} query inside a ${loop.kind}-loop (loop starts line ${lineOf(loop.keywordAt)}).`, q.start, {
        impact: 'Runs once per iteration; 101 iterations exceed the 100-SOQL synchronous limit (System.LimitException).',
        recommendation: 'Query once before the loop (collect Ids into a Set, query with WHERE Id IN :ids, then use a Map inside the loop).'
      });
    }
  }
  let m;
  DB_QUERY_RE.lastIndex = 0;
  const dynamicQueries = [];
  while ((m = DB_QUERY_RE.exec(masked))) {
    dynamicQueries.push({ start: m.index, name: m[1] });
    const loop = inAny(loops, m.index);
    if (loop && !/getQueryLocator/i.test(m[1])) {
      add('soql-in-loop', 'HIGH', `${m[1]}() inside a ${loop.kind}-loop (loop starts line ${lineOf(loop.keywordAt)}).`, m.index, {
        impact: 'Runs once per iteration and can exceed the 100-SOQL synchronous limit.',
        recommendation: 'Build one query outside the loop and iterate over its results.'
      });
    }
  }

  const dmlSites = [];
  DML_STMT_RE.lastIndex = 0;
  while ((m = DML_STMT_RE.exec(masked))) {
    const at = m.index + m[1].length;
    if (insideQuery(at)) continue; // `FOR UPDATE` in SOQL
    if (masked[at - 1] === '.') continue;
    dmlSites.push({ start: at, verb: m[2].toLowerCase(), asUser: /as\s+user/i.test(m[3] || ''), asSystem: /as\s+system/i.test(m[3] || '') });
  }
  DB_DML_RE.lastIndex = 0;
  while ((m = DB_DML_RE.exec(masked))) {
    const open = m.index + m[0].length - 1;
    const close = matchBracket(masked, open);
    const args = source.slice(open, close === -1 ? open : close);
    dmlSites.push({ start: m.index, verb: m[1].toLowerCase(), asUser: /AccessLevel\.USER_MODE/i.test(args), asSystem: /AccessLevel\.SYSTEM_MODE/i.test(args) });
  }
  for (const d of dmlSites) {
    const loop = inAny(loops, d.start);
    if (loop) {
      add('dml-in-loop', 'HIGH', `DML '${d.verb}' inside a ${loop.kind}-loop (loop starts line ${lineOf(loop.keywordAt)}).`, d.start, {
        impact: 'One DML statement per iteration; 151 iterations exceed the 150-DML limit and every row is a separate transaction step.',
        recommendation: 'Collect records in a List inside the loop and perform a single DML on the list after the loop.'
      });
    }
  }

  LOOP_CALLOUT_RE.lastIndex = 0;
  while ((m = LOOP_CALLOUT_RE.exec(masked))) {
    const loop = inAny(loops, m.index);
    if (loop) {
      add('callout-in-loop', 'HIGH', `'${m[0].replace(/\s*\($/, '')}' inside a ${loop.kind}-loop.`, m.index, {
        impact: 'Callouts (100), sendEmail (10) and enqueueJob (50) have low per-transaction limits.',
        recommendation: 'Batch the work: build one request/list of messages/one queueable outside the loop.'
      });
    }
  }

  // one level of intra-class indirection: loop -> same-class method that queries / does DML
  const methods = findMethods(masked);
  const querying = new Set();
  const dmling = new Set();
  for (const meth of methods) {
    if (queries.some((q) => q.start > meth.start && q.start < meth.end) || dynamicQueries.some((q) => q.start > meth.start && q.start < meth.end)) querying.add(meth.name);
    if (dmlSites.some((d) => d.start > meth.start && d.start < meth.end)) dmling.add(meth.name);
  }
  if (querying.size || dmling.size) {
    const callRe = /\b([A-Za-z_]\w*)\s*\(/g;
    const reported = new Set();
    for (const loop of loops) {
      const body = masked.slice(loop.start, loop.end);
      callRe.lastIndex = 0;
      while ((m = callRe.exec(body))) {
        const name = m[1];
        const at = loop.start + m.index;
        if (masked[at - 1] === '.' && !/this\.$/.test(masked.slice(at - 5, at))) continue; // other.method()
        const key = `${name}@${lineOf(at)}`;
        if (reported.has(key)) continue;
        if (querying.has(name)) {
          reported.add(key);
          add('soql-in-loop-indirect', 'MEDIUM', `Loop calls ${name}(), which runs a SOQL query.`, at, {
            impact: 'Same governor-limit risk as a query written directly in the loop, but hidden behind a method call.',
            recommendation: `Make ${name}() accept a collection and call it once outside the loop.`
          });
        } else if (dmling.has(name)) {
          reported.add(key);
          add('dml-in-loop-indirect', 'MEDIUM', `Loop calls ${name}(), which performs DML.`, at, {
            impact: 'Same governor-limit risk as DML written directly in the loop.',
            recommendation: `Make ${name}() accept a collection and call it once outside the loop.`
          });
        }
      }
    }
  }

  // ---------- sharing ----------
  const classDecl = masked.match(/^[^{]*?\b(?:(global|public|private)\s+)?((?:(?:virtual|abstract|with\s+sharing|without\s+sharing|inherited\s+sharing)\s+)*)class\s+(\w+)([^{]*)\{/is);
  const isInterfaceOrEnum = !classDecl && /^\s*(?:@\w+(?:\([^)]*\))?\s*)*(?:global|public|private)?\s*(interface|enum)\b/i.test(masked);
  if (!isTrigger && classDecl && !isInterfaceOrEnum) {
    const mods = classDecl[2] || '';
    const declOffset = classDecl.index + classDecl[0].search(/\bclass\b/i);
    const isException = /extends\s+Exception\b/i.test(classDecl[4] || '') || /Exception$/.test(classDecl[3]);
    if (!/sharing/i.test(mods) && !isTestClass && !isException) {
      add('missing-sharing-declaration', 'HIGH', `Class ${classDecl[3]} declares no sharing mode.`, declOffset, {
        impact: 'Sharing is then inherited from the caller (or runs without sharing from an entry point), so record visibility is undefined.',
        recommendation: "Declare 'with sharing' (default), 'inherited sharing' for utilities, or 'without sharing' with a written justification."
      });
    }
    if (/without\s+sharing/i.test(mods)) {
      const ln = lineOf(declOffset);
      // Only comment lines ABOVE the declaration count; a trailing comment on the declaration
      // line itself (e.g. a fixture marker) must not satisfy the check.
      const context = originalLines.slice(Math.max(0, ln - 4), ln - 1).filter((l) => /^\s*(\/\/|\/?\*)/.test(l)).join('\n');
      if (!/(justif|reason|because|intentional|by design|requires system)/i.test(context)) {
        add('without-sharing-unjustified', 'MEDIUM', `Class ${classDecl[3]} runs 'without sharing' with no justification comment.`, declOffset, {
          impact: 'Bypasses record-level security for every query and DML in the class.',
          recommendation: 'Prefer with sharing; if system context is truly needed, document why in a comment directly above the class and keep the class small.'
        });
      }
    }
  }

  // ---------- CRUD / FLS ----------
  if (!isTestClass && !usesStripInaccessible) {
    for (const q of queries) {
      if (q.kind !== 'soql') continue;
      const text = masked.slice(q.start, q.end);
      if (!/\bWITH\s+(USER_MODE|SECURITY_ENFORCED|SYSTEM_MODE)\b/i.test(text)) {
        add('soql-missing-user-mode', 'MEDIUM', 'SOQL without WITH USER_MODE (CRUD/FLS and sharing not enforced on fields).', q.start, {
          impact: 'Returns fields the running user may not be allowed to read.',
          recommendation: "Add 'WITH USER_MODE' (or 'WITH SYSTEM_MODE' to document an intentional system-context query)."
        });
      }
    }
    for (const dq of dynamicQueries) {
      const open = masked.indexOf('(', dq.start);
      const close = matchBracket(masked, open);
      const args = source.slice(open, close === -1 ? open : close);
      if (!/USER_MODE|SECURITY_ENFORCED|SYSTEM_MODE/i.test(args)) {
        add('soql-missing-user-mode', 'MEDIUM', `${dq.name}() without AccessLevel.USER_MODE.`, dq.start, {
          impact: 'Dynamic query runs in system mode for CRUD/FLS.',
          recommendation: 'Pass AccessLevel.USER_MODE (e.g. Database.queryWithBinds(q, binds, AccessLevel.USER_MODE)).'
        });
      }
    }
    for (const d of dmlSites) {
      if (!d.asUser && !d.asSystem) {
        add('dml-missing-user-mode', 'LOW', `DML '${d.verb}' runs in system mode.`, d.start, {
          impact: 'Object/field permissions of the running user are not checked.',
          recommendation: "Use '" + d.verb + " as user records;' / Database." + d.verb + "(records, AccessLevel.USER_MODE), or 'as system' to make system context explicit."
        });
      }
    }
  }

  // ---------- SOQL injection ----------
  const escapes = /String\.escapeSingleQuotes\s*\(/i.test(masked);
  for (const dq of dynamicQueries) {
    const withBinds = /WithBinds/i.test(dq.name);
    const open = masked.indexOf('(', dq.start);
    const close = matchBracket(masked, open);
    const argMasked = firstArgument(masked.slice(open + 1, close === -1 ? open : close));
    let concatenated = /\+/.test(argMasked);
    const ident = argMasked.trim().match(/^([A-Za-z_]\w*)$/);
    if (!concatenated && ident) {
      // was the variable built with concatenation anywhere in this file?
      const buildRe = new RegExp(`\\b${ident[1]}\\s*(\\+=|=[^=;]*\\+)`, 'i');
      concatenated = buildRe.test(masked);
    }
    if (withBinds && concatenated) {
      // Building the query from literals is normal here. Binds do not help when a variable is concatenated too.
      const built = ident ? [...masked.matchAll(new RegExp(`\\b${ident[1]}\\s*\\+?=[^;]*`, 'gi'))].map((m) => m[0]).join(' ') : argMasked;
      concatenated = /\+=?\s*[a-z_]\w*\b(?!\s*[(.])/.test(built);
    }
    if (concatenated && !escapes) {
      add('soql-injection', 'HIGH', `${dq.name}() receives a string built by concatenation without String.escapeSingleQuotes or bind variables.`, dq.start, {
        impact: 'User-controlled input can change the query (SOQL injection) and read data the user should not see.',
        recommendation: 'Use Database.queryWithBinds(query, bindMap, AccessLevel.USER_MODE) or static SOQL with :bind variables.'
      });
    }
  }

  // ---------- hard-coded values ----------
  for (const s of strings) {
    if (looksLikeSalesforceId(s.value)) {
      add('hardcoded-id', isTestClass ? 'MEDIUM' : 'HIGH', `Hard-coded record Id '${s.value}'.`, s.start, {
        impact: 'Ids differ between orgs/sandboxes; code breaks after deployment or refresh.',
        recommendation: 'Look the record up by a stable key (DeveloperName, Custom Metadata, Custom Label) or create it in test setup.'
      });
    }
  }
  const credRe = /\b([A-Za-z_]*(?:password|passwd|secret|api_?key|apikey|token|client_?secret)[A-Za-z_]*)\s*=\s*'([^']{6,})'/gi;
  while ((m = credRe.exec(source))) {
    if (!/[A-Za-z0-9]/.test(m[2]) || /\{!|\{\$/.test(m[2])) continue;
    const off = m.index;
    if (masked.slice(off, off + m[1].length) !== m[1]) continue; // inside comment/string
    add('hardcoded-credential', 'CRITICAL', `Secret-looking literal assigned to '${m[1]}'.`, off, {
      impact: 'Credentials in source are visible to anyone with repo or metadata access and leak through version control.',
      recommendation: 'Use a Named Credential / External Credential; never store secrets in Apex.'
    });
  }
  const authHeaderRe = /setHeader\s*\(\s*'Authorization'\s*,\s*'([^']+)'/gi;
  while ((m = authHeaderRe.exec(source))) {
    if (masked[m.index] !== 's') continue;
    add('hardcoded-credential', 'CRITICAL', 'Literal Authorization header value.', m.index, {
      impact: 'Embeds a credential in code.',
      recommendation: 'Let a Named Credential add the Authorization header.'
    });
  }
  const endpointRe = /setEndpoint\s*\(\s*'(https?:\/\/[^']+)'/gi;
  while ((m = endpointRe.exec(source))) {
    if (masked[m.index] !== 's') continue;
    add('hardcoded-endpoint', 'MEDIUM', `Literal callout endpoint ${m[1]}.`, m.index, {
      impact: 'Endpoint and auth cannot change per environment without a code deployment.',
      recommendation: "Use a Named Credential: setEndpoint('callout:My_Named_Credential/path')."
    });
  }

  // ---------- triggers ----------
  if (isTrigger) {
    const bodyStart = masked.indexOf('{');
    const hasLogic = queries.length || dmlSites.length || loops.length;
    if (bodyStart !== -1 && hasLogic) {
      add('trigger-contains-logic', 'MEDIUM', 'Trigger body contains queries, DML or loops.', bodyStart, {
        impact: 'Logic in triggers cannot be ordered, bypassed or unit-tested in isolation; multiple triggers per object run in undefined order.',
        recommendation: 'Keep one logic-less trigger per object that delegates to a handler class (e.g. new AccountTriggerHandler().run()).'
      });
    }
  }

  // ---------- tests ----------
  if (isTestClass) {
    // An @IsTest class without test methods is a data factory or mock: it has nothing to assert.
    const hasTestMethod = /\btestMethod\b/i.test(masked) || /@IsTest\b(?:\s*\([^)]*\))?\s*(?:(?:private|public|global)\s+)?static\b/i.test(masked);
    if (hasTestMethod && !/\b(System\.assert\w*|Assert\.\w+)\s*\(/i.test(masked)) {
      add('test-without-assertions', 'HIGH', 'Test class has no assertions.', 0, {
        impact: 'Produces coverage without verifying behaviour; regressions pass silently.',
        recommendation: 'Assert on outcomes (Assert.areEqual / Assert.isTrue) for positive, negative and bulk (200 records) cases.'
      });
    }
    const sad = masked.search(/SeeAllData\s*=\s*true/i);
    if (sad !== -1) {
      add('test-see-all-data', 'MEDIUM', 'Test uses SeeAllData=true.', sad, {
        impact: 'Tests depend on org data and behave differently in every org.',
        recommendation: 'Create data in @TestSetup with a test data factory.'
      });
    }
  }

  // ---------- Agentforce / invocable ----------
  const invRe = /@InvocableMethod\b(\s*\(([^)]*)\))?/gi;
  while ((m = invRe.exec(masked))) {
    const params = m[2] ? source.slice(m.index, m.index + m[0].length) : '';
    if (!/description\s*=/i.test(params)) {
      add('invocable-missing-description', 'MEDIUM', '@InvocableMethod has no description.', m.index, {
        impact: 'Flow builders and Agentforce agents choose and fill actions from label/description; without it the action is ambiguous to the planner.',
        recommendation: "Add label='...' and description='What it does, when to use it, what it returns'."
      });
    }
  }
  const ivRe = /@InvocableVariable\b(\s*\(([^)]*)\))?/gi;
  while ((m = ivRe.exec(masked))) {
    const params = m[2] ? source.slice(m.index, m.index + m[0].length) : '';
    if (!/description\s*=/i.test(params)) {
      add('invocable-variable-missing-description', 'LOW', '@InvocableVariable has no description.', m.index, {
        impact: 'Agents cannot reliably map user intent onto unlabeled inputs/outputs.',
        recommendation: "Add label, description and required=true|false."
      });
    }
  }

  return sortFindings(applySuppressions(findings, source));
}

module.exports = { analyzeApex, RULES, looksLikeSalesforceId };
