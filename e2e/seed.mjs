// Creates (or removes with --clean) three synthetic TF orders for the E2E page.
// Every record is tagged TF_Synthetic__c = true and named TF-E2E-*.
import { sfJson, TARGET_ORG } from '../framework/lib/util.mjs';
import '../framework/lib/org.mjs';

if (process.argv.includes('--clean')) {
  const j = sfJson(['data', 'query', '--query', "SELECT Id FROM TF_Order__c WHERE TF_Synthetic__c = true AND Name LIKE 'TF-E2E-%'", '--target-org', TARGET_ORG]);
  for (const r of j.result.records) sfJson(['data', 'delete', 'record', '--sobject', 'TF_Order__c', '--record-id', r.Id, '--target-org', TARGET_ORG]);
  console.log(`deleted ${j.result.records.length}`);
} else {
  for (const [name, amount, tier] of [['TF-E2E-1', 500, 'Bronze'], ['TF-E2E-2', 1500, 'Silver'], ['TF-E2E-3', 2500, 'Gold']]) {
    const j = sfJson(['data', 'create', 'record', '--sobject', 'TF_Order__c', '--values', `Name=${name} Amount__c=${amount} Customer_Tier__c=${tier} TF_Synthetic__c=true`, '--target-org', TARGET_ORG]);
    console.log(name, j.status === 0 ? j.result.id : j.message);
  }
}
