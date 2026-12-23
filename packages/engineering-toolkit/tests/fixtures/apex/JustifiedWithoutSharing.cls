// Justification: the guest-user registration handler must create the Contact
// before the user exists, so it requires system context. Reviewed and kept minimal.
public without sharing class JustifiedWithoutSharing {
    public static void register(Contact c) {
        insert as system c;
    }
}
