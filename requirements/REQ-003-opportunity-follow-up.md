---
id: REQ-003
title: Stale opportunity follow-up
primaryObject: Opportunity
relatedObjects: Task, User
timeBased: true
callout: false
complexLogic: false
dailyVolume: 200
peakDailyVolume: 2000
needsAudit: false
---

# REQ-003: Stale opportunity follow-up

**Business owner:** Sales Operations (synthetic)

When an open Opportunity in a late stage has had no activity for N days, create
a follow-up Task for the Opportunity owner.

1. N must be configurable per stage by an admin, without a deployment.
2. Never create a second open follow-up Task for the same Opportunity.
3. Sales managers need a list of Opportunities that got a follow-up Task.
4. Must not slow down Opportunity saves for the sales team.

This requirement is used against a read-only retrieve of a real Developer
Edition org (see docs/ACTUAL-RESULTS.md), so the advisor must work out what
already exists there.
