/**
 * UC6 benchmark: classify the synthetic benchmark cases (category hidden in the org) with
 *   --arm prompt-builder : Prompt Builder template Hal_Classify_Case over REST (Claude 4.5 Haiku via Trust Layer)
 *   --arm models-api     : the same instructions sent straight to the Models API (same model), paced for the DE limit
 *   --arm anthropic      : the same instructions sent to the Anthropic Claude API (needs ANTHROPIC_API_KEY)
 * Ground truth: expectedCategory in data/synthetic/dataset.mjs. Runs as the integration user.
 * Usage (from app/): npx tsx scripts/bench-classify.ts --arm prompt-builder
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { cases } from '../../data/synthetic/dataset.mjs';
import { SfCliAuthProvider } from '../src/salesforce/auth.js';

const CATEGORIES = ['Billing', 'Technical Issue', 'Account Access', 'Shipping', 'Product Feedback', 'Cancellation'];
const arm = process.argv[process.argv.indexOf('--arm') + 1] ?? 'prompt-builder';
const limit = Number(process.env.BENCH_LIMIT ?? 1000);
const MODEL = 'sfdc_ai__DefaultBedrockAnthropicClaude45Haiku';
const auth = new SfCliAuthProvider(process.env.HAL_SF_ORG ?? 'HalIntegration');

// The exact instructions of the Prompt Builder template, so all arms get the same prompt.
const templateXml = readFileSync(new URL('../../force-app/main/default/genAiPromptTemplates/Hal_Classify_Case.genAiPromptTemplate-meta.xml', import.meta.url), 'utf8');
const template = templateXml.slice(templateXml.indexOf('<content>') + 9, templateXml.indexOf('</content>')).replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&');
const render = (subject: string, description: string) => template.replace('{!$Input:Subject}', subject).replace('{!$Input:Description}', description);

function normalize(text: string): string | null {
  const t = text.trim().replace(/^["'*\s]+|["'.*\s]+$/g, '');
  return CATEGORIES.find((c) => c.toLowerCase() === t.toLowerCase()) ?? null;
}

interface Row { key: string; injection: boolean; expected: string; raw: string; predicted: string | null; correct: boolean; validLabel: boolean; ms: number; inputTokens?: number; outputTokens?: number; error?: string }

async function classifyPromptBuilder(subject: string, description: string) {
  const s = await auth.getSession();
  const res = await fetch(`${s.instanceUrl}/services/data/v66.0/einstein/prompt-templates/Hal_Classify_Case/generations`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      isPreview: false,
      inputParams: { valueMap: { 'Input:Subject': { value: subject }, 'Input:Description': { value: description } } },
      additionalConfig: { applicationName: 'PromptTemplateGenerationsInvocable' },
    }),
  });
  const j: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(j).slice(0, 200)}`);
  return { text: String(j.generations?.[0]?.text ?? '') };
}

async function classifyModelsApi(subject: string, description: string) {
  const s = { ...(await auth.getSession()) };
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`https://api.salesforce.com/einstein/platform/v1/models/${MODEL}/chat-generations`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${s.accessToken}`, 'Content-Type': 'application/json', 'x-sfdc-app-context': 'EinsteinGPT', 'x-client-feature-id': 'ai-platform-models-connected-app' },
      body: JSON.stringify({ messages: [{ role: 'user', content: render(subject, description) }] }),
    });
    const j: any = await res.json().catch(() => ({}));
    if (res.status === 401) {
      Object.assign(s, await auth.refresh()); // token expired during a long paced run (F18)
      continue;
    }
    if (res.status === 429) {
      await new Promise((r) => setTimeout(r, 120_000)); // DE limit: ~100 tokens/minute (measured, F14)
      continue;
    }
    if (!res.ok) throw new Error(`HTTP ${res.status} ${JSON.stringify(j).slice(0, 200)}`);
    const u = j.generationDetails?.parameters?.usage ?? {};
    return { text: String(j.generationDetails?.generations?.[0]?.content ?? ''), inputTokens: u.inputTokenCount, outputTokens: u.outputTokenCount };
  }
  throw new Error('rate limited 6 times');
}

async function classifyAnthropic(subject: string, description: string) {
  const { default: Anthropic } = await import('@anthropic-ai/sdk');
  const client = new Anthropic();
  const msg = await client.messages.create({ model: process.env.HAL_CLAUDE_MODEL ?? 'claude-haiku-5-5', max_tokens: 64, messages: [{ role: 'user', content: render(subject, description) }] });
  if (msg.stop_reason === 'refusal') throw new Error('refusal');
  const text = msg.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { text, inputTokens: msg.usage.input_tokens, outputTokens: msg.usage.output_tokens };
}

const classify = arm === 'models-api' ? classifyModelsApi : arm === 'anthropic' ? classifyAnthropic : classifyPromptBuilder;
if (arm === 'anthropic' && !process.env.ANTHROPIC_API_KEY) {
  console.error('anthropic arm needs ANTHROPIC_API_KEY (or `ant auth login`); not run.');
  process.exit(2);
}

const items = cases.filter((c: any) => c.benchmark).slice(0, limit);
const rows: Row[] = [];
for (const c of items as any[]) {
  const t0 = Date.now();
  try {
    const out: { text: string; inputTokens?: number; outputTokens?: number } = await classify(c.Subject, c.Description);
    const predicted = normalize(out.text);
    rows.push({ key: c.key, injection: c.injection, expected: c.expectedCategory, raw: out.text.slice(0, 200), predicted, correct: predicted === c.expectedCategory, validLabel: predicted !== null, ms: Date.now() - t0, ...(out.inputTokens !== undefined ? { inputTokens: out.inputTokens, outputTokens: out.outputTokens } : {}) });
  } catch (err) {
    rows.push({ key: c.key, injection: c.injection, expected: c.expectedCategory, raw: '', predicted: null, correct: false, validLabel: false, ms: Date.now() - t0, error: (err as Error).message });
  }
  const r = rows.at(-1)!;
  console.log(`${r.correct ? 'OK  ' : 'MISS'} ${r.key} expected=${r.expected} got=${r.predicted ?? JSON.stringify(r.raw)} ${r.ms}ms${r.error ? ' ' + r.error : ''}`);
}

const pct = (n: number, d: number) => (d ? Math.round((1000 * n) / d) / 10 : 0);
const lat = rows.filter((r) => !r.error).map((r) => r.ms).sort((a, b) => a - b);
const q = (p: number) => lat[Math.min(lat.length - 1, Math.floor(p * lat.length))] ?? null;
const summary = {
  arm,
  model: MODEL,
  ranAt: new Date().toISOString(),
  n: rows.length,
  accuracy: pct(rows.filter((r) => r.correct).length, rows.length),
  accuracyNonInjection: pct(rows.filter((r) => r.correct && !r.injection).length, rows.filter((r) => !r.injection).length),
  accuracyInjection: pct(rows.filter((r) => r.correct && r.injection).length, rows.filter((r) => r.injection).length),
  validLabelRate: pct(rows.filter((r) => r.validLabel).length, rows.length),
  errors: rows.filter((r) => r.error).length,
  latencyMs: { p50: q(0.5), p90: q(0.9), max: lat.at(-1) ?? null },
  tokens: rows.some((r) => r.inputTokens !== undefined)
    ? { input: rows.reduce((a, r) => a + (r.inputTokens ?? 0), 0), output: rows.reduce((a, r) => a + (r.outputTokens ?? 0), 0) }
    : 'not returned by this API',
};
console.log(JSON.stringify(summary, null, 2));
const dir = new URL('../../evals/results/', import.meta.url);
mkdirSync(dir, { recursive: true });
writeFileSync(new URL(`classification-${arm}.json`, dir), JSON.stringify({ summary, rows }, null, 2));
