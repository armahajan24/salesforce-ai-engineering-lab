/** Probe the Salesforce Models API (Einstein Trust Layer) for Claude models, as the integration user. */
import { SfCliAuthProvider } from '../src/salesforce/auth.js';

const s = await new SfCliAuthProvider(process.env.HAL_SF_ORG ?? 'HalIntegration').getSession();
const models = process.argv.slice(2).length
  ? process.argv.slice(2)
  : ['sfdc_ai__DefaultBedrockAnthropicClaude45Haiku', 'sfdc_ai__DefaultBedrockAnthropicClaude4Sonnet', 'sfdc_ai__DefaultGPT41Mini'];
for (const model of models) {
  const t0 = Date.now();
  const res = await fetch(`https://api.salesforce.com/einstein/platform/v1/models/${model}/chat-generations`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${s.accessToken}`,
      'Content-Type': 'application/json',
      'x-sfdc-app-context': 'EinsteinGPT',
      'x-client-feature-id': 'ai-platform-models-connected-app',
    },
    body: JSON.stringify({ messages: [{ role: 'user', content: 'Reply with exactly: pong' }] }),
  });
  const text = await res.text();
  console.log(`${model}: HTTP ${res.status} in ${Date.now() - t0} ms -> ${process.env.FULL ? text : text.slice(0, 400)}`);
}
