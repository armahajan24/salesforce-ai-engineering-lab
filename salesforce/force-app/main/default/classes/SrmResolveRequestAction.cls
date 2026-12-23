/**
 * Invocable entry point for resolving service requests. Called by Flow, by agents and by the
 * headless app after a human approved the proposal. The rules live in SrmResolutionService.
 */
public with sharing class SrmResolveRequestAction {
    public class Request {
        @InvocableVariable(label='Service Request Id' description='Id of the service request to resolve' required=true)
        public Id requestId;

        @InvocableVariable(label='Resolution' description='What was done, 20 to 2000 characters' required=true)
        public String resolution;

        @InvocableVariable(label='Idempotency Key' description='Unique key of this approval; replaying it changes nothing' required=true)
        public String idempotencyKey;

        @InvocableVariable(label='Channel' description='Where the request came from, for the audit trail')
        public String channel;

        @InvocableVariable(label='Approved By' description='Name of the approver as reported by the calling app; defaults to the running user')
        public String approvedBy;

        @InvocableVariable(label='Proposal Id' description='Id of the approved proposal, for the audit trail')
        public String proposalId;
    }

    public class Result {
        @InvocableVariable(label='Success' description='True when the request was resolved by this call')
        public Boolean success = false;

        @InvocableVariable(label='Code' description='RESOLVED, VALIDATION_ERROR, DUPLICATE_REQUEST, NOT_FOUND_OR_NO_ACCESS, ALREADY_RESOLVED, AUDIT_FAILED or FAILED')
        public String code;

        @InvocableVariable(label='Message' description='Plain-language explanation of the code')
        public String message;

        @InvocableVariable(label='Audit Id' description='Id of the audit record written for this call')
        public Id auditId;
    }

    @InvocableMethod(label='SRM: Resolve Service Request' description='Resolves service requests with a required explanation. Idempotent and audited. Enforces the access of the running user.' category='Service Requests')
    public static List<Result> resolve(List<Request> requests) {
        return SrmResolutionService.resolve(requests);
    }
}
