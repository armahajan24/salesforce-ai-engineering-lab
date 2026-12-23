/** Test-only users that have exactly one of the shipped permission sets, or none. */
@IsTest
public class SrmTestUsers {
    public static User create(String permissionSetName) {
        String unique = String.valueOf(Crypto.getRandomLong()).replace('-', '');
        User u = new User(
            Alias = 'srmtest',
            Email = 'srm.' + unique + '@example.invalid',
            EmailEncodingKey = 'UTF-8',
            LanguageLocaleKey = 'en_US',
            LastName = 'SRM Test',
            LocaleSidKey = 'en_US',
            ProfileId = [SELECT Id FROM Profile WHERE Name = 'Minimum Access - Salesforce' WITH SYSTEM_MODE].Id,
            TimeZoneSidKey = 'America/Los_Angeles',
            Username = 'srm.' + unique + '@example.invalid'
        );
        // Setup objects are inserted in their own context to avoid MIXED_DML_OPERATION.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            insert as system u;
            if (permissionSetName != null) {
                PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = :permissionSetName WITH SYSTEM_MODE];
                insert as system new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id);
            }
        }
        return u;
    }
}
