/**
 * Base class for all trigger handlers. One trigger per object calls run().
 * A handler can be switched off per object with Trigger_Setting__mdt.Is_Active__c.
 */
public virtual inherited sharing class TriggerHandler {
    private static Set<String> bypassed = new Set<String>();

    /** Dispatches to the context method that matches the running trigger. */
    public void run() {
        if (!isActive()) {
            return;
        }
        switch on Trigger.operationType {
            when BEFORE_INSERT { beforeInsert(); }
            when BEFORE_UPDATE { beforeUpdate(); }
            when AFTER_INSERT { afterInsert(); }
            when AFTER_UPDATE { afterUpdate(); }
            when else { }
        }
    }

    /** Skips this handler for the rest of the transaction. */
    public static void bypass(String handlerName) {
        bypassed.add(handlerName);
    }

    /** Re-enables a bypassed handler. */
    public static void clearBypass(String handlerName) {
        bypassed.remove(handlerName);
    }

    protected virtual String objectName() {
        return '';
    }

    @TestVisible
    private Boolean isActive() {
        String handlerName = String.valueOf(this).substringBefore(':');
        if (bypassed.contains(handlerName)) {
            return false;
        }
        Trigger_Setting__mdt setting = Trigger_Setting__mdt.getInstance(objectName());
        return setting == null || setting.Is_Active__c;
    }

    protected virtual void beforeInsert() {}
    protected virtual void beforeUpdate() {}
    protected virtual void afterInsert() {}
    protected virtual void afterUpdate() {}
}
