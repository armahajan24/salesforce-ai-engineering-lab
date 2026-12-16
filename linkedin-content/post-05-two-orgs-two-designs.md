# Post 5: Same requirement, two orgs, two different designs. That's the point.

I built two synthetic Salesforce orgs for the same support business:
- one code-first: trigger framework, service classes, Queueable, Batch;
- one Flow-first: before-save, after-save, scheduled and platform-event Flows, one invocable Apex action.

Field names differ on purpose (`Tier__c` vs `Customer_Tier__c`), so a design that borrows names from the
wrong org gets caught.

Then I gave Claude the same requirement: escalate unanswered high-priority cases for top-tier
customers, notify the success manager, alert an external webhook, survive a one-hour outage.

Code-first org, 3 runs: Apex every time. Extend the existing batch, reuse the existing callout service.

Flow-first org, 3 runs: the case logic stayed in Flow every time. New Apex appeared only around one job,
delivering the webhook alert with retries (plus tests). Every run reused the existing platform event and
callout action.

No run borrowed a name from the other org.

My rule-based baseline disagreed with the Flow-org designs (it said "Flow", they said "hybrid"). Reading
them, the designs were right and my baseline was too coarse: it gives one answer per requirement, the
designs decided per piece.

An AI architect that gives the same answer for every org isn't doing architecture.

#Salesforce #Flow #Apex #SalesforceArchitect
