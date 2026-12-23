public without sharing class SharingVariants { // expect: without-sharing-unjustified
    public static Integer countAll() {
        return [SELECT COUNT() FROM Account WITH SYSTEM_MODE];
    }
}
