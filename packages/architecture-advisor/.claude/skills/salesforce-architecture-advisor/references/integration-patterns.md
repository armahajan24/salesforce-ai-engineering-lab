# Integration patterns (Salesforce integration pattern names)

| Pattern | Use when | Salesforce building blocks |
|---|---|---|
| Request and Reply | caller needs the answer now, low volume | synchronous callout from a user action, Named Credential, timeout handling |
| Fire and Forget | caller does not wait; delivery must survive failures | platform event published after commit, or Queueable + retry; idempotency key |
| Batch Data Synchronization | large periodic volumes | Batch Apex, Bulk API on the other side, change tracking field |
| Remote Call-In | external system calls Salesforce | REST resource or standard APIs, integration user |
| UI Update Based on Data Changes | UI must refresh on server changes | platform events / CDC + empApi in LWC |
| Data Virtualization | read external data without storing it | Salesforce Connect / external objects |

For every outbound integration, state: retry policy and backoff, maximum
outage tolerated, idempotency (what makes a resend safe), where failures are
logged, who gets alerted, and how a stuck record is retried by a human.
