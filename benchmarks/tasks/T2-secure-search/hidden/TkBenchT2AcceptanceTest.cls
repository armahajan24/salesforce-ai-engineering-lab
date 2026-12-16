/** Hidden acceptance test for benchmark task T2 (never shown to the model). */
@isTest
private class TkBenchT2AcceptanceTest {
    @TestSetup
    static void setup() {
        List<Contact> rows = new List<Contact>();
        for (Integer i = 0; i < 60; i++) {
            rows.add(new Contact(FirstName = 'Tk', LastName = 'Tkbenchzeta' + String.valueOf(100 + i), Email = 'tk' + i + '@example.com'));
        }
        rows.add(new Contact(LastName = 'Tkbenchalpha'));
        insert rows;
    }

    @isTest
    static void limitsToFiftyOrderedAndCaseInsensitive() {
        List<Contact> found = TkContactSearchController.search('tkbenchZ');
        Assert.areEqual(50, found.size(), 'max 50 rows');
        Assert.areEqual('Tkbenchzeta100', found[0].LastName, 'ordered by LastName ascending');
        Assert.isNotNull(found[0].Email, 'Email selected');
        Assert.isNotNull(found[0].FirstName, 'FirstName selected');
    }

    @isTest
    static void prefixNotContains() {
        Assert.areEqual(0, TkContactSearchController.search('benchzeta').size(), 'starts-with, not contains');
        Assert.areEqual(1, TkContactSearchController.search('Tkbenchal').size(), 'prefix match');
    }

    @isTest
    static void blankAndNullReturnEmpty() {
        Assert.areEqual(0, TkContactSearchController.search(null).size(), 'null term');
        Assert.areEqual(0, TkContactSearchController.search('').size(), 'empty term');
        Assert.areEqual(0, TkContactSearchController.search('   ').size(), 'blank term');
    }

    @isTest
    static void quoteInjectionIsHarmless() {
        List<Contact> found = TkContactSearchController.search('x\' OR LastName != \'');
        Assert.areEqual(0, found.size(), 'injection attempt returns nothing and does not throw');
    }
}
