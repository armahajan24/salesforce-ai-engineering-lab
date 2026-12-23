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

    public static List<Contact> bindsDoNotHelpHere(String email) {
        String q = 'SELECT Id FROM Contact WHERE Email = \'' + email + '\'';
        return Database.queryWithBinds(q, new Map<String, Object>(), AccessLevel.USER_MODE); // expect: soql-injection
    }

    public static List<Contact> safeWithBinds(String email) {
        String soql = 'SELECT Id FROM Contact';
        soql += ' WHERE Email = :email' + ' LIMIT 10';
        return Database.queryWithBinds(soql, new Map<String, Object>{ 'email' => email }, AccessLevel.USER_MODE);
    }

    public static List<Contact> userModeDoesNotHelpEither(String email) {
        String q = 'SELECT Id FROM Contact WHERE Email = \'' + email + '\'';
        return Database.query(q, AccessLevel.USER_MODE); // expect: soql-injection
    }
}
