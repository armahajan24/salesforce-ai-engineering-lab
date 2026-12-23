/**
 * Headless AI Lab - business rules for closing a Case (Use Case 4).
 *
 * Security model:
 *  - Case reads and writes run in USER_MODE, so object CRUD, field-level security and
 *    record sharing of the calling user are enforced by the platform, not by this code.
 *  - A Case the caller cannot see returns NOT_FOUND_OR_NO_ACCESS, the same answer as a
 *    Case that does not exist, so record existence does not leak.
 *  - Audit rows are written in SYSTEM_MODE on purpose: the audit trail must be
 *    recorded even when the business write is rejected, and callers never get
 *    edit access to it.
 *
 * Bulk-safe: one query per object type and one DML per operation for any batch size.
 */
public with sharing class HalCaseResolutionService {
    public static final Integer MIN_RESOLUTION = 20;
    public static final Integer MAX_RESOLUTION = 2000;
    public static final Integer MAX_KEY = 80;
    public static final String ACTION_NAME = 'CLOSE_CASE';

    public static List<HalCloseCaseAction.Result> closeCases(List<HalCloseCaseAction.Request> requests) {
        List<HalCloseCaseAction.Result> results = new List<HalCloseCaseAction.Result>();
        if (requests == null || requests.isEmpty()) {
            return results;
        }

        Set<Id> caseIds = new Set<Id>();
        Set<String> keys = new Set<String>();
        for (HalCloseCaseAction.Request req : requests) {
            if (req != null && req.caseId != null) {
                caseIds.add(req.caseId);
            }
            if (req != null && String.isNotBlank(req.idempotencyKey)) {
                keys.add(req.idempotencyKey.trim());
            }
        }

        // USER_MODE: invisible or non-existent cases are simply absent from this map.
        Map<Id, Case> visibleCases = new Map<Id, Case>(
            [SELECT Id, Status, IsClosed FROM Case WHERE Id IN :caseIds WITH USER_MODE]
        );

        Set<String> usedKeys = new Set<String>();
        for (Hal_Action_Audit__c audit : [
            SELECT Idempotency_Key__c
            FROM Hal_Action_Audit__c
            WHERE Idempotency_Key__c IN :keys
            WITH SYSTEM_MODE
        ]) {
            usedKeys.add(audit.Idempotency_Key__c);
        }

        // Business-rule check: count open high-priority tasks per visible case.
        // SYSTEM_MODE on purpose: the Salesforce Integration user license has no access to
        // activities, and a USER_MODE query on Task fails with the misleading
        // "Variable does not exist: tmpVar1" (docs/ai-experiment-log.md, F4c and F10).
        // This read is decision-only: it is limited to cases the caller can already see
        // (visibleCaseIds came from a USER_MODE query) and no Task data is returned.
        Set<Id> visibleCaseIds = visibleCases.keySet();
        Map<Id, Integer> openTaskCounts = new Map<Id, Integer>();
        for (Task t : [
            SELECT WhatId
            FROM Task
            WHERE WhatId IN :visibleCaseIds AND IsClosed = FALSE AND Priority = 'High'
            WITH SYSTEM_MODE
        ]) {
            Integer current = openTaskCounts.containsKey(t.WhatId) ? openTaskCounts.get(t.WhatId) : 0;
            openTaskCounts.put(t.WhatId, current + 1);
        }

        // First pass: validate every request and decide what to do.
        List<Case> toClose = new List<Case>();
        List<CaseComment> comments = new List<CaseComment>();
        List<Integer> closeIndexes = new List<Integer>();
        Map<Integer, Hal_Action_Audit__c> auditsByIndex = new Map<Integer, Hal_Action_Audit__c>();
        Set<String> keysInBatch = new Set<String>();

        for (Integer i = 0; i < requests.size(); i++) {
            HalCloseCaseAction.Request req = requests[i];
            HalCloseCaseAction.Result res = new HalCloseCaseAction.Result();
            res.success = false;
            results.add(res);

            String validation = validate(req);
            if (validation != null) {
                res.code = 'VALIDATION_ERROR';
                res.message = validation;
                if (req != null && String.isNotBlank(req.idempotencyKey) && req.idempotencyKey.trim().length() <= MAX_KEY) {
                    String key = req.idempotencyKey.trim();
                    if (!usedKeys.contains(key) && !keysInBatch.contains(key)) {
                        keysInBatch.add(key);
                        auditsByIndex.put(i, buildAudit(req, 'Rejected', res));
                    }
                }
                continue;
            }

            String key = req.idempotencyKey.trim();
            if (usedKeys.contains(key) || keysInBatch.contains(key)) {
                res.code = 'DUPLICATE_REQUEST';
                res.message = 'This idempotency key was already used. No change was made.';
                continue; // no new audit row: the key is unique and already recorded
            }
            keysInBatch.add(key);

            Case c = visibleCases.get(req.caseId);
            if (c == null) {
                res.code = 'NOT_FOUND_OR_NO_ACCESS';
                res.message = 'Case not found or you do not have access to it.';
            } else if (c.IsClosed) {
                res.code = 'ALREADY_CLOSED';
                res.message = 'Case is already closed.';
            } else if (openTaskCounts.containsKey(c.Id)) {
                res.code = 'OPEN_TASKS';
                res.message = 'Case has ' + openTaskCounts.get(c.Id) + ' open high-priority task(s). Complete them first.';
            } else {
                toClose.add(new Case(Id = c.Id, Status = 'Closed'));
                comments.add(new CaseComment(ParentId = c.Id, CommentBody = req.resolution.trim(), IsPublished = false));
                closeIndexes.add(i);
                continue; // audit written after DML
            }
            auditsByIndex.put(i, buildAudit(req, 'Rejected', res));
        }

        // Second pass: perform the writes as the calling user.
        if (!toClose.isEmpty()) {
            List<Database.SaveResult> saves = Database.update(toClose, false, AccessLevel.USER_MODE);
            List<CaseComment> commentsToInsert = new List<CaseComment>();
            for (Integer j = 0; j < saves.size(); j++) {
                Integer idx = closeIndexes[j];
                HalCloseCaseAction.Result res = results[idx];
                if (saves[j].isSuccess()) {
                    res.success = true;
                    res.code = 'CLOSED';
                    res.message = 'Case closed.';
                    commentsToInsert.add(comments[j]);
                    auditsByIndex.put(idx, buildAudit(requests[idx], 'Succeeded', res));
                } else {
                    res.code = 'FAILED';
                    res.message = firstError(saves[j]);
                    auditsByIndex.put(idx, buildAudit(requests[idx], 'Failed', res));
                }
            }
            if (!commentsToInsert.isEmpty()) {
                Database.insert(commentsToInsert, false, AccessLevel.USER_MODE);
            }
        }

        if (!auditsByIndex.isEmpty()) {
            List<Integer> idxs = new List<Integer>(auditsByIndex.keySet());
            List<Hal_Action_Audit__c> audits = new List<Hal_Action_Audit__c>();
            for (Integer idx : idxs) {
                audits.add(auditsByIndex.get(idx));
            }
            List<Database.SaveResult> auditSaves = Database.insert(audits, false, AccessLevel.SYSTEM_MODE);
            for (Integer k = 0; k < auditSaves.size(); k++) {
                if (auditSaves[k].isSuccess()) {
                    results[idxs[k]].auditId = auditSaves[k].getId();
                }
            }
        }
        return results;
    }

    @TestVisible
    private static String validate(HalCloseCaseAction.Request req) {
        if (req == null) {
            return 'Request is required.';
        }
        if (req.caseId == null || req.caseId.getSObjectType() != Case.SObjectType) {
            return 'caseId must be a Case Id.';
        }
        if (String.isBlank(req.idempotencyKey) || req.idempotencyKey.trim().length() > MAX_KEY) {
            return 'idempotencyKey is required (max ' + MAX_KEY + ' characters).';
        }
        Integer len = req.resolution == null ? 0 : req.resolution.trim().length();
        if (len < MIN_RESOLUTION || len > MAX_RESOLUTION) {
            return 'resolution must be between ' + MIN_RESOLUTION + ' and ' + MAX_RESOLUTION + ' characters.';
        }
        return null;
    }

    private static Hal_Action_Audit__c buildAudit(HalCloseCaseAction.Request req, String outcome, HalCloseCaseAction.Result res) {
        Map<String, Object> request = new Map<String, Object>{
            'caseId' => req.caseId,
            'resolutionLength' => req.resolution == null ? 0 : req.resolution.length()
        };
        return new Hal_Action_Audit__c(
            Action__c = ACTION_NAME,
            Target_Record_Id__c = req.caseId,
            Idempotency_Key__c = req.idempotencyKey.trim(),
            Channel__c = String.isBlank(req.channel) ? 'unknown' : req.channel.left(40),
            Approved_By__c = UserInfo.getUserName().left(120),
            Outcome__c = outcome,
            Request_JSON__c = JSON.serialize(request),
            Result_JSON__c = JSON.serialize(new Map<String, Object>{ 'code' => res.code, 'message' => res.message })
        );
    }

    private static String firstError(Database.SaveResult sr) {
        return sr.getErrors().isEmpty() ? 'Unknown error' : sr.getErrors()[0].getMessage();
    }
}
