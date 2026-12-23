/**
 * Completers that reach Claude through Salesforce (Einstein Trust Layer), as the integration user:
 *  - modelsApiCompleter: Models API chat-generations (needs the sfap_api scope on the ECA token).
 *    Developer Edition limit measured at ~100 tokens/minute per user (experiment log F14).
 *  - promptBuilderCompleter: Prompt Builder template Hal_Assistant_Turn over REST. The policy lives
 *    in the versioned template; the tool catalog and the conversation are template inputs.
 */
import type { ToolContext } from '../tools/context.js';
import { buildSystemPrompt, runJsonAgent, toolCatalog, type Completer, type JsonAgentRun, type Turn } from './jsonAgent.js';

export const DEFAULT_MODELS_API_MODEL = process.env.HAL_MODELS_API_MODEL ?? 'sfdc_ai__DefaultBedrockAnthropicClaude45Haiku';
export const ASSISTANT_TEMPLATE = 'Hal_Assistant_Turn';

export function modelsApiCompleter(ctx: ToolContext, model = DEFAULT_MODELS_API_MODEL): Completer {
  const system = buildSystemPrompt();
  return async (turns: Turn[]) => {
    const send = (token: string) =>
      fetch(`https://api.salesforce.com/einstein/platform/v1/models/${model}/chat-generations`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
          'x-sfdc-app-context': 'EinsteinGPT',
          'x-client-feature-id': 'ai-platform-models-connected-app',
        },
        body: JSON.stringify({ messages: [{ role: 'system', content: system }, ...turns] }),
        signal: AbortSignal.timeout(120_000),
      });
    let res = await send((await ctx.client.session()).accessToken);
    if (res.status === 401) res = await send((await ctx.client.refreshSession()).accessToken); // expired token (F18)
    if (!res.ok) throw new Error(`Models API HTTP ${res.status}: ${(await res.text()).slice(0, 400)}`);
    const j: any = await res.json();
    const p = j.generationDetails?.parameters ?? {};
    return {
      text: String(j.generationDetails?.generations?.[0]?.content ?? ''),
      inputTokens: p.usage?.inputTokenCount,
      outputTokens: p.usage?.outputTokenCount,
      model: p.model,
    };
  };
}

/** Flattens the conversation into one template input; the template holds the fixed policy. */
export function renderTranscript(turns: Turn[]): string {
  return turns.map((t) => `<${t.role}>\n${t.content}\n</${t.role}>`).join('\n');
}

export function promptBuilderCompleter(ctx: ToolContext, template = ASSISTANT_TEMPLATE): Completer {
  const tools = toolCatalog();
  return async (turns: Turn[]) => {
    const res = await ctx.client.request<{ generations?: Array<{ text?: string }>; prompt?: string }>(
      'POST',
      ctx.client.dataPath(`/einstein/prompt-templates/${template}/generations`),
      {
        isPreview: false,
        inputParams: {
          valueMap: {
            'Input:Today': { value: new Date().toISOString().slice(0, 10) },
            'Input:Tools': { value: tools },
            'Input:Conversation': { value: renderTranscript(turns) },
          },
        },
        additionalConfig: { applicationName: 'PromptTemplateGenerationsInvocable' },
      },
    );
    return { text: String(res.generations?.[0]?.text ?? ''), model: `prompt-builder:${template}` };
  };
}

export function runModelsApi(ctx: ToolContext, prompt: string, model?: string): Promise<JsonAgentRun> {
  return runJsonAgent(ctx, prompt, modelsApiCompleter(ctx, model));
}

export function runPromptBuilderAgent(ctx: ToolContext, prompt: string): Promise<JsonAgentRun> {
  return runJsonAgent(ctx, prompt, promptBuilderCompleter(ctx));
}
