/** Data factory: no test methods, so nothing to assert. */
@IsTest
public with sharing class TestDataFactory {
    public static Account build(String name) {
        return new Account(Name = name);
    }
}
