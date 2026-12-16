public with sharing class InjectionController {
    @AuraEnabled(cacheable=true)
    public static List<Account> findByName(String name) {
        String q = 'SELECT Id, Name FROM Account WHERE Name = \'' + name + '\'';
        return Database.query(q); // expect: soql-injection, soql-missing-user-mode
    }

    @AuraEnabled(cacheable=true)
    public static List<Contact> findByEmail(String email) {
        return Database.query('SELECT Id FROM Contact WHERE Email = \'' + email + '\'', AccessLevel.USER_MODE); // expect: soql-injection
    }
}
