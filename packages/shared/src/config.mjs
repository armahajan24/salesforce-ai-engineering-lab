// Lab-wide configuration: one `.sfai.json` at the repository root (see docs/installation).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import toolkitConfig from '../../engineering-toolkit/plugins/sf-ai-toolkit/lib/config.js';

export const LAB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

/** Nearest `.sfai.json` above `startDir`; falls back to the lab root for callers in temp folders. */
export function loadLabConfig(startDir = process.cwd()) {
  const near = toolkitConfig.loadToolkitConfig(startDir);
  const found = near.file ? near : toolkitConfig.loadToolkitConfig(LAB_ROOT);
  if (found.error) throw new Error(found.error);
  return found;
}
