import { z } from 'zod';
import { TOOLS } from './registry.js';

export interface PublicToolSpec {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

/** JSON Schema for each tool, shared by the MCP server and the Claude API runtime. */
export function toolSpecs(): PublicToolSpec[] {
  return TOOLS.map((t) => {
    const js = z.toJSONSchema(t.schema, { target: 'draft-7', io: 'input' }) as Record<string, unknown>;
    delete js.$schema;
    return { name: t.name, description: t.description, inputSchema: js };
  });
}
