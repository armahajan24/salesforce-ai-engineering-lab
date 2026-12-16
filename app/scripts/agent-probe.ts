import { askAgent } from '../src/agentforce/agentApi.js';
import { createContext } from '../src/tools/context.js';
const ctx = createContext({ channel: 'agent-probe' });
const agentId = process.env.HAL_AGENT_ID ?? '0XxgK000002nW7F';
const r = await askAgent(ctx.client, agentId, process.argv.slice(2).join(' ') || 'How many days do we have to refund a duplicate charge?');
console.log(JSON.stringify({ text: r.text, latencyMs: r.latencyMs, types: r.messages.map((m) => m.type), raw: JSON.stringify(r.messages).slice(0, 1200) }, null, 1));
