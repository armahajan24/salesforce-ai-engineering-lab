public with sharing class TkCaseEscalationService {
    public static void escalate(List<Case> cases) {
        Set<Id> accountIds = new Set<Id>();
        for (Case c : cases) {
            if (c.AccountId != null) {
                accountIds.add(c.AccountId);
            }
        }
        Map<Id, Account> accounts = new Map<Id, Account>(
            [SELECT Id, Rating FROM Account WHERE Id IN :accountIds WITH USER_MODE]
        );
        List<CaseComment> comments = new List<CaseComment>();
        for (Case c : cases) {
            Account acc = accounts.get(c.AccountId);
            if (acc != null && acc.Rating == 'Hot') {
                c.Priority = 'High';
            }
            comments.add(new CaseComment(ParentId = c.Id, CommentBody = 'Escalation reviewed', IsPublished = false));
        }
        insert as user comments;
        update as user cases;
    }
}
