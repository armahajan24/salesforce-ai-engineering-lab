/**
 * Routes Case trigger events to CaseService. No business logic here.
 */
public with sharing class CaseTriggerHandler extends TriggerHandler {
    protected override String objectName() {
        return 'Case';
    }

    protected override void beforeInsert() {
        CaseService.applySlaDates((List<Case>) Trigger.new);
    }

    protected override void beforeUpdate() {
        CaseService.applySlaDates((List<Case>) Trigger.new);
        CaseService.markFirstResponse((List<Case>) Trigger.new, (Map<Id, Case>) Trigger.oldMap);
    }

    protected override void afterUpdate() {
        CaseService.notifyStatusChanges((List<Case>) Trigger.new, (Map<Id, Case>) Trigger.oldMap);
    }
}
