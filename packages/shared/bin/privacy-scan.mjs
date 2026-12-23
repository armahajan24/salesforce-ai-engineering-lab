#!/usr/bin/env node
// node packages/shared/bin/privacy-scan.mjs [--history]
import { LAB_ROOT } from "../src/config.mjs";
import { runPrivacyCli } from "../src/privacy-scan.mjs";

process.exitCode = runPrivacyCli({ root: LAB_ROOT, argv: process.argv.slice(2) });
