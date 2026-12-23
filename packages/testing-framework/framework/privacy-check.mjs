// Pre-commit privacy check. The scanner is shared by every package: packages/shared/src/privacy-scan.mjs.
//   node framework/privacy-check.mjs [--history]
import { runPrivacyCli } from '../../shared/src/privacy-scan.mjs';
import { ROOT } from './lib/util.mjs';

process.exitCode = runPrivacyCli({ root: ROOT, argv: process.argv.slice(2) });
