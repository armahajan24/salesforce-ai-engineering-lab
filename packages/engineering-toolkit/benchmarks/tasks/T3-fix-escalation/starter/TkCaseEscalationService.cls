public class TkCaseEscalationService {
    public static void escalate(List<Case> cases) {
        for (Case c : cases) {
            Account acc = [SELECT Id, Rating FROM Account WHERE Id = :c.AccountId];
            if (acc.Rating == 'Hot') {
                c.Priority = 'High';
            }
            CaseComment cc = new CaseComment(ParentId = c.Id, CommentBody = 'Escalation reviewed', IsPublished = false);
            insert cc;
            update c;
        }
    }
}
