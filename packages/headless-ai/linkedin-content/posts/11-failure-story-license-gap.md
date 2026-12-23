# Post 11 (failure story): the license gap my unit tests could not see

Evidence: `docs/ai-experiment-log.md` (F10), `evals/results/live-checks.md`, `force-app/main/default/classes/HalEscalationTaskAction.cls`, `force-app/main/default/flows/Hal_Escalate_Case.flow-meta.xml`

---

My Apex tests were green. Then the first live run failed 4 of 18 checks.

The cause: the AI integration user has the Salesforce Integration license. That license has no access to Tasks. My unit tests ran as a stand-in user with a full Salesforce license. They could never see the gap.

Three things broke at once:

1. Closing a case. A user-mode query on Task threw "Variable does not exist: tmpVar1". Not a word about permissions.
2. Escalating a case. The Flow updated the case, then failed to create its review task. The task step had a handled fault path. So the case update had already committed. Status Escalated, Priority High, no task. A partial write.
3. Reading a case. One unreadable field made the case look "not found".

The fixes:
- Count open tasks in system mode, but only for cases the user can already see in user mode.
- A small Apex action creates the task: authorize in user mode, insert one fixed task in system mode.
- No fault connectors on Flow write steps, so a failure rolls back everything.
- Surface permission errors instead of calling them "not found".

After the fixes: 18 of 18.

Two lessons. Test with the real license, not a look-alike. And in a Flow, a handled fault is a commit.

#Salesforce #Apex #LessonsLearned
