/**
 * Async wrapper so triggers can request callouts.
 */
public with sharing class OutboundNotificationQueueable implements Queueable, Database.AllowsCallouts {
    private final List<Id> recordIds;
    private final String eventType;

    /**
     * @param recordIds records to notify about (max 100 per job to stay under callout limits)
     * @param eventType event code
     */
    public OutboundNotificationQueueable(List<Id> recordIds, String eventType) {
        this.recordIds = recordIds;
        this.eventType = eventType;
    }

    /** Sends the notifications. */
    public void execute(QueueableContext ctx) {
        OpsNotificationService.send(recordIds, eventType);
    }
}
