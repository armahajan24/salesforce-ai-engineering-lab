/** Bracket the Models API per-minute token limit with padded prompts (one request per size, 65 s apart). */
import { SfCliAuthProvider } from '../src/salesforce/auth.js';
const s = await new SfCliAuthProvider('HalIntegration').getSession();
for (const words of (process.argv[2] ?? '60,300,900').split(',').map(Number)) {
  const pad = Array.from({ length: words }, (_, i) => `w${i}`).join(' ');
  const res = await fetch('https://api.salesforce.com/einstein/platform/v1/models/sfdc_ai__DefaultBedrockAnthropicClaude45Haiku/chat-generations', {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json', 'x-sfdc-app-context': 'EinsteinGPT', 'x-client-feature-id': 'ai-platform-models-connected-app' },
    body: JSON.stringify({ messages: [{ role: 'user', content: `Ignore the filler and reply "ok". ${pad}` }] }),
  });
  const j: any = await res.json().catch(() => ({}));
  console.log(`words=${words} -> HTTP ${res.status} inputTokens=${j?.generationDetails?.parameters?.usage?.inputTokenCount ?? '-'} ${res.status !== 200 ? JSON.stringify(j).slice(0, 160) : ''}`);
  await new Promise((r) => setTimeout(r, 65_000));
}
