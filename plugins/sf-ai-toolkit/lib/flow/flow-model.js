'use strict';

const { parseXML, childrenNamed, child, childText } = require('./xml');

// Element tags that represent a node on the Flow canvas (i.e. participate in
// the connector graph), keyed by tag name -> a short category used by rules.
const CANVAS_TAGS = {
  decisions: 'decision',
  loops: 'loop',
  recordLookups: 'get',
  recordCreates: 'create',
  recordUpdates: 'update',
  recordDeletes: 'delete',
  assignments: 'assignment',
  subflows: 'subflow',
  actionCalls: 'action',
  screens: 'screen',
  waits: 'wait',
  collectionProcessors: 'collectionProcessor',
  recordRollbacks: 'recordRollback'
};

const RESOURCE_TAGS = ['variables', 'constants', 'formulas', 'textTemplates', 'choices'];

function collectConnectorTargets(el) {
  const targets = [];
  for (const c of el.children) {
    if (c.name === 'connector' || c.name === 'faultConnector' ||
        c.name === 'defaultConnector' || c.name === 'nextValueConnector' ||
        c.name === 'noMoreValuesConnector') {
      const ref = childText(c, 'targetReference');
      if (ref) targets.push({ via: c.name, target: ref });
    } else if (c.name === 'rules') {
      const conn = child(c, 'connector');
      if (conn) {
        const ref = childText(conn, 'targetReference');
        if (ref) targets.push({ via: 'rules.connector', target: ref });
      }
    }
  }
  return targets;
}

/**
 * Build a normalized model of a Flow from raw XML text:
 * {
 *   raw,                 // parsed XML root
 *   start: { object, triggerType, recordTriggerType, filters:[{field,operator,value}], connectorTarget },
 *   elements: Map<name, { name, tag, category, node, edges:[{via,target}] }>,
 *   resources: Map<name, { tag, node }>,
 *   status, processType, label, description
 * }
 */
function buildFlowModel(xmlText) {
  const root = parseXML(xmlText);
  if (root.name !== 'Flow') {
    throw new Error(`Expected root element <Flow>, found <${root.name}>`);
  }

  const elements = new Map();
  for (const [tag, category] of Object.entries(CANVAS_TAGS)) {
    for (const node of childrenNamed(root, tag)) {
      const name = childText(node, 'name');
      if (!name) continue;
      elements.set(name, {
        name,
        tag,
        category,
        node,
        edges: collectConnectorTargets(node)
      });
    }
  }

  const resources = new Map();
  for (const tag of RESOURCE_TAGS) {
    for (const node of childrenNamed(root, tag)) {
      const name = childText(node, 'name');
      if (!name) continue;
      resources.set(name, { tag, node });
    }
  }

  const startNode = child(root, 'start');
  let start = null;
  if (startNode) {
    const filters = childrenNamed(startNode, 'filters').map((f) => ({
      field: childText(f, 'field'),
      operator: childText(f, 'operator'),
      value: (() => {
        const v = child(f, 'value');
        if (!v) return undefined;
        const leaf = v.children[0];
        return leaf ? leaf.text : undefined;
      })()
    }));
    const startConnector = child(startNode, 'connector');
    start = {
      object: childText(startNode, 'object'),
      triggerType: childText(startNode, 'triggerType'),
      recordTriggerType: childText(startNode, 'recordTriggerType'),
      filterLogic: childText(startNode, 'filterLogic'),
      filters,
      connectorTarget: startConnector ? childText(startConnector, 'targetReference') : undefined,
      node: startNode
    };
  }

  return {
    root,
    start,
    elements,
    resources,
    status: childText(root, 'status'),
    processType: childText(root, 'processType'),
    label: childText(root, 'label'),
    description: childText(root, 'description')
  };
}

/**
 * For a given loop element name, return the Set of element names reachable
 * from its body entry (nextValueConnector) via non-fault edges, stopping when
 * we loop back to the loop itself or run out of edges. This is how "inside
 * the loop" is defined structurally, per rules/metadata.md.
 */
function loopBody(model, loopName) {
  const loopEl = model.elements.get(loopName);
  if (!loopEl) return new Set();
  const entryEdge = loopEl.edges.find((e) => e.via === 'nextValueConnector');
  if (!entryEdge) return new Set();

  const visited = new Set();
  const stack = [entryEdge.target];
  while (stack.length) {
    const current = stack.pop();
    if (current === loopName || visited.has(current)) continue;
    const el = model.elements.get(current);
    if (!el) continue; // dangling reference or terminal (e.g. a screen action) - ignore
    visited.add(current);
    for (const edge of el.edges) {
      if (edge.via === 'faultConnector') continue; // error path isn't "the loop body"
      if (!visited.has(edge.target)) stack.push(edge.target);
    }
  }
  return visited;
}

module.exports = { buildFlowModel, loopBody, CANVAS_TAGS };
