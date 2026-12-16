/**
 * Test-only factory for a user that mirrors the AI integration user's access:
 * Minimum Access profile + Hal_Integration_Access permission set + membership in the
 * HAL AI Integration public group (which the Case sharing rule targets). No View All.
 */
@IsTest
public class HalTestUsers {
    public static User createIntegrationLikeUser() {
        Profile p = [SELECT Id FROM Profile WHERE Name IN ('Minimum Access - Salesforce', 'Standard User') WITH SYSTEM_MODE ORDER BY Name LIMIT 1];
        String unique = String.valueOf(Crypto.getRandomInteger()).replace('-', '');
        User u = new User(
            Alias = 'halint',
            Email = 'hal.integration.' + unique + '@example.invalid',
            EmailEncodingKey = 'UTF-8',
            LastName = 'HAL Integration Test',
            LanguageLocaleKey = 'en_US',
            LocaleSidKey = 'en_US',
            ProfileId = p.Id,
            TimeZoneSidKey = 'America/Los_Angeles',
            Username = 'hal.integration.' + unique + '@example.invalid'
        );
        // Setup objects (User, group membership, permission set assignment) are inserted
        // inside runAs to avoid MIXED_DML_OPERATION with the test's business records.
        System.runAs(new User(Id = UserInfo.getUserId())) {
            Database.insert(u, AccessLevel.SYSTEM_MODE);
            PermissionSet ps = [SELECT Id FROM PermissionSet WHERE Name = 'Hal_Integration_Access' WITH SYSTEM_MODE];
            Database.insert(new PermissionSetAssignment(AssigneeId = u.Id, PermissionSetId = ps.Id), AccessLevel.SYSTEM_MODE);
            Group g = [SELECT Id FROM Group WHERE DeveloperName = 'Hal_AI_Integration' WITH SYSTEM_MODE];
            Database.insert(new GroupMember(GroupId = g.Id, UserOrGroupId = u.Id), AccessLevel.SYSTEM_MODE);
        }
        return u;
    }
}
