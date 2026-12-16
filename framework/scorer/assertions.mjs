// Deterministic, regex/scan-based assertion-quality heuristics for Apex and Jest tests.
// These are heuristics: they count syntax, not meaning. Their limits are documented in
// docs/known-limitations.md.

// Strip comments and keep string literals (we need them for payload detection).
export function stripComments(src) {
  let out = '';
  let i = 0;
  let q = null;
  while (i < src.length) {
    const c = src[i];
    const n = src[i + 1];
    if (q) {
      out += c;
      if (c === '\\') {
        out += n ?? '';
        i += 2;
        continue;
      }
      if (c === q) q = null;
      i++;
    } else if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
    } else if (c === '/' && n === '*') {
      const end = src.indexOf('*/', i + 2);
      const chunk = src.slice(i, end < 0 ? src.length : end + 2);
      out += chunk.replace(/[^\n]/g, ' ');
      i = end < 0 ? src.length : end + 2;
    } else {
      if (c === "'" || c === '"' || c === '`') q = c;
      out += c;
      i++;
    }
  }
  return out;
}

// Returns the argument strings of a call whose '(' is at openIdx.
export function callArgs(src, openIdx) {
  const args = [];
  let depth = 0;
  let cur = '';
  let q = null;
  for (let i = openIdx; i < src.length; i++) {
    const c = src[i];
    if (q) {
      cur += c;
      if (c === '\\') {
        cur += src[++i];
        continue;
      }
      if (c === q) q = null;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      q = c;
      cur += c;
      continue;
    }
    if (c === '(' || c === '[' || c === '{') {
      if (depth++ > 0) cur += c;
      continue;
    }
    if (c === ')' || c === ']' || c === '}') {
      if (--depth === 0) {
        if (cur.trim()) args.push(cur.trim());
        return { args, end: i };
      }
      cur += c;
      continue;
    }
    if (c === ',' && depth === 1) {
      args.push(cur.trim());
      cur = '';
      continue;
    }
    cur += c;
  }
  return { args, end: src.length };
}

// Number of arguments at which an assertion call carries a message.
const APEX_ASSERT_MSG_ARITY = {
  'System.assert': 2,
  'System.assertEquals': 3,
  'System.assertNotEquals': 3,
  'Assert.areEqual': 3,
  'Assert.areNotEqual': 3,
  'Assert.isTrue': 2,
  'Assert.isFalse': 2,
  'Assert.isNull': 2,
  'Assert.isNotNull': 2,
  'Assert.isInstanceOfType': 3,
  'Assert.isNotInstanceOfType': 3,
  'Assert.fail': 1
};

function splitApexMethods(src) {
  // Split a class body into method chunks, attributing each @IsTest/testMethod method.
  const methods = [];
  const re = /(@isTest(?:\([^)]*\))?\s+)?(?:(?:public|private|global|protected|static|testmethod|override|virtual)\s+)+[\w<>\[\],\s.]+?\s+(\w+)\s*\([^)]*\)\s*(?:throws\s+[\w.,\s]+)?\{/gi;
  let m;
  const starts = [];
  while ((m = re.exec(src))) {
    const header = m[0];
    const isTest = /@istest/i.test(header) || /\btestmethod\b/i.test(header);
    starts.push({ name: m[2], isTest, idx: m.index, bodyStart: m.index + header.length - 1 });
  }
  for (const s of starts) {
    // find matching brace
    let depth = 0;
    let end = s.bodyStart;
    for (let i = s.bodyStart; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}' && --depth === 0) {
        end = i;
        break;
      }
    }
    methods.push({ ...s, body: src.slice(s.bodyStart, end + 1) });
  }
  return methods;
}

