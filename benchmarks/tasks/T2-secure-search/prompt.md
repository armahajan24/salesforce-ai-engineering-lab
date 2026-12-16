Create an Apex controller for a Lightning Web Component contact search:

- Class TkContactSearchController with a method: @AuraEnabled(cacheable=true) public static List<Contact> search(String term)
- Returns Id, FirstName, LastName and Email of at most 50 contacts whose LastName starts with term (case-insensitive), ordered by LastName ascending.
- A null or blank term returns an empty list.
- term comes straight from user input in the browser.
- The search must respect the running user's object permissions, field-level security and record sharing.

Constraints for this exercise:
- Work only inside the current Salesforce DX project. Put Apex classes in force-app/main/default/classes and triggers in force-app/main/default/triggers, each with its -meta.xml file (apiVersion 65.0, status Active).
- All new Apex class and trigger names must start with "Tk".
- Include an Apex test class for your code.
- You cannot run shell commands, deploy, or access an org. Just write the files.
- When you are done, reply with a short summary of the files you wrote.
