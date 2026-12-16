/**
 * Headless AI Lab - Use Case 4: a controlled Apex business operation.
 *
 * Exposed as an @InvocableMethod so ONE implementation is reachable from several
 * supported channels without extra glue code:
 *   - REST:      POST /services/data/vXX.X/actions/custom/apex/HalCloseCaseAction
 *   - Agentforce: as an agent action
 *   - Flow:       as an Apex action
 *   - Salesforce Hosted MCP: as a custom-server tool (requires global types)
 *
 * The class, method and inner types are global because Salesforce Hosted MCP custom
 * servers only expose invocable Apex whose request/response types are global.
 * All business rules live in HalCaseResolutionService.
 */
global with sharing class HalCloseCaseAction {
    global class Request {
        @InvocableVariable(required=true label='Case Id' description='18-character Id of the Case to close')
        global Id caseId;

        @InvocableVariable(required=true label='Resolution' description='Human-readable resolution, 20-2000 characters')
        global String resolution;

        @InvocableVariable(required=true label='Idempotency Key' description='Unique key per business request. Replays are rejected.')
        global String idempotencyKey;

        @InvocableVariable(label='Channel' description='Caller channel, e.g. claude-mcp, headless-app, agentforce')
        global String channel;
    }

    global class Result {
        @InvocableVariable(label='Success')
        global Boolean success;

        @InvocableVariable(label='Code' description='CLOSED, ALREADY_CLOSED, VALIDATION_ERROR, NOT_FOUND_OR_NO_ACCESS, OPEN_TASKS, DUPLICATE_REQUEST, FAILED')
        global String code;

        @InvocableVariable(label='Message')
        global String message;

        @InvocableVariable(label='Audit Record Id')
        global Id auditId;
    }

    @InvocableMethod(
        label='HAL: Close Case With Resolution'
        description='Closes an open Case with a resolution comment after enforcing business rules, user permissions and idempotency. Writes an audit record.'
        category='Headless AI Lab'
    )
    global static List<Result> closeCases(List<Request> requests) {
        return HalCaseResolutionService.closeCases(requests);
    }
}
