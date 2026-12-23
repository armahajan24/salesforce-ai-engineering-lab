/**
 * DELIBERATELY DEFECTIVE sample (validation only, never deployed for real).
 * Compiles cleanly, which is the point: the compiler does not catch governor-limit
 * defects. The 200-record bulk test in TkContactRollupServiceTest makes it fail at runtime.
 */
public class TkContactRollupService {
    public static void stampContactCounts(List<Account> accounts) {
        for (Account acc : accounts) {
            Integer n = [SELECT COUNT() FROM Contact WHERE AccountId = :acc.Id];
            acc.Description = 'TK contacts: ' + n;
            update acc;
        }
    }
}
