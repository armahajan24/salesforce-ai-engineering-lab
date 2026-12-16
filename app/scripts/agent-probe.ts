import { askAgent } from '../src/agentforce/agentApi.js';
import { createContext } from '../src/tools/context.js';
const ctx = createContext({ channel: 'agent-probe' });
const agentId = process.env.HAL_AGENT_ID;
if (!agentId) throw new Error('Set HAL_AGENT_ID to the agent (BotDefinition) id: sf data query -q "SELECT Id FROM BotDefinition WHERE DeveloperName=\'Hal_Support_Agent\'"');
const r = await askAgent(ctx.client, agentId, process.argv.slice(2).join(' ') || 'How many days do we have to refund a duplicate charge?');
console.log(JSON.stringify({ text: r.text, latencyMs: r.latencyMs, types: r.messages.map((m) => m.type), raw: JSON.stringify(r.messages).slice(0, 1200) }, null, 1));
