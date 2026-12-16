# Testing and deployment

Testing strategy must name:

- Apex test classes (new and changed) with: positive, negative, bulk (200+ records), permission (`System.runAs` with the permission set), and callout-mock (`HttpCalloutMock`) cases.
- Flow tests (Flow test definitions or Apex tests that fire the flow) for every new or changed record-triggered flow.
- Regression: which existing tests must keep passing.
- Static analysis: `sf code-analyzer run` on changed Apex and Flows.

Deployment plan must give:

- Ordered metadata deployment (objects and fields, then permission sets, then Apex, then Flows activated last).
- Test level (`RunLocalTests` or `RunSpecifiedTests` with the class list).
- Pre-deployment: switches (custom metadata, custom permission) to keep new automation off until data is ready.
- Post-deployment: permission set assignments, scheduled job registration, data backfill.
- Rollback: deactivate flows / bypass handler via switch, then redeploy previous version.
