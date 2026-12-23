/**
 * Business rules for resolving a service request.
 *
 *  - Reads and writes of the request run in USER_MODE: object, field and record access of the
 *    calling user are enforced by the platform.
 *  - A request the caller cannot see gets the same answer as one that does not exist.
 *  - Audit rows use the lab's shared Hal_Action_Audit__c object and are written in SYSTEM_MODE,
 *    so a rejected attempt is recorded even though the caller cannot edit the trail.
 *
 *  - No change without its audit row: if the audit insert fails, the updates are rolled back.
 *
 * Bulk-safe: two queries and two DML statements for any batch size.
 */
public with sharing class SrmResolutionService {
    public static final Integer MIN_RESOLUTION = 20;
    public static final Integer MAX_RESOLUTION = 2000;
    public static final Integer MAX_KEY = 80;
    public static final String ACTION_NAME = 'RESOLVE_SERVICE_REQUEST';
    @TestVisible
    private static String auditAction = ACTION_NAME; // tests make the audit insert fail through this

    public static List<SrmResolveRequestAction.Result> resolve(List<SrmResolveRequestAction.Request> requests) {
        List<SrmResolveRequestAction.Result> results = new List<SrmResolveRequestAction.Result>();
        Set<Id> requestIds = new Set<Id>();
        Set<String> keys = new Set<String>();
        for (SrmResolveRequestAction.Request req : requests) {
            requestIds.add(req.requestId);
            keys.add(req.idempotencyKey);
        }

        Map<Id, SRM_Service_Request__c> visible = new Map<Id, SRM_Service_Request__c>(
            [SELECT Id, Status__c FROM SRM_Service_Request__c WHERE Id IN :requestIds WITH USER_MODE]
        );
        Set<String> usedKeys = new Set<String>();
        // SYSTEM_MODE: a key used by another user must still count as used. No audit data is returned.
        for (Hal_Action_Audit__c audit : [
            SELECT Idempotency_Key__c
            FROM Hal_Action_Audit__c
            WHERE Idempotency_Key__c IN :keys
            WITH SYSTEM_MODE
        ]) {
            usedKeys.add(audit.Idempotency_Key__c);
        }

        List<SRM_Service_Request__c> toUpdate = new List<SRM_Service_Request__c>();
        List<Integer> updateIndexes = new List<Integer>();
        Set<Id> claimed = new Set<Id>();
        Set<Integer> skipAudit = new Set<Integer>();
        for (Integer i = 0; i < requests.size(); i++) {
            SrmResolveRequestAction.Request req = requests[i];
            SrmResolveRequestAction.Result res = new SrmResolveRequestAction.Result();
            results.add(res);

            String problem = validate(req);
            SRM_Service_Request__c current = visible.get(req.requestId);
            if (problem != null) {
                reject(res, 'VALIDATION_ERROR', problem);
            } else if (usedKeys.contains(req.idempotencyKey)) {
                reject(res, 'DUPLICATE_REQUEST', 'This idempotency key was already used. No change was made.');
            } else if (current == null) {
                reject(res, 'NOT_FOUND_OR_NO_ACCESS', 'Service request not found or you do not have access to it.');
            } else if (current.Status__c == 'Resolved' || claimed.contains(current.Id)) {
                reject(res, 'ALREADY_RESOLVED', 'Service request is already resolved.');
            } else {
                claimed.add(current.Id);
                updateIndexes.add(i);
                toUpdate.add(new SRM_Service_Request__c(
                    Id = current.Id,
                    Status__c = 'Resolved',
                    Resolution__c = req.resolution.trim(),
                    Resolved_At__c = System.now()
                ));
            }
            // The key is unique in the audit object: only its first use is recorded.
            if (String.isBlank(req.idempotencyKey) || req.idempotencyKey.length() > MAX_KEY || usedKeys.contains(req.idempotencyKey)) {
                skipAudit.add(i);
            } else {
                usedKeys.add(req.idempotencyKey);
            }
        }

        Savepoint beforeUpdate = Database.setSavepoint();
        List<Database.SaveResult> saves = Database.update(toUpdate, false, AccessLevel.USER_MODE);
        for (Integer j = 0; j < saves.size(); j++) {
            SrmResolveRequestAction.Result res = results[updateIndexes[j]];
            if (saves[j].isSuccess()) {
                res.success = true;
                res.code = 'RESOLVED';
                res.message = 'Service request resolved.';
            } else {
                reject(res, 'FAILED', saves[j].getErrors()[0].getMessage());
            }
        }
        try {
            writeAudit(requests, results, skipAudit);
        } catch (DmlException e) {
            Database.rollback(beforeUpdate);
            for (SrmResolveRequestAction.Result res : results) {
                if (res.success) {
                    reject(res, 'AUDIT_FAILED', 'The audit record could not be written, so nothing was changed.');
                }
            }
        }
        return results;
    }

    private static String validate(SrmResolveRequestAction.Request req) {
        if (String.isBlank(req.idempotencyKey) || req.idempotencyKey.length() > MAX_KEY) {
            return 'idempotencyKey is required (max ' + MAX_KEY + ' characters).';
        }
        Integer length = req.resolution == null ? 0 : req.resolution.trim().length();
        if (length < MIN_RESOLUTION || length > MAX_RESOLUTION) {
            return 'resolution must be between ' + MIN_RESOLUTION + ' and ' + MAX_RESOLUTION + ' characters.';
        }
        return null;
    }

    private static void reject(SrmResolveRequestAction.Result res, String code, String message) {
        res.success = false;
        res.code = code;
        res.message = message;
    }

    private static void writeAudit(
        List<SrmResolveRequestAction.Request> requests,
        List<SrmResolveRequestAction.Result> results,
        Set<Integer> skip
    ) {
        List<Hal_Action_Audit__c> audits = new List<Hal_Action_Audit__c>();
        List<Integer> indexes = new List<Integer>();
        for (Integer i = 0; i < requests.size(); i++) {
            if (skip.contains(i)) {
                continue;
            }
            SrmResolveRequestAction.Request req = requests[i];
            String outcome = results[i].success ? 'Succeeded' : (results[i].code == 'FAILED' ? 'Failed' : 'Rejected');
            indexes.add(i);
            audits.add(new Hal_Action_Audit__c(
                Action__c = auditAction,
                Target_Record_Id__c = req.requestId,
                Idempotency_Key__c = req.idempotencyKey,
                Channel__c = String.isBlank(req.channel) ? 'unknown' : req.channel.left(40),
                Approved_By__c = (String.isBlank(req.approvedBy) ? UserInfo.getUserName() : req.approvedBy).left(120),
                Proposal_Id__c = req.proposalId?.left(64),
                Outcome__c = outcome,
                Request_JSON__c = JSON.serialize(new Map<String, Object>{ 'resolutionLength' => req.resolution == null ? 0 : req.resolution.length() }),
                Result_JSON__c = JSON.serialize(new Map<String, Object>{ 'code' => results[i].code, 'message' => results[i].message })
            ));
        }
        List<Database.SaveResult> saves = Database.insert(audits, true, AccessLevel.SYSTEM_MODE);
        for (Integer k = 0; k < saves.size(); k++) {
            results[indexes[k]].auditId = saves[k].getId();
        }
    }
}
