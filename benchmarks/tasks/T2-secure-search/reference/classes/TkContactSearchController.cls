public with sharing class TkContactSearchController {
    @AuraEnabled(cacheable=true)
    public static List<Contact> search(String term) {
        if (String.isBlank(term)) {
            return new List<Contact>();
        }
        String pattern = term.trim() + '%';
        return [
            SELECT Id, FirstName, LastName, Email
            FROM Contact
            WHERE LastName LIKE :pattern
            WITH USER_MODE
            ORDER BY LastName ASC
            LIMIT 50
        ];
    }
}
