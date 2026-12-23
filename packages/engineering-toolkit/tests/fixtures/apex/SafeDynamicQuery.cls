public inherited sharing class SafeDynamicQuery {
    public static List<Account> findByName(String name) {
        String safe = String.escapeSingleQuotes(name);
        String q = 'SELECT Id FROM Account WHERE Name = \'' + safe + '\' WITH USER_MODE';
        return Database.query(q, AccessLevel.USER_MODE);
    }
}
