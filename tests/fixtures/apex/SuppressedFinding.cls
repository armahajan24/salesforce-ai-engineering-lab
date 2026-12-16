public with sharing class SuppressedFinding {
    public static void legacy(List<Account> rows) {
        for (Account a : rows) {
            // sfai-ignore dml-in-loop, dml-missing-user-mode -- legacy path, max 5 rows, tracked in backlog
            update a;
        }
    }
}
