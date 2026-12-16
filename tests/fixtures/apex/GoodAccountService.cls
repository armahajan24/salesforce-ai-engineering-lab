// Synthetic fixture: should produce ZERO findings.
// Traps for naive scanners: for (x : y) { [SELECT Id FROM Account] } in a comment.
public with sharing class GoodAccountService {
    private static final String NOTE = 'for (Integer i = 0; i < 10; i++) { insert x; [SELECT Id FROM Lead] }';

    public static void refreshContacts(List<Account> accounts) {
        Set<Id> accountIds = new Map<Id, Account>(accounts).keySet();
        List<Contact> toUpdate = new List<Contact>();
        // SOQL in a for-loop *header* runs once: not a defect.
        for (Contact c : [SELECT Id, Description FROM Contact WHERE AccountId IN :accountIds WITH USER_MODE]) {
            c.Description = 'Refreshed';
            toUpdate.add(c);
        }
        update as user toUpdate;
    }

    public static List<Account> search(String term) {
        Map<String, Object> binds = new Map<String, Object>{ 'term' => '%' + term + '%' };
        return Database.queryWithBinds(
            'SELECT Id, Name FROM Account WHERE Name LIKE :term',
            binds,
            AccessLevel.USER_MODE
        );
    }

    public static void lockRows(Set<Id> ids) {
        List<Account> rows = [SELECT Id FROM Account WHERE Id IN :ids WITH USER_MODE FOR UPDATE];
        Database.update(rows, false, AccessLevel.USER_MODE);
    }
}
