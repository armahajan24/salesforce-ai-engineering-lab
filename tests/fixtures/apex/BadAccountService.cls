// Synthetic fixture: every seeded defect is marked with an `expect:` comment.
public class BadAccountService { // expect: missing-sharing-declaration
    public static void refreshContacts(List<Account> accounts) {
        for (Account acc : accounts) {
            List<Contact> contacts = [SELECT Id, Email FROM Contact WHERE AccountId = :acc.Id]; // expect: soql-in-loop, soql-missing-user-mode
            for (Contact c : contacts) {
                c.Description = 'Refreshed';
                update c; // expect: dml-in-loop, dml-missing-user-mode
            }
        }
    }

    public static void tagOwners(List<Account> accounts) {
        for (Account acc : accounts) {
            acc.OwnerId = '005000000000001AAA'; // expect: hardcoded-id
            stampRegion(acc); // expect: soql-in-loop-indirect
        }
    }

    private static void stampRegion(Account acc) {
        Account fresh = [SELECT Id, BillingState FROM Account WHERE Id = :acc.Id LIMIT 1]; // expect: soql-missing-user-mode
        acc.Description = fresh.BillingState;
    }

    public static void archive(Set<Id> ids) {
        Integer i = 0;
        while (i < 3)
            Database.update(new Account(Id = null), false); // expect: dml-in-loop, dml-missing-user-mode
        do {
            i++;
            insert new Task(Subject = 'x'); // expect: dml-in-loop, dml-missing-user-mode
        } while (i < 5);
    }

    public static void closeAll(List<Case> cases) {
        for (Case c : cases) {
            closeOne(c); // expect: dml-in-loop-indirect
        }
    }

    private static void closeOne(Case c) {
        c.Status = 'Closed';
        update as user c;
    }
}
