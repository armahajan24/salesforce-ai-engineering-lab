public with sharing class TkOpportunityWonHandler {
    private static final String WON = 'Closed Won';

    public static void handle(List<Opportunity> newOpps, Map<Id, Opportunity> oldMap) {
        List<Task> tasks = new List<Task>();
        Set<Id> accountIds = new Set<Id>();
        for (Opportunity o : newOpps) {
            Boolean becameWon = o.StageName == WON && (oldMap == null || oldMap.get(o.Id).StageName != WON);
            if (!becameWon) {
                continue;
            }
            tasks.add(new Task(Subject = 'Kickoff call', WhatId = o.Id, OwnerId = o.OwnerId,
                ActivityDate = Date.today().addDays(3), Status = 'Not Started', Priority = 'High'));
            if (o.AccountId != null) {
                accountIds.add(o.AccountId);
            }
        }
        if (!tasks.isEmpty()) {
            insert as user tasks;
        }
        if (!accountIds.isEmpty()) {
            List<Account> accounts = new List<Account>();
            for (Id accountId : accountIds) {
                accounts.add(new Account(Id = accountId, Rating = 'Hot'));
            }
            update as user accounts;
        }
    }
}
