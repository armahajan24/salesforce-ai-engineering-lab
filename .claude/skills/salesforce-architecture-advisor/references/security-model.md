# Security model checklist

Cover each line or say why it does not apply.

- **Object and field access** through permission sets (not profiles). Name the permission set and the exact fields made read-only or editable.
- **Who may change sensitive fields.** If a business rule says a role must not change a field, enforce it with field-level security plus, if needed, a validation rule using `$Permission.<CustomPermission>`. A UI-only restriction is not enforcement.
- **Record access**: org-wide defaults, sharing rules, manager visibility. Reporting needs read access to the records reported on.
- **Apex**: `with sharing` by default; `inherited sharing` for selectors; justify every `without sharing`. Use `WITH USER_MODE` or `AccessLevel.USER_MODE` for user-facing queries and DML.
- **Automation context**: record-triggered flows run in system context; say whether that is acceptable.
- **Integration**: Named Credential + External Credential, a dedicated integration user with minimum permissions, no secrets in code or custom metadata.
- **Audit**: field history tracking or an audit object for decisions that must be explained later.
