---
id: REQ-001
title: Platinum SLA escalation
primaryObject: Case
relatedObjects: Account, Task, User
timeBased: true
callout: true
complexLogic: false
dailyVolume: 5000
peakDailyVolume: 50000
needsAudit: true
---

# REQ-001: Platinum SLA escalation

**Business owner:** Head of Support (synthetic)

When a High-priority Case belongs to an Account in the top customer tier and
nobody has responded within that tier's response window, the Case must be
escalated automatically:

1. Mark the Case as escalated, with a reason.
2. Create a follow-up Task for the Account's customer success manager.
3. Send an alert to the external operations webhook (the ops team's on-call tool).

Constraints:

- Support managers must be able to report on escalations (how many, which
  accounts, how long until first response).
- Support agents must **not** be able to clear an escalation themselves.
  Only managers can de-escalate.
- Volume: about 5,000 Cases a day; during incidents, email-to-case can create
  50,000 in a day, often in bursts of 200 records per transaction.
- Alerts must not be lost if the webhook is down for up to 1 hour.
- Everything must be testable and deployable through the existing CI pipeline.
