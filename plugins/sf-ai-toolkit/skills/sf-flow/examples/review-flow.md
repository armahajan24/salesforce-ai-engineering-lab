# REVIEW Mode — Procedure

Triggered by requests like "Review this Flow for anti-patterns" or "Check this Flow
before I deploy" or "Review X but do not modify anything."

**Read-only. Never call Edit/Write on any file in this mode**, even if a fix seems
obvious and small. If the user's next message asks you to apply a finding, that's a
switch to REFACTOR mode — treat it as a new request, re-confirm scope if the ask is
broad ("fix all of it").

```
Parse → Diagram → Run analyzer → Layer judgment findings → Recommend architecture → Report
```

## Steps

1. Parse the target Flow and render the current-architecture diagram (`SKILL.md` §4
   step 1 / [../rules/metadata.md](../rules/metadata.md)).
2. Run `node "${CLAUDE_PLUGIN_ROOT}/bin/flow-check.js" <file>`.
3. Layer judgment-based findings (naming, decomposition, duplicated logic across
   files) on top of the analyzer's mechanical findings, per
   [../rules/anti-patterns.md](../rules/anti-patterns.md). Cite severity for every
   finding, most severe first.
4. Sketch a recommended architecture **only if it differs meaningfully** from the
   current one — don't produce a "recommended" diagram identical to the current one
   just to fill the template.
5. Report — read-only report shape from `SKILL.md` §7:

```
Architecture
START
 ↓
Decision
 ↓
Get Records
 ↓
Loop
   ↓
   Update Records

Issues
HIGH
DML inside loop
MEDIUM
No fault handling
LOW
Missing descriptions

Recommended Architecture
START
 ↓
Get Records
 ↓
Loop
 ↓
Assignment
 ↓
Update Collection
```

Keep it tight — this is a review, not a redesign document. If the user wants the
fixes applied, they'll ask (or you can offer once, briefly: "want me to apply
these?") — don't apply anything unasked in this mode.
