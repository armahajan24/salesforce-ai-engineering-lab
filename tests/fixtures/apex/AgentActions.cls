public with sharing class AgentActions {
    public class Request {
        @InvocableVariable(label='Case Id' description='Id of the case to summarise' required=true)
        public Id caseId;
        @InvocableVariable // expect: invocable-variable-missing-description
        public String tone;
    }

    @InvocableMethod(label='Summarise Case') // expect: invocable-missing-description
    public static List<String> summarise(List<Request> requests) {
        return new List<String>();
    }

    @InvocableMethod(label='Escalate Case' description='Escalates a case to tier 2 and returns the new owner queue name.')
    public static List<String> escalate(List<Request> requests) {
        return new List<String>();
    }
}
