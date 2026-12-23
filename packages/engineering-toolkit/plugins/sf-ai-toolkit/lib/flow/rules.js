'use strict';

const { loopBody } = require('./flow-model');
const { childText, childrenNamed, child } = require('./xml');

const SEVERITY_WEIGHT = { CRITICAL: 25, HIGH: 15, MEDIUM: 7, LOW: 2, INFO: 0 };

const DML_CATEGORIES = new Set(['create', 'update', 'delete']);
const SALESFORCE_ID_RE = /\b[a-zA-Z0-9]{15}([a-zA-Z0-9]{3})?\b/;
const KNOWN_NON_ID_ALL_ALNUM = /^(true|false)$/i;
const URL_RE = /https?:\/\/[^\s"'<>]+/i;

function finding(rule, severity, message, opts = {}) {
  return {
    rule,
    severity,
    message,
    impact: opts.impact || '',
    recommendation: opts.recommendation || '',
    element: opts.element || null
  };
}

function findLoopsAndBodies(model) {
  const loops = [...model.elements.values()].filter((e) => e.category === 'loop');
  return loops.map((loop) => ({ loop, body: loopBody(model, loop.name) }));
}

function ruleDmlOrGetInsideLoop(model, config) {
  const findings = [];
  for (const { loop, body } of findLoopsAndBodies(model)) {
    for (const elName of body) {
      const el = model.elements.get(elName);
      if (!el) continue;
      if (config.warn_dml_inside_loop && DML_CATEGORIES.has(el.category)) {
        findings.push(
          finding(
            'dml-inside-loop',
            'HIGH',
            `${el.tag === 'recordCreates' ? 'Create Records' : el.tag === 'recordUpdates' ? 'Update Records' : 'Delete Records'} element "${el.name}" executes inside loop "${loop.name}".`,
            {
              element: el.name,
              impact:
                'Issues one DML statement per loop iteration; a batch of 200 triggering records can exceed the 150-DML-per-transaction governor limit and throws System.LimitException.',
              recommendation: `Move ${el.name} outside "${loop.name}": inside the loop, add each record to a collection variable; perform a single DML on that collection after the loop ends.`
            }
          )
        );
      }
      if (config.warn_get_inside_loop && el.category === 'get') {
        findings.push(
          finding(
            'get-inside-loop',
            'HIGH',
            `Get Records element "${el.name}" executes inside loop "${loop.name}".`,
            {
              element: el.name,
              impact:
                'Issues one SOQL query per loop iteration; a batch of 200 triggering records can exceed the 100-SOQL-per-transaction governor limit and throws System.LimitException.',
              recommendation: `Move ${el.name} outside "${loop.name}" and query all needed records once before the loop (e.g. into a collection keyed for lookup inside the loop).`
            }
          )
        );
      }
    }
  }
  return findings;
}

function ruleNestedLoops(model) {
  const findings = [];
  const loopsWithBodies = findLoopsAndBodies(model);
  for (const { loop, body } of loopsWithBodies) {
    for (const elName of body) {
      const el = model.elements.get(elName);
      if (el && el.category === 'loop' && el.name !== loop.name) {
        findings.push(
          finding(
            'nested-loop',
            'MEDIUM',
            `Loop "${el.name}" is nested inside loop "${loop.name}".`,
            {
              element: el.name,
              impact: 'Nested loops over related collections are typically O(n×m) and scale poorly.',
              recommendation:
                'Prefetch the inner collection into a keyed map/collection before the outer loop instead of iterating it once per outer iteration.'
            }
          )
        );
      }
    }
  }
  return findings;
}

function ruleDuplicateGetRecords(model) {
  const findings = [];
  const gets = [...model.elements.values()].filter((e) => e.category === 'get');
  const byObject = new Map();
  for (const g of gets) {
    const obj = childText(g.node, 'object');
    if (!obj) continue;
    if (!byObject.has(obj)) byObject.set(obj, []);
    byObject.get(obj).push(g);
  }
  for (const [obj, group] of byObject) {
    if (group.length > 1) {
      findings.push(
        finding(
          'duplicate-get-records',
          'MEDIUM',
          `${group.length} separate Get Records elements query "${obj}" (${group.map((g) => g.name).join(', ')}).`,
          {
            impact: 'Repeated queries against the same object for the same interview waste SOQL budget and usually indicate the first result should have been reused.',
            recommendation: `Confirm whether these need different filters; if not, query once into a variable and reuse it.`
          }
        )
      );
    }
  }
  return findings;
}

function ruleMissingFaultConnector(model, config) {
  if (config.require_fault_paths === 'off') return [];
  const severity = 'MEDIUM';
  const findings = [];
  // A before-save flow updates $Record in memory: there is no DML, and Flow Builder offers no fault path.
  const beforeSave = model.start && model.start.triggerType === 'RecordBeforeSave';
  const updatesTriggeringRecord = (e) => e.tag === 'recordUpdates' && childText(e.node, 'inputReference') === '$Record';
  const faultProne = [...model.elements.values()].filter((e) =>
    (DML_CATEGORIES.has(e.category) || e.category === 'action' || e.category === 'subflow') &&
    !(beforeSave && updatesTriggeringRecord(e))
  );
  for (const el of faultProne) {
    const hasFault = el.edges.some((e) => e.via === 'faultConnector');
    if (!hasFault) {
      findings.push(
        finding(
          'missing-fault-connector',
          severity,
          `"${el.name}" (${el.tag}) has no fault connector.`,
          {
            element: el.name,
            impact: 'An unhandled fault on this element surfaces as an unhandled Flow interview error to the user/record instead of a controlled error path.',
            recommendation: 'Add a fault connector to a dedicated error-handling path (e.g. a shared Flow_Error_Handler subflow). See patterns/error-handling.md.'
          }
        )
      );
    }
  }
  return findings;
}

function ruleUnusedResources(model) {
  const findings = [];
  const PROSE_TAGS = new Set(['description', 'label', 'interviewLabel']);

  function serializeExcluding(node, excludeNode, acc) {
    if (node === excludeNode || PROSE_TAGS.has(node.name)) return acc;
    if (node.text) acc.push(node.text);
    for (const key of Object.values(node.attrs || {})) acc.push(key);
    for (const c of node.children) serializeExcluding(c, excludeNode, acc);
    return acc;
  }

  for (const [name, res] of model.resources) {
    const haystack = serializeExcluding(model.root, res.node, []).join('\n');
    const referenced =
      haystack.includes(`{!${name}`) ||
      haystack.includes(`.${name}`) ||
      new RegExp(`(^|[^A-Za-z0-9_])${name}([^A-Za-z0-9_]|$)`).test(haystack);
    if (!referenced) {
      findings.push(
        finding(
          'unused-resource',
          'LOW',
          `${res.tag.replace(/s$/, '')} "${name}" is declared but never referenced.`,
          {
            element: name,
            impact: 'Dead resource adds noise for the next reader with no behavioral effect.',
            recommendation: `Remove "${name}" if it truly isn't needed, or confirm it's meant for a future step.`
          }
        )
      );
    }
  }
  return findings;
}

function ruleRecursionRisk(model) {
  if (!model.start || !model.start.object || !model.start.triggerType) return [];
  if (model.start.triggerType !== 'RecordAfterSave' && model.start.triggerType !== 'RecordBeforeSave') return [];
  if (!/Update/.test(model.start.recordTriggerType || '')) return [];

  const updatesSameObject = [...model.elements.values()].some((el) => {
    if (el.category !== 'update') return false;
    const obj = childText(el.node, 'object');
    return obj === model.start.object;
  });
  if (!updatesSameObject) return [];

  const filterText = JSON.stringify(model.start.filters || []);
  const hasPriorGuard =
    /\$Record__Prior/.test(filterText) ||
    /\$Record__Prior/.test(
      [...model.elements.values()]
        .filter((e) => e.category === 'decision')
        .map((e) => JSON.stringify(e.node))
        .join('\n')
    );

  if (hasPriorGuard) return [];

  return [
    finding(
      'recursion-risk',
      'HIGH',
      `Flow updates its own trigger object ("${model.start.object}") with no visible changed-field ($Record__Prior) guard on the entry filters or first decision.`,
      {
        impact: 'Can re-invoke itself when the update touches the same object, looping until Salesforce\'s recursion-depth limit throws.',
        recommendation: 'Add an entry filter or Decision comparing {!$Record.Field__c} to {!$Record__Prior.Field__c} so the body only runs when the relevant field actually changed. See patterns/recursion.md.'
      }
    )
  ];
}

function ruleBeforeSaveCrossObjectDml(model) {
  if (!model.start || model.start.triggerType !== 'RecordBeforeSave') return [];
  const findings = [];
  const crossObject = [...model.elements.values()].filter((el) => {
    if (!DML_CATEGORIES.has(el.category) && el.category !== 'get') return false;
    const obj = childText(el.node, 'object');
    return obj && obj !== model.start.object;
  });
  for (const el of crossObject) {
    findings.push(
      finding(
        'before-save-cross-object',
        'CRITICAL',
        `Before-save Flow contains "${el.name}" operating on "${childText(el.node, 'object')}", a different object than the trigger object ("${model.start.object}").`,
        {
          element: el.name,
          impact: 'Before-save Flows can only read/write the triggering record itself; cross-object DML/queries here will fail validation or deploy.',
          recommendation: 'Move this logic to an after-save Flow. See patterns/before-save.md and patterns/after-save.md.'
        }
      )
    );
  }
  const hasActionOrSubflow = [...model.elements.values()].some(
    (el) => el.category === 'action' || el.category === 'subflow'
  );
  if (hasActionOrSubflow) {
    findings.push(
      finding(
        'before-save-action-or-subflow',
        'HIGH',
        'Before-save Flow calls an Action or Subflow.',
        {
          impact: 'Actions/most subflows assume after-save (post-commit) context; using them before save is either invalid or behaves unexpectedly.',
          recommendation: 'Move Action/Subflow calls to an after-save Flow.'
        }
      )
    );
  }
  return findings;
}

function ruleHardcodedId(model) {
  const findings = [];
  function scan(node) {
    if (node.text && node.text.length >= 15 && node.text.length <= 18 && !KNOWN_NON_ID_ALL_ALNUM.test(node.text)) {
      if (SALESFORCE_ID_RE.test(node.text) && /^[a-zA-Z0-9]+$/.test(node.text) && /\d/.test(node.text)) {
        findings.push(
          finding(
            'hardcoded-id',
            'HIGH',
            `Hard-coded value "${node.text}" looks like a Salesforce record Id.`,
            {
              impact: 'Record Ids differ per org (sandbox/prod/scratch); a hard-coded Id breaks the moment this Flow is deployed anywhere else.',
              recommendation: 'Look the record up dynamically (Get Records by a stable key, or a Custom Metadata Type/Custom Label) instead of a literal Id.'
            }
          )
        );
      }
    }
    for (const c of node.children) scan(c);
  }
  scan(model.root);
  return findings;
}

function ruleHardcodedEnvironmentValue(model) {
  const findings = [];
  function scan(node) {
    if (node.text && URL_RE.test(node.text)) {
      findings.push(
        finding(
          'hardcoded-environment-value',
          'MEDIUM',
          `Hard-coded URL/domain literal: "${node.text}".`,
          {
            impact: 'A literal URL is almost always environment-specific (sandbox vs. prod domain) and breaks when this Flow moves between orgs.',
            recommendation: 'Use a Custom Metadata Type, Custom Label, or Named Credential instead of a literal URL.'
          }
        )
      );
    }
    for (const c of node.children) scan(c);
  }
  scan(model.root);
  return findings;
}

function ruleMissingDescriptions(model, config) {
  if (!config.require_descriptions) return [];
  const findings = [];
  if (!model.description) {
    findings.push(
      finding('missing-description', 'LOW', 'Flow has no <description>.', {
        impact: 'Undocumented Flows are harder for the next person to safely modify.',
        recommendation: 'Add a description stating trigger, entry conditions, and side effects.'
      })
    );
  }
  return findings;
}

function ruleTooManyElements(model, config) {
  const count = model.elements.size;
  if (count > config.max_elements) {
    return [
      finding(
        'large-monolithic-flow',
        'MEDIUM',
        `Flow has ${count} canvas elements, above the configured max_elements (${config.max_elements}).`,
        {
          impact: 'Large single Flows are harder to test, review, and reuse pieces of.',
          recommendation: 'Consider decomposing distinct responsibilities into subflows. See patterns/orchestrator.md.'
        }
      )
    ];
  }
  return [];
}

function ruleTooManyDecisionBranches(model, config) {
  const findings = [];
  for (const el of model.elements.values()) {
    if (el.category !== 'decision') continue;
    const branches = childrenNamed(el.node, 'rules').length;
    if (branches > config.max_decision_branches) {
      findings.push(
        finding(
          'overly-complex-decision',
          'MEDIUM',
          `Decision "${el.name}" has ${branches} branches, above the configured max_decision_branches (${config.max_decision_branches}).`,
          {
            element: el.name,
            impact: 'Highly-branched decisions are hard to reason about and test exhaustively.',
            recommendation: 'Consider splitting into sequential decisions, a lookup table (Custom Metadata), or delegating branches to subflows.'
          }
        )
      );
    }
  }
  return findings;
}

const ALL_RULES = [
  ruleDmlOrGetInsideLoop,
  ruleNestedLoops,
  ruleDuplicateGetRecords,
  ruleMissingFaultConnector,
  ruleUnusedResources,
  ruleRecursionRisk,
  ruleBeforeSaveCrossObjectDml,
  ruleHardcodedId,
  ruleHardcodedEnvironmentValue,
  ruleMissingDescriptions,
  ruleTooManyElements,
  ruleTooManyDecisionBranches
];

function analyze(model, config) {
  const findings = [];
  for (const rule of ALL_RULES) {
    findings.push(...rule(model, config));
  }
  findings.sort((a, b) => SEVERITY_WEIGHT[b.severity] - SEVERITY_WEIGHT[a.severity]);
  return findings;
}

function score(findings) {
  const deduction = findings.reduce((sum, f) => sum + (SEVERITY_WEIGHT[f.severity] || 0), 0);
  return Math.max(0, 100 - deduction);
}

module.exports = { analyze, score, SEVERITY_WEIGHT };
