/**
 * Reads response windows from SLA_Policy__mdt.
 */
public with sharing class SlaPolicyService {
    private static Map<String, Integer> cache;

    /**
     * @param tier account tier
     * @param priority case priority
     * @return response window in minutes, or null when no policy matches
     */
    public static Integer getResponseMinutes(String tier, String priority) {
        if (cache == null) {
            cache = new Map<String, Integer>();
            for (SLA_Policy__mdt p : SLA_Policy__mdt.getAll().values()) {
                cache.put(p.Tier__c + '|' + p.Priority__c, p.Response_Minutes__c?.intValue());
            }
        }
        return cache.get(tier + '|' + priority);
    }
}