function apexAssertionsIn(code) {
  const found = [];
  const re = /\b(System\.assert(?:Equals|NotEquals)?|Assert\.(?:areEqual|areNotEqual|isTrue|isFalse|isNull|isNotNull|isInstanceOfType|isNotInstanceOfType|fail))\s*\(/g;
  let m;
  while ((m = re.exec(code))) {
    const { args } = callArgs(code, m.index + m[0].length - 1);
    const kind = m[1];
    const trivial =
      (/^(System\.assert|Assert\.isTrue)$/.test(kind) && /^true$/i.test(args[0] || '')) ||
      (/^Assert\.isFalse$/.test(kind) && /^false$/i.test(args[0] || '')) ||
      (/Equals$|areEqual$/.test(kind) && args.length >= 2 && args[0].replace(/\s/g, '') === args[1].replace(/\s/g, '')) ||
      (/^Assert\.isNotNull$/.test(kind) && /^(true|false|\d+|'[^']*')$/i.test(args[0] || ''));
    found.push({ kind, args: args.length, hasMessage: args.length >= APEX_ASSERT_MSG_ARITY[kind], trivial });
  }
  return found;
}

export function analyzeApex(src) {
  const code = stripComments(src);
  const methods = splitApexMethods(code).filter((m) => m.isTest);
  const perMethod = methods.map((m) => {
    const asserts = apexAssertionsIn(m.body);
    const catches = [...m.body.matchAll(/catch\s*\([^)]*\)\s*\{([^{}]*(?:\{[^{}]*\}[^{}]*)*)\}/g)];
    const swallowing = catches.filter((c) => !/Assert\.|System\.assert/.test(c[1])).length;
    return { name: m.name, assertions: asserts.length, withMessage: asserts.filter((a) => a.hasMessage).length, trivial: asserts.filter((a) => a.trivial).length, swallowingCatches: swallowing };
  });
  const sum = (k) => perMethod.reduce((s, m) => s + m[k], 0);
  return {
    testMethods: perMethod.length,
    assertions: sum('assertions'),
    assertionsWithMessage: sum('withMessage'),
    trivialAssertions: sum('trivial'),
    methodsWithoutAssertions: perMethod.filter((m) => m.assertions === 0).length,
    swallowingCatches: sum('swallowingCatches'),
    seeAllData: /SeeAllData\s*=\s*true/i.test(code),
    usesStartStopTest: /Test\.startTest\s*\(/.test(code),
    signals: apexSignals(code),
    perMethod
  };
}

// Security / robustness signals visible in the test source.
export function apexSignals(code) {
  return {
    runAs: /System\.runAs\s*\(/.test(code),
    permissionSetAssignment: /PermissionSetAssignment/.test(code),
    flsCheck: /\.isSet\s*\(\s*'Internal_Margin__c'|getPopulatedFieldsAsMap\s*\(\s*\)[\s\S]{0,80}Internal_Margin__c|Internal_Margin__c[\s\S]{0,120}(isSet|containsKey|isNull|areEqual\s*\(\s*null)/i.test(code),
    injectionPayload: /getOrders\s*\(\s*'[^']*\\'/.test(code) || /'[^'\n]*\\'\s*(OR|or)\s/.test(code),
    calloutMock: /HttpCalloutMock|Test\.setMock/.test(code),
    non2xxStatus: /setStatusCode\s*\(\s*(4\d\d|5\d\d)\s*\)/.test(code) || /\b(4\d\d|5\d\d)\b[\s\S]{0,40}(Mock|mock|status)/.test(code),
    bulk200: /\b(200|201|250|300|500)\b/.test(code) && /for\s*\(\s*Integer/.test(code),
    limitsAssert: /Limits\.getQueries|Limits\.getDmlStatements/.test(code),
    partialDml: /Database\.(insert|update)\s*\([^;]*,\s*false\s*\)/.test(code),
    flowTriggeringDml: /insert\s+[\s\S]{0,200}50000|50000[\s\S]{0,400}insert/.test(code)
  };
}

export function analyzeJest(src) {
  const code = stripComments(src);
  const tests = [];
  const re = /\b(it|test)(?:\.each\([^)]*\))?\s*\(\s*(['"`])((?:\\.|(?!\2).)*)\2\s*,/g;
  let m;
  const starts = [];
  while ((m = re.exec(code))) starts.push({ title: m[3], idx: m.index, open: code.indexOf('(', m.index) });
  for (const s of starts) {
    const { end } = callArgs(code, s.open);
    const body = code.slice(s.open, end);
    const expects = [...body.matchAll(/\bexpect\s*\(/g)].length;
    const trivial = [...body.matchAll(/expect\s*\(\s*(true|1|'[^']*')\s*\)\s*\.\s*(toBe|toEqual|toBeTruthy)\s*\(\s*(true|1|'[^']*')?\s*\)/g)].length;
    tests.push({ title: s.title, expects, trivial, snapshotOnly: expects > 0 && expects === [...body.matchAll(/toMatchSnapshot|toMatchInlineSnapshot/g)].length });
  }
  return {
    tests: tests.length,
    expects: tests.reduce((s, t) => s + t.expects, 0),
    testsWithoutExpect: tests.filter((t) => t.expects === 0).length,
    trivialExpects: tests.reduce((s, t) => s + t.trivial, 0),
    snapshotOnlyTests: tests.filter((t) => t.snapshotOnly).length,
    signals: {
      wireEmit: /\.emit\s*\(/.test(code),
      wireError: /\.error\s*\(/.test(code),
      emptyEmit: /\.emit\s*\(\s*\[\s*\]\s*\)/.test(code),
      optionsShape: /options[\s\S]{0,300}(label|toHaveProperty\(\s*['"]label)/.test(code),
      getLastConfig: /getLastConfig\s*\(/.test(code)
    },
    perTest: tests
  };
}
