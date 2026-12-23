# Service request management

The flagship app: an SFDX project with the prefix `Srm` / `SRM_`. It needs the audit object and AI group from
`packages/headless-ai/force-app`.

[Requirement](requirements/REQ-101-service-requests.md) · [Design](../docs/architecture/service-requests-design.md)

| Permission set | For |
|---|---|
| `SRM_Agent` | People who work on requests |
| `SRM_Integration` | The AI integration user. No create, delete or View All |
| `SRM_Demo_Data` | The admin who resets demo data |
