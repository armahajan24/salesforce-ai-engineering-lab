// A deterministic Flow-vs-Apex baseline. It is a written-down rule set, not
// ground truth: it exists so the AI's choice can be compared with something
// reproducible, and so disagreements get a human look.
//
// Rules (see docs/FLOW-VS-APEX.md for the reasoning behind each):
//   R1 One automation tool per object. Existing triggers and no record-triggered
//      flows -> Apex +3. Record-triggered flows and no triggers -> Flow +3.
//      Both present -> Apex +1 and a "consolidate" warning.
//   R2 Time-based condition -> Flow +1 (scheduled paths / scheduled flows are native).
//   R3 Complex logic (multi-object rules, retries, maps of state) -> Apex +2.
//   R4 Peak volume >= 50,000 records/day or bulk data loads -> Apex +1.
//   R5 Callout -> no points; both need async (Queueable vs async path/platform event).
//      The existing callout component is reused whichever side wins.
//   R6 Admin-maintained requirement (facts.adminMaintained) -> Flow +2.
// A margin of 1 point or less -> "hybrid".

import { automationOn } from './dependencies.mjs';

export function flowVsApexBaseline(inv, facts) {
  const reasons = [];
  let apex = 0;
  let flow = 0;
  const obj = facts.primaryObject;
  const auto = obj ? automationOn(inv, obj) : { triggers: [], flows: [] };
  const recordFlows = auto.flows.filter((f) => /^Record/.test(f.triggerType || ''));
  const scheduledFlows = auto.flows.filter((f) => f.triggerType === 'Scheduled');
  if (auto.triggers.length && !recordFlows.length) {
    apex += 3;
    reasons.push(`R1 ${obj} already has Apex trigger(s) ${auto.triggers.map((t) => t.name).join(', ')} and no record-triggered flows (+3 Apex)`);
  } else if (recordFlows.length && !auto.triggers.length) {
    flow += 3;
    reasons.push(`R1 ${obj} already has record-triggered flow(s) ${recordFlows.map((f) => f.name).join(', ')} and no triggers (+3 Flow)`);
  } else if (recordFlows.length && auto.triggers.length) {
    apex += 1;
    reasons.push(`R1 ${obj} has both triggers and record-triggered flows: consolidate (+1 Apex)`);
  } else {
    reasons.push(`R1 no record automation on ${obj} yet (no points)`);
  }
  if (scheduledFlows.length) reasons.push(`note: scheduled flow(s) on ${obj}: ${scheduledFlows.map((f) => f.name).join(', ')}`);
  if (facts.timeBased) {
    flow += 1;
    reasons.push('R2 time-based condition (+1 Flow)');
  }
  if (facts.complexLogic) {
    apex += 2;
    reasons.push('R3 complex logic (+2 Apex)');
  }
  if ((facts.peakDailyVolume || 0) >= 50000) {
    apex += 1;
    reasons.push(`R4 peak volume ${facts.peakDailyVolume}/day (+1 Apex)`);
  }
  if (facts.callout) reasons.push('R5 callout: async either way (no points)');
  if (facts.adminMaintained) {
    flow += 2;
    reasons.push('R6 admin-maintained (+2 Flow)');
  }
  const margin = Math.abs(apex - flow);
  const recommended = margin <= 1 ? 'hybrid' : apex > flow ? 'apex' : 'flow';
  return { recommended, scores: { apex, flow }, reasons };
}

/** Normalizes whatever the AI wrote in recommendation.automation. */
export function normalizeAutomation(value) {
  const v = String(value || '').toLowerCase();
  if (!v) return null;
  if (/hybrid|both|mixed|combination/.test(v)) return 'hybrid';
  if (/apex|code|trigger|batch|queueable/.test(v) && /flow/.test(v)) return 'hybrid';
  if (/apex|code|trigger|batch|queueable/.test(v)) return 'apex';
  if (/flow|declarative/.test(v)) return 'flow';
  return v;
}
