@isTest
private class TkContactSearchControllerTest {
    @isTest
    static void findsByPrefix() {
        insert new Contact(LastName = 'Tkrefsearch');
        Assert.areEqual(1, TkContactSearchController.search('tkref').size(), 'prefix');
        Assert.areEqual(0, TkContactSearchController.search(null).size(), 'null');
    }
}
