---
id: REQ-002
title: Customer tier sync to ERP
primaryObject: Account
relatedObjects: Case
timeBased: false
callout: true
complexLogic: true
dailyVolume: 300
peakDailyVolume: 20000
needsAudit: true
---

# REQ-002: Customer tier sync to ERP

**Business owner:** Finance Operations (synthetic)

The ERP is the system of record for the billing relationship. Salesforce owns
the customer tier and the customer success manager assignment.

1. When an Account's customer tier changes in Salesforce, the ERP must receive
   the new tier within 5 minutes.
2. If the ERP rejects or does not answer, retry with backoff for up to 24 hours,
   then flag the Account for a human.
3. Keep an audit trail of every sync attempt (who changed the tier, when, what
   the ERP answered).
4. Once a quarter Finance re-tiers about 20,000 Accounts in one data load. That
   load must not hit governor limits or flood the ERP.
5. Open Cases on a re-tiered Account must pick up the new response window.
