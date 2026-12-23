/**
 * Calculates the discount percentage for a TF order.
 * See REQUIREMENTS.md, section R1.
 */
public with sharing class TfDiscountService {
    public class DiscountException extends Exception {}

    public static final Decimal BULK_THRESHOLD = 1000;
    public static final Decimal BULK_BONUS_PCT = 5;
    public static final Decimal MAX_DISCOUNT_PCT = 15;

    private static final Map<String, Decimal> TIER_PCT = new Map<String, Decimal>{
        'BRONZE' => 0,
        'SILVER' => 5,
        'GOLD' => 10
    };

    public static Decimal calculateDiscountPct(Decimal amount, String tier) {
        if (amount == null || amount < 0) {
            throw new DiscountException('Amount must be zero or positive');
        }
        String normalizedTier = tier.trim().toUpperCase();
        if (!TIER_PCT.containsKey(normalizedTier)) {
            throw new DiscountException('Unknown customer tier: ' + tier);
        }
        Decimal pct = TIER_PCT.get(normalizedTier);
        if (amount > BULK_THRESHOLD) {
            pct += BULK_BONUS_PCT;
        }
        return Math.min(pct, MAX_DISCOUNT_PCT);
    }
}
