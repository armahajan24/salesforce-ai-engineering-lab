/** Call a Prompt Builder template over REST: npx tsx scripts/prompt-builder-probe.ts <alias> */
import { SfCliAuthProvider } from '../src/salesforce/auth.js';
const alias = process.argv[2] ?? 'HalIntegration';
const s = await new SfCliAuthProvider(alias).getSession();
const t0 = Date.now();
const res = await fetch(`${s.instanceUrl}/services/data/v66.0/einstein/prompt-templates/Hal_Classify_Case/generations`, {
  method: 'POST',
  headers: { Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    isPreview: false,
    inputParams: { valueMap: { 'Input:Subject': { value: 'Charged twice' }, 'Input:Description': { value: 'We were billed twice for March, please refund one payment.' } } },
    additionalConfig: { applicationName: 'PromptTemplateGenerationsInvocable' },
  }),
});
const text = await res.text();
console.log(`${alias}: HTTP ${res.status} in ${Date.now() - t0} ms`);
try {
  const j = JSON.parse(text);
  console.log(JSON.stringify({ text: j.generations?.[0]?.text, params: j.generations?.[0]?.parameters, prompt: (j.prompt ?? '').slice(0, 120), errors: j.errors ?? j[0] }, null, 1).slice(0, 1200));
} catch {
  console.log(text.slice(0, 600));
}
