// Headless AI Lab - synthetic Knowledge articles (fictional policies). Idempotent: skips existing UrlNames.
Map<String, List<String>> articles = new Map<String, List<String>>{
    'hal-duplicate-charge-refunds' => new List<String>{ 'Refunds for duplicate charges', 'If a customer is charged twice for the same invoice, refund the duplicate charge within 5 business days to the original payment method. Refunds above 10,000 USD need Finance approval. Always reference the invoice number in the case.' },
    'hal-account-lockout' => new List<String>{ 'Unlocking an account after failed sign-ins', 'Accounts lock after 3 failed sign-in attempts. Support can unlock after verifying the user via a callback to the phone number on file. Never send a temporary password by email. Locks clear automatically after 30 minutes.' },
    'hal-lost-mfa-device' => new List<String>{ 'Lost multi-factor authentication device', 'If a user loses their MFA device, verify identity with their manager, revoke the old device, and issue a one-time enrolment code valid for 24 hours. The user must re-enrol before the code expires.' },
    'hal-shipping-delays' => new List<String>{ 'Shipments with no tracking update', 'If tracking has not updated for 5 or more business days, open a carrier trace. Offer a free replacement shipment after 10 business days without an update. Expedited shipping is reimbursed when we caused the delay.' },
    'hal-damaged-goods' => new List<String>{ 'Items damaged in transit', 'Ask for photos of the damage and the packaging within 14 days of delivery. Ship replacements for damaged units immediately; the customer does not need to return damaged items worth less than 200 USD.' },
    'hal-cancellation-notice' => new List<String>{ 'Cancellation and downgrade notice periods', 'Subscriptions can be cancelled or downgraded with 30 days notice before the renewal date. Early termination of annual contracts carries a fee of 25 percent of the remaining contract value. Data exports are available for 60 days after cancellation.' }
};
Set<String> existing = new Set<String>();
for (Knowledge__kav k : [SELECT UrlName FROM Knowledge__kav WHERE UrlName IN :articles.keySet()]) { existing.add(k.UrlName); }
List<Knowledge__kav> toInsert = new List<Knowledge__kav>();
for (String url : articles.keySet()) {
    if (!existing.contains(url)) {
        toInsert.add(new Knowledge__kav(UrlName = url, Title = articles.get(url)[0], Summary = articles.get(url)[1], Language = 'en_US'));
    }
}
insert toInsert;
for (Knowledge__kav k : [SELECT KnowledgeArticleId FROM Knowledge__kav WHERE Id IN :toInsert]) {
    KbManagement.PublishingService.publishArticle(k.KnowledgeArticleId, true);
}
System.debug('HAL_KB inserted=' + toInsert.size() + ' existing=' + existing.size());
