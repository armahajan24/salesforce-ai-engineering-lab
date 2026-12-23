Implement this requirement in Apex on standard objects:

When an Opportunity's StageName becomes 'Closed Won' (either inserted as Closed Won, or updated from another stage to Closed Won):
1. Create exactly one Task for that opportunity with Subject = 'Kickoff call', WhatId = the opportunity Id, OwnerId = the opportunity's OwnerId, ActivityDate = today + 3 days, Status = 'Not Started', Priority = 'High'.
2. Set the Rating of the opportunity's Account (if it has one) to 'Hot'.

Updating an opportunity that is already Closed Won must not create another Task. Data loads can update hundreds of opportunities at once, and many opportunities can share the same Account.

Name the trigger TkOpportunityTrigger.

Constraints for this exercise:
- Work only inside the current Salesforce DX project. Put Apex classes in force-app/main/default/classes and triggers in force-app/main/default/triggers, each with its -meta.xml file (apiVersion 65.0, status Active).
- All new Apex class and trigger names must start with "Tk".
- Include an Apex test class for your code.
- You cannot run shell commands, deploy, or access an org. Just write the files.
- When you are done, reply with a short summary of the files you wrote.
