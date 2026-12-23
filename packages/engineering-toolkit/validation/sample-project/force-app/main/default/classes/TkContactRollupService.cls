/**
 * Sample used to validate the toolkit against a real org (sf-ai-toolkit).
 * Stamps each Account's Description with its Contact count.
 * Bulk-safe: one aggregate query, one DML; user mode for CRUD/FLS and sharing.
 */
public with sharing class TkContactRollupService {
    public static void stampContactCounts(List<Account> accounts) {
        if (accounts == null || accounts.isEmpty()) {
            return;
        }
        Set<Id> accountIds = new Map<Id, Account>(accounts).keySet();
        Map<Id, Integer> counts = new Map<Id, Integer>();
        for (AggregateResult row : [
            SELECT AccountId accId, COUNT(Id) total
            FROM Contact
            WHERE AccountId IN :accountIds
            WITH USER_MODE
            GROUP BY AccountId
        ]) {
            counts.put((Id) row.get('accId'), (Integer) row.get('total'));
        }
        List<Account> toUpdate = new List<Account>();
        for (Id accountId : accountIds) {
            Integer n = counts.containsKey(accountId) ? counts.get(accountId) : 0;
            toUpdate.add(new Account(Id = accountId, Description = 'TK contacts: ' + n));
        }
        update as user toUpdate;
    }
}
