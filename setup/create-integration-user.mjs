// Creates (idempotently) the least-privilege AI integration user in the LAB org and logs it
// into the sf CLI with the JWT bearer flow. No password ever exists for this user.
//   license/profile : Salesforce Integration / "Minimum Access - API Only Integrations"
//   PSL             : Salesforce API Integration, Einstein Prompt Templates
//   permission sets : Hal_Integration_Access (also the ECA pre-authorization), Prompt Template User
//   public group    : Hal_AI_Integration (target of the Case sharing rule)
// Usage: node setup/create-integration-user.mjs [adminAlias=LinkedinOrg] [integrationAlias=HalIntegration]
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

const ADMIN = process.argv[2] ?? process.env.HAL_ADMIN_ORG ?? 'LinkedinOrg';
const ALIAS = process.argv[3] ?? 'HalIntegration';

// On Windows `sf` is a .cmd shim that needs a shell; Node then joins args with spaces, so
// every argument must be quoted for cmd.exe ourselves (SOQL contains spaces and quotes).
const isWin = process.platform === 'win32';
const winQuote = (a) => (/^[A-Za-z0-9_./:=@-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
function sf(args, { allowFail = false } = {}) {
  try {
    const finalArgs = [...args, '--json'].map((a) => (isWin ? winQuote(a) : a));
    const out = execFileSync('sf', finalArgs, { shell: isWin, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 20e6 });
    return JSON.parse(out);
  } catch (e) {
    const parsed = (() => { try { return JSON.parse(e.stdout); } catch { return { message: String(e.stdout || e.message).slice(0, 400) }; } })();
    if (allowFail) return parsed;
    throw new Error(`sf ${args.slice(0, 3).join(' ')} failed: ${parsed.name ?? ''} ${parsed.message ?? ''}`);
  }
}
const quote = (v) => v.replace(/'/g, "\\'");
const query = (soql, org = ADMIN) => sf(['data', 'query', '--target-org', org, '--query', soql]).result.records;
const one = (soql) => query(soql)[0];
const create = (sobject, values) =>
  sf(['data', 'create', 'record', '--target-org', ADMIN, '--sobject', sobject, '--values', Object.entries(values).map(([k, v]) => `${k}='${quote(v)}'`).join(' ')]).result.id;

const display = sf(['org', 'display', '--target-org', ADMIN]).result;
const adminUser = sf(['org', 'display', 'user', '--target-org', ADMIN]).result;
const adminEmail = one(`SELECT Email FROM User WHERE Id='${adminUser.id}'`).Email;
const username = `hal.ai.integration.${display.id.toLowerCase()}@example.com`;

let user = one(`SELECT Id, IsActive FROM User WHERE Username='${username}'`);
if (!user) {
  const profile = one("SELECT Id FROM Profile WHERE Name='Minimum Access - API Only Integrations'");
  const id = create('User', {
    Username: username, LastName: 'HAL AI Integration', FirstName: 'Lab', Alias: 'halai', Email: adminEmail, ProfileId: profile.Id,
    TimeZoneSidKey: 'America/Los_Angeles', LocaleSidKey: 'en_US', EmailEncodingKey: 'UTF-8', LanguageLocaleKey: 'en_US',
  });
  user = { Id: id };
  console.log('created integration user');
} else {
  console.log('integration user exists');
}

// Licenses and permission sets. Prompt Templates is needed for Prompt Builder generations over REST
// (without it: 403 FUNCTIONALITY_NOT_ENABLED, experiment log F13).
for (const name of ['SalesforceAPIIntegrationPsl', 'EinsteinGPTPromptTemplatesPsl']) {
  const psl = one(`SELECT Id FROM PermissionSetLicense WHERE DeveloperName='${name}'`);
  if (!one(`SELECT Id FROM PermissionSetLicenseAssign WHERE AssigneeId='${user.Id}' AND PermissionSetLicenseId='${psl.Id}'`)) {
    create('PermissionSetLicenseAssign', { AssigneeId: user.Id, PermissionSetLicenseId: psl.Id });
  }
}
for (const name of ['Hal_Integration_Access', 'EinsteinGPTPromptTemplateUser']) {
  const ps = one(`SELECT Id FROM PermissionSet WHERE Name='${name}'`);
  if (!one(`SELECT Id FROM PermissionSetAssignment WHERE AssigneeId='${user.Id}' AND PermissionSetId='${ps.Id}'`)) {
    create('PermissionSetAssignment', { AssigneeId: user.Id, PermissionSetId: ps.Id });
  }
}
const ps = one("SELECT Id FROM PermissionSet WHERE Name='Hal_Integration_Access'");
const group = one("SELECT Id FROM Group WHERE DeveloperName='Hal_AI_Integration'");
if (!one(`SELECT Id FROM GroupMember WHERE GroupId='${group.Id}' AND UserOrGroupId='${user.Id}'`)) {
  create('GroupMember', { GroupId: group.Id, UserOrGroupId: user.Id });
}
console.log('license, permission set and group membership in place');

// Pre-authorize the External Client App for holders of Hal_Integration_Access.
const eca = one("SELECT Id FROM ExternalClientApplication WHERE DeveloperName='Hal_Headless_Lab'");
const preauth = sf(['data', 'query', '--target-org', ADMIN, '--query', `SELECT Id FROM SetupEntityAccess WHERE ParentId='${ps.Id}' AND SetupEntityId='${eca.Id}'`], { allowFail: true });
if (!preauth.result?.records?.length) {
  const r = sf(['data', 'create', 'record', '--target-org', ADMIN, '--sobject', 'SetupEntityAccess', '--values', `ParentId='${ps.Id}' SetupEntityId='${eca.Id}'`], { allowFail: true });
  console.log(r.result?.id ? 'ECA pre-authorized via permission set' : `ECA pre-authorization via API failed: ${r.name ?? ''} ${r.message ?? ''}`);
} else {
  console.log('ECA already pre-authorized');
}

// Consumer key: read from the ECA's global OAuth settings via a metadata retrieve.
const consumerKey = process.env.HAL_ECA_CONSUMER_KEY ?? readConsumerKey();
if (!consumerKey) {
  console.log('No consumer key found; skipping JWT login.');
  process.exit(1);
}
const login = sf(
  ['org', 'login', 'jwt', '--username', username, '--client-id', consumerKey, '--jwt-key-file', 'certs/hal-jwt.key', '--instance-url', display.instanceUrl, '--alias', ALIAS],
  { allowFail: true },
);
console.log(login.result?.username ? `JWT login OK as alias ${ALIAS}` : `JWT login failed: ${login.name ?? ''} ${login.message ?? ''}`);

function readConsumerKey() {
  const dir = 'evals/raw/eca-retrieve';
  sf(['project', 'retrieve', 'start', '--target-org', ADMIN, '--metadata', 'ExtlClntAppGlobalOauthSettings:Hal_Headless_Lab_glbloauth', '--output-dir', dir], { allowFail: true });
  const file = `${dir}/extlClntAppGlobalOauthSets/Hal_Headless_Lab_glbloauth.ecaGlblOauth-meta.xml`;
  if (!existsSync(file)) return undefined;
  const key = /<consumerKey>([^<]+)<\/consumerKey>/.exec(readFileSync(file, 'utf8'))?.[1];
  writeFileSync(file, '(deleted after reading the consumer key)\n');
  return key;
}
